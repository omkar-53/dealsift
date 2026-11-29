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
  const expired = Boolean(deal.expires && deal.expires < new Date().toISOString().slice(0, 10));
  const status = expired ? 'Expired' : deal.hidden ? 'Hidden' : 'Active';
  const link = deal.sourceUrl
    ? `<a href="${e(deal.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>`
    : '<span class="muted">Sample deal</span>';
  return `<article class="deal"><div class="deal-top"><span class="brand">${e(deal.brand)}</span><span class="badge ${status.toLowerCase()}">${status}</span></div>
    <h3>${e(deal.offer)}</h3><p class="subject">${e(deal.subject)}</p><p class="detail">${e(deal.detail || deal.subject)}</p>
    <div class="facts"><span>Code: <strong>${e(deal.code) || 'None found'}</strong></span>
    <span>Minimum: <strong>${deal.minimum ? '$' + e(deal.minimum) : 'Not found'}</strong></span>
    <span>Expires: <strong>${e(deal.expires) || 'Not found'}</strong></span></div>
    <div class="card-actions">${link}<form method="post" action="/hide"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="id" value="${e(deal.messageId)}"><input type="hidden" name="hidden" value="${deal.hidden ? '0' : '1'}"><button class="text-button">${deal.hidden ? 'Show' : 'Hide'}</button></form></div></article>`;
}

function page(content: string, title = 'DealSift', notice = ''): string {
  const connected = isConnected();
  const last = getSetting('last_sync');
  const sync = connected ? `<form method="post" action="/sync"><input type="hidden" name="csrf" value="${csrf}"><button>Sync Gmail</button></form>` : '';
  const connect = hasCredentials() && !connected ? '<a class="button secondary" href="/connect">Connect Gmail</a>' : '';
  const disconnectButton = connected ? `<form method="post" action="/disconnect"><input type="hidden" name="csrf" value="${csrf}"><button class="secondary">Disconnect</button></form>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title)}</title><link rel="stylesheet" href="/static/style.css"></head>
  <body><header><div class="wrap header"><div><a class="logo" href="/">✉ DealSift</a><p class="tagline">Promotional emails, made useful.</p></div><nav><a href="/">Deals</a><a href="/assistant">Shopping assistant</a><a href="/about">How it works</a></nav></div></header>
  <main class="wrap"><div class="intro"><div><span class="eyebrow">LOCAL STUDENT PROJECT</span><h1>${e(title)}</h1><p>One place for offers, codes, minimums and dates. Always check the source email before buying.</p></div><div class="connection"><span class="connection-status">● ${connected ? 'Gmail connected' : 'Gmail not connected'}</span><small>${last ? 'Last sync: ' + e(last.slice(0, 16).replace('T', ' ')) + ' UTC' : 'No Gmail sync yet'}</small><div class="actions">${sync}${connect}${disconnectButton}<form method="post" action="/demo"><input type="hidden" name="csrf" value="${csrf}"><button class="secondary">Load sample deals</button></form></div></div></div>
  ${notice ? `<div class="notice">${e(notice)}</div>` : ''}${content}</main><footer class="wrap">Built with Node.js + TypeScript + SQLite · Gmail access is read-only · Data stays on this computer</footer></body></html>`;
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
        const include = url.searchParams.get('show') === 'all';
        const query = (url.searchParams.get('q') ?? '').slice(0, 100);
        const deals = listDeals(include, query).sort((a, b) => dealScore(b) - dealScore(a));
        const active = listDeals().length;
        const content = `<section class="toolbar"><div><h2>${active} active deal${active === 1 ? '' : 's'}</h2><p>Expired offers are hidden automatically from this feed.</p></div><form method="get" class="search"><input name="q" value="${e(query)}" placeholder="Search stores or offers"><button>Search</button></form></section>
          <div class="tabs"><a class="${include ? '' : 'selected'}" href="/">Active</a><a class="${include ? 'selected' : ''}" href="/?show=all">All, including expired</a></div>
          <section class="grid">${deals.map(card).join('') || '<div class="empty"><h3>No deals here yet</h3><p>Load the sample deals, or connect Gmail and sync your Promotions folder.</p></div>'}</section>`;
        return send(response, page(content, 'DealSift', url.searchParams.get('notice') ?? ''));
      }
      if (url.pathname === '/assistant') {
        const question = (url.searchParams.get('q') ?? '').slice(0, 500);
        const useAi = url.searchParams.get('ai') === '1';
        const result = question ? await recommend(question, useAi) : { deals: [], answer: 'Ask about a product or gift to search your active deals.' };
        const content = `<section class="assistant-box"><h2>What are you shopping for?</h2><form method="get" class="ask"><input name="q" value="${e(question)}" required maxlength="500" placeholder="Running shoes under $120"><button>Find deals</button><label class="ai-choice"><input type="checkbox" name="ai" value="1" ${useAi ? 'checked' : ''}>Use Gemini for this answer</label></form><p class="hint">Local matching is the default. Gemini receives your question and short summaries of matching deals only when you tick the box.</p></section>
          <div class="answer">${e(result.answer)}</div><section class="grid">${result.deals.map(card).join('')}</section>`;
        return send(response, page(content, 'Shopping assistant'));
      }
      if (url.pathname === '/about') {
        const content = `<section class="about"><h2>Simple by design</h2><ol><li>Gmail OAuth grants read-only access to recent Promotions messages.</li><li>Small parsing rules find discounts, codes, minimums and expiry dates.</li><li>SQLite saves a short excerpt and the source link on your computer.</li><li>The feed hides expired offers; the assistant ranks active deals.</li></ol><p>Only the optional AI explanation sends selected deal summaries to Gemini. The app never modifies or archives Gmail messages.</p><p>See README.md for setup, limitations, and privacy details.</p></section>`;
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
