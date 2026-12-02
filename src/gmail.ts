import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chmodSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { extractDeal } from './deals.ts';
import { dataDir, removeSamples, saveDeal, setSetting } from './storage.ts';
import type { Message } from './types.ts';

const scope = 'https://www.googleapis.com/auth/gmail.readonly';
const credentialsPath = join(process.cwd(), 'credentials.json');
const tokenPath = join(dataDir, 'token.json');
const pending = new Map<string, { verifier: string; created: number; port: number }>();

type Client = { client_id: string; client_secret?: string };
type Token = { access_token: string; refresh_token?: string; expires_in?: number; expires_at?: number };
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[]; headers?: { name: string; value: string }[] };
type GmailMessage = { id: string; internalDate: string; payload: Part };

export function hasCredentials(): boolean { return existsSync(credentialsPath); }
export function isConnected(): boolean { return existsSync(tokenPath); }
export function disconnect(): void { if (isConnected()) unlinkSync(tokenPath); }

function client(): Client {
  const file = JSON.parse(readFileSync(credentialsPath, 'utf8')) as { installed?: Client; web?: Client };
  const result = file.installed ?? file.web;
  if (!result?.client_id) throw new Error('Invalid credentials.json');
  return result;
}

export function beginAuth(port: number): string {
  const { client_id } = client();
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  pending.set(state, { verifier, created: Date.now(), port });
  const params = new URLSearchParams({
    client_id, redirect_uri: `http://127.0.0.1:${port}/oauth/callback`, response_type: 'code',
    scope, access_type: 'offline', prompt: 'consent', state,
    code_challenge: challenge, code_challenge_method: 'S256',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

async function tokenRequest(params: URLSearchParams): Promise<Token> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params,
  });
  if (!response.ok) throw new Error(`Google token request failed (${response.status})`);
  return response.json() as Promise<Token>;
}

function saveToken(token: Token): void {
  writeFileSync(tokenPath, JSON.stringify(token), { mode: 0o600 });
  chmodSync(tokenPath, 0o600);
}

export async function finishAuth(state: string, code: string, port: number): Promise<void> {
  const item = pending.get(state);
  pending.delete(state);
  if (!item || Date.now() - item.created > 600_000 || item.port !== port || !code) {
    throw new Error('Google sign-in expired. Start the connection again.');
  }
  const credentials = client();
  const token = await tokenRequest(new URLSearchParams({
    client_id: credentials.client_id, client_secret: credentials.client_secret ?? '',
    code, code_verifier: item.verifier, grant_type: 'authorization_code',
    redirect_uri: `http://127.0.0.1:${port}/oauth/callback`,
  }));
  token.expires_at = Date.now() + (token.expires_in ?? 3600) * 1000;
  saveToken(token);
}

async function accessToken(): Promise<string> {
  if (!isConnected()) throw new Error('Connect Gmail first.');
  const token = JSON.parse(readFileSync(tokenPath, 'utf8')) as Token;
  if ((token.expires_at ?? 0) > Date.now() + 60_000) return token.access_token;
  if (!token.refresh_token) throw new Error('Gmail authorization expired. Reconnect Gmail.');
  const credentials = client();
  const fresh = await tokenRequest(new URLSearchParams({
    client_id: credentials.client_id, client_secret: credentials.client_secret ?? '',
    refresh_token: token.refresh_token, grant_type: 'refresh_token',
  }));
  const updated = { ...token, ...fresh, expires_at: Date.now() + (fresh.expires_in ?? 3600) * 1000 };
  saveToken(updated);
  return updated.access_token;
}

async function gmailGet<T>(url: string, bearer: string): Promise<T> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
  if (!response.ok) throw new Error(`Gmail request failed (${response.status})`);
  return response.json() as Promise<T>;
}

function decode(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf8');
}

function htmlToText(value: string): string {
  return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ').trim();
}

function body(part: Part): string {
  if (part.mimeType === 'text/plain' && part.body?.data) return decode(part.body.data);
  for (const child of part.parts ?? []) {
    const text = body(child);
    if (text) return text;
  }
  if (part.mimeType === 'text/html' && part.body?.data) return htmlToText(decode(part.body.data));
  return '';
}

export async function syncGmail(limit = 100): Promise<{ scanned: number; imported: number }> {
  const bearer = await accessToken();
  let scanned = 0;
  let imported = 0;
  let page: string | undefined;
  do {
    const params = new URLSearchParams({
      q: 'category:promotions newer_than:90d', maxResults: String(Math.min(100, limit - scanned)),
    });
    if (page) params.set('pageToken', page);
    const listing = await gmailGet<{ messages?: { id: string }[]; nextPageToken?: string }>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params}`, bearer);
    for (const item of listing.messages ?? []) {
      const raw = await gmailGet<GmailMessage>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`, bearer);
      scanned++;
      const headers = Object.fromEntries((raw.payload.headers ?? []).map(h => [h.name.toLowerCase(), h.value]));
      const message: Message = {
        id: raw.id, sender: headers.from ?? '', subject: headers.subject ?? '',
        body: body(raw.payload), received: new Date(Number(raw.internalDate)),
        sourceUrl: `https://mail.google.com/mail/u/0/#all/${raw.id}`,
      };
      const deal = extractDeal(message);
      if (deal) { saveDeal(deal); imported++; }
    }
    page = listing.nextPageToken;
  } while (page && scanned < limit);
  removeSamples();
  setSetting('last_sync', new Date().toISOString());
  return { scanned, imported };
}
