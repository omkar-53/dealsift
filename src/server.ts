import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { recommend } from './assistant.ts';
import { dealScore } from './deals.ts';
import { beginAuth, disconnect, finishAuth, hasCredentials, isConnected, syncGmail } from './gmail.ts';
import { loadSamples } from './sample-data.ts';
import { getSetting, listDeals, setHidden } from './storage.ts';
import type { Deal } from './types.ts';

const root = process.cwd();
const envPath = join(root, '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const found = line.trim().match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (found && process.env[found[1]] === undefined) {
      process.env[found[1]] = found[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
const port = Number(process.env.PORT || 8000);
const csrf = randomBytes(24).toString('base64url');

function e(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function card(deal: Deal): string {
  const today = new Date().toISOString().slice(0, 10);
  const expired = Boolean(deal.expires && deal.expires < today);
  const status = expired ? 'Expired' : deal.hidden ? 'Hidden' : '';
  const daysLeft = deal.expires ? Math.ceil((Date.parse(`${deal.expires}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null;
  const deadline = daysLeft === null || daysLeft < 0 ? '' : daysLeft === 0 ? 'Ends today' : daysLeft === 1 ? 'Ends tomorrow' : daysLeft <= 7 ? `Ends in ${daysLeft} days` : `Ends ${deal.expires}`;
  const link = deal.sourceUrl
    ? `<a href="${e(deal.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>`
    : '<span class="muted">Sample deal</span>';
  const isUpTo = deal.percent !== null && new RegExp(`\\bup to\\s+${deal.percent}\\s*%`, 'i').test(deal.subject);
  const offer = isUpTo ? `Up to ${deal.offer}` : deal.offer;
  const coupon = deal.code ? `<div class="coupon"><span>Coupon code</span><strong>${e(deal.code)}</strong></div>` : '';
  const minimum = deal.minimum ? `<p class="minimum">Minimum spend: <strong>$${e(deal.minimum)}</strong></p>` : '';
  return `<article class="deal"><div class="deal-top"><span class="brand">${e(deal.brand)}</span>${status ? `<span class="badge ${status.toLowerCase()}">${status}</span>` : ''}</div>
    <div class="offer-row"><h3>${e(offer)}</h3>${deadline ? `<span class="deadline ${daysLeft !== null && daysLeft <= 2 ? 'urgent' : ''}">${e(deadline)}</span>` : ''}</div>
    <p class="subject">${e(deal.subject)}</p>
    ${coupon}${minimum}
    <details><summary>Details</summary><p>${e(deal.detail || deal.subject)}</p></details>
    <div class="card-actions">${link}<form method="post" action="/hide"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="id" value="${e(deal.messageId)}"><input type="hidden" name="hidden" value="${deal.hidden ? '0' : '1'}"><button class="text-button">${deal.hidden ? 'Show' : 'Hide'}</button></form></div></article>`;
}

function feedUrl(filter: string, query: string): string {
  const params = new URLSearchParams();
  if (filter !== 'active') params.set('filter', filter);
  if (query) params.set('q', query);
  return '/' + (params.size ? `?${params}` : '');
}

function page(content: string, title = 'DealSift', notice = ''): string {
  const connected = isConnected();
  const last = getSetting('last_sync');
  const sync = connected ? `<form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button>Sync Gmail</button></form>` : '';
  const connect = hasCredentials() && !connected ? '<a class="button secondary" href="/connect">Connect Gmail</a>' : '';
  const disconnectButton = connected ? `<form method="post" action="/disconnect"><input type="hidden" name="csrf" value="${csrf}"><button class="quiet-button">Disconnect</button></form>` : '';
  const samples = connected || last ? '' : `<form method="post" action="/demo"><input type="hidden" name="csrf" value="${csrf}"><button class="secondary">Load samples</button></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title)}</title><link rel="stylesheet" href="/static/style.css"></head>
  <body><header><div class="wrap header"><a class="logo" href="/">✉ DealSift</a><nav aria-label="Main navigation"><a href="/" ${title === 'DealSift' ? 'aria-current="page"' : ''}>Deals</a><a href="/assistant" ${title === 'Shopping assistant' ? 'aria-current="page"' : ''}>Assistant</a><a href="/about" ${title === 'How it works' ? 'aria-current="page"' : ''}>About</a></nav></div></header>
  <main class="wrap"><div class="intro"><h1>${e(title === 'DealSift' ? 'Your deals' : title)}</h1><div class="connection"><span class="connection-status">● ${connected ? 'Gmail connected' : 'Gmail disconnected'}</span>${last ? `<small>Synced ${e(last.slice(0, 16).replace('T', ' '))} UTC</small>` : ''}<div class="actions">${sync}${connect}${samples}${disconnectButton}</div></div></div>
  ${notice ? `<div class="notice">${e(notice)}</div>` : ''}${content}</main></body></html>`;
}

function send(response: ServerResponse, content: string, status = 200, type = 'text/html; charset=utf-8'): void {
  response.writeHead(status, {
    'Content-Type': type, 'Content-Length': Buffer.byteLength(content),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'",
  });
  response.end(content);
}

function redirect(response: ServerResponse, destination: string): void {
  response.writeHead(303, { Location: destination });
  response.end();
}

async function form(request: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 10_000) throw new Error('Request too large');
    chunks.push(bytes);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

let syncing = false;
async function runSync(): Promise<{ scanned: number; imported: number }> {
  if (syncing) throw new Error('A Gmail sync is already running.');
  syncing = true;
  try { return await syncGmail(); }
  finally { syncing = false; }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
    if (request.method === 'GET') {
      if (url.pathname === '/static/style.css') return send(response, readFileSync(join(root, 'static/style.css'), 'utf8'), 200, 'text/css; charset=utf-8');
      if (url.pathname === '/connect') return redirect(response, beginAuth(port));
      if (url.pathname === '/oauth/callback') {
        await finishAuth(url.searchParams.get('state') ?? '', url.searchParams.get('code') ?? '', port);
        return redirect(response, '/?notice=Gmail+connected.+Click+Sync+Gmail+to+import+deals.');
      }
      if (url.pathname === '/') {
        const requestedFilter = url.searchParams.get('filter') ?? (url.searchParams.get('show') === 'all' ? 'all' : 'active');
        const filter = ['active', 'soon', 'code', 'hidden', 'all'].includes(requestedFilter) ? requestedFilter : 'active';
        const query = (url.searchParams.get('q') ?? '').slice(0, 100);
        const today = new Date().toISOString().slice(0, 10);
        const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
        const deals = listDeals(filter === 'all' || filter === 'hidden', query)
          .filter(deal => filter === 'soon' ? Boolean(deal.expires && deal.expires >= today && deal.expires <= soon) : filter === 'code' ? Boolean(deal.code) : filter === 'hidden' ? deal.hidden : true)
          .sort((a, b) => filter === 'soon' ? (a.expires ?? '').localeCompare(b.expires ?? '') : dealScore(b) - dealScore(a));
        const active = listDeals().length;
        const filters = [['active', 'Active'], ['soon', 'Expiring soon'], ['code', 'Has code'], ['hidden', 'Hidden'], ['all', 'All deals']]
          .map(([id, label]) => `<a class="${filter === id ? 'selected' : ''}" ${filter === id ? 'aria-current="page"' : ''} href="${e(feedUrl(id, query))}">${label}</a>`).join('');
        const content = `<section class="toolbar"><h2>${active} active deal${active === 1 ? '' : 's'}</h2></section>
          <form method="get" class="search"><label class="sr-only" for="deal-search">Search deals</label><input id="deal-search" name="q" value="${e(query)}" placeholder="Search deals"><input type="hidden" name="filter" value="${e(filter)}"><button>Search</button></form>
          <div class="tabs" aria-label="Deal filters">${filters}</div>
          ${filter !== 'active' || query ? `<p class="results-count">${deals.length} deal${deals.length === 1 ? '' : 's'}</p>` : ''}
          <section class="grid">${deals.map(card).join('') || '<div class="empty"><h3>No deals found</h3><p>Try another search or filter.</p></div>'}</section>`;
        return send(response, page(content, 'DealSift', url.searchParams.get('notice') ?? ''));
      }
      if (url.pathname === '/assistant') {
        const question = (url.searchParams.get('q') ?? '').slice(0, 500);
        const useAi = url.searchParams.get('ai') === '1';
        const result = question ? await recommend(question, useAi) : { deals: [], answer: 'Ask about a product or gift to search your active deals.' };
        const content = `<section class="assistant-box"><h2>What are you shopping for?</h2><form method="get" class="ask"><label class="sr-only" for="shopping-question">Shopping question</label><input id="shopping-question" name="q" value="${e(question)}" required maxlength="500" placeholder="Running shoes under $120"><button>Find deals</button><label class="ai-choice"><input type="checkbox" name="ai" value="1" ${useAi ? 'checked' : ''}>Use Gemini</label></form><p class="hint">Optional: sends your question and matching deal summaries to Gemini.</p></section>
          ${question ? `<div class="answer">${e(result.answer)}</div><section class="grid">${result.deals.map(card).join('')}</section>` : '<div class="empty"><p>Try “running shoes under $120” or “birthday gift”.</p></div>'}`;
        return send(response, page(content, 'Shopping assistant'));
      }
      if (url.pathname === '/about') {
        const content = `<section class="about"><h2>How it works</h2><p>DealSift reads recent Gmail Promotions with read-only access, finds offers, and saves short summaries on this computer. Expired deals leave the active view. Hiding a deal only changes this app.</p><p>Gemini is optional. It receives your question and matching deal summaries only when you select it.</p></section>`;
        return send(response, page(content, 'How it works'));
      }
      return send(response, page('<p>Page not found.</p>', 'Not found'), 404);
    }
    if (request.method === 'POST') {
      const values = await form(request);
      const supplied = Buffer.from(values.get('csrf') ?? '');
      const expected = Buffer.from(csrf);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        return send(response, page('', 'DealSift', 'Invalid form token. Refresh and try again.'), 403);
      }
      if (url.pathname === '/demo') { loadSamples(); return redirect(response, '/?notice=Sample+deals+loaded.'); }
      if (url.pathname === '/hide') { setHidden(values.get('id') ?? '', values.get('hidden') === '1'); return redirect(response, '/'); }
      if (url.pathname === '/disconnect') { disconnect(); return redirect(response, '/?notice=Gmail+disconnected.'); }
      if (url.pathname === '/sync') {
        const { scanned, imported } = await runSync();
        return redirect(response, `/?notice=Scanned+${scanned}+emails%3B+saved+${imported}+deals.`);
      }
    }
    return send(response, page('', 'DealSift', 'Unknown action'), 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return send(response, page('', 'DealSift', `Action failed: ${message}`), 400);
  }
});

setInterval(async () => {
  if (!isConnected() || syncing) return;
  const last = getSetting('last_sync');
  if (last && Date.now() - new Date(last).getTime() < 6 * 3_600_000) return;
  try { await runSync(); }
  catch (error) { console.error('Scheduled Gmail sync failed:', error instanceof Error ? error.message : error); }
}, 3_600_000).unref();

server.listen(port, '127.0.0.1', () => console.log(`Open http://127.0.0.1:${port}`));
