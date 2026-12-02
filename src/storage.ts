import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Deal } from './types.ts';

export const dataDir = join(process.cwd(), 'data');
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(join(dataDir, 'deals.db'));
db.exec(`CREATE TABLE IF NOT EXISTS deals (
  message_id TEXT PRIMARY KEY, brand TEXT NOT NULL, subject TEXT NOT NULL,
  offer TEXT NOT NULL, percent INTEGER, amount REAL, code TEXT, minimum REAL,
  expires TEXT, received TEXT NOT NULL, detail TEXT NOT NULL,
  source_url TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);`);

const columns = 'message_id,brand,subject,offer,percent,amount,code,minimum,expires,received,detail,source_url';
const save = db.prepare(`INSERT INTO deals (${columns}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(message_id) DO UPDATE SET brand=excluded.brand, subject=excluded.subject,
  offer=excluded.offer, percent=excluded.percent, amount=excluded.amount, code=excluded.code,
  minimum=excluded.minimum, expires=excluded.expires, received=excluded.received,
  detail=excluded.detail, source_url=excluded.source_url`);

export function saveDeal(deal: Deal): void {
  save.run(deal.messageId, deal.brand, deal.subject, deal.offer, deal.percent, deal.amount,
    deal.code, deal.minimum, deal.expires, deal.received, deal.detail, deal.sourceUrl);
}

export function removeSamples(): void {
  db.prepare("DELETE FROM deals WHERE message_id LIKE 'demo-%'").run();
}

function fromRow(row: Record<string, unknown>): Deal {
  return {
    messageId: String(row.message_id), brand: String(row.brand), subject: String(row.subject),
    offer: String(row.offer), percent: row.percent === null ? null : Number(row.percent),
    amount: row.amount === null ? null : Number(row.amount), code: row.code === null ? null : String(row.code),
    minimum: row.minimum === null ? null : Number(row.minimum), expires: row.expires === null ? null : String(row.expires),
    received: String(row.received), detail: String(row.detail), sourceUrl: String(row.source_url),
    hidden: Boolean(row.hidden),
  };
}

export function listDeals(includeExpired = false, query = ''): Deal[] {
  const rows = db.prepare('SELECT * FROM deals ORDER BY received DESC').all() as Record<string, unknown>[];
  const today = new Date().toISOString().slice(0, 10);
  return rows.map(fromRow).filter(deal => includeExpired || (!deal.hidden && (!deal.expires || deal.expires >= today)))
    .filter(deal => query.toLowerCase().split(/\s+/).every(term =>
      `${deal.brand} ${deal.subject} ${deal.detail}`.toLowerCase().includes(term)));
}

export function setHidden(id: string, hidden: boolean): void {
  db.prepare('UPDATE deals SET hidden=? WHERE message_id=?').run(hidden ? 1 : 0, id);
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
}

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}
