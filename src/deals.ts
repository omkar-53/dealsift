import type { Deal, Message } from './types.ts';

const percentPattern = /\b(\d{1,2})\s*%\s*off\b/i;
const moneyPattern = /\b(?:save|take|get)\s*\$\s*(\d+(?:\.\d{2})?)\b/i;
const codePattern = /\b(?:use|enter|apply)\s+(?:promo\s+|coupon\s+)?code\s*[:\-]?\s*([A-Z0-9]{4,16})\b|\b(?:promo|coupon)\s+code\s*[:\-]\s*([A-Z0-9]{4,16})\b|\bcode\s*[:\-]?\s*([A-Z0-9]*\d[A-Z0-9]*)\b/i;
const minimumPattern = /\b(?:on orders? (?:of|over)|minimum (?:purchase|spend)(?: of)?|spend)\s*\$\s*(\d+(?:\.\d{2})?)/i;
const datePattern = /\b(?:expires?|ends?|valid (?:until|through)|offer (?:ends|valid until))\s*(?:on\s*)?(?:at\s*)?(\d{4}-\d{2}-\d{2}|[A-Za-z]{3,9}\s+\d{1,2}(?:,?\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)/i;
const stopWords = new Set('your with from that this shop sale save code offer orders today free under below less than want need buy find some pair new for the and my sister'.split(' '));

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseExpiry(text: string, received: Date): string | null {
  const found = text.match(datePattern);
  if (!found) {
    if (/\b(?:ends?|expires?)\s+(?:tonight|today)\b/i.test(text)) return isoDay(received);
    if (/\b(?:ends?|expires?)\s+tomorrow\b/i.test(text)) return isoDay(new Date(received.getTime() + 86_400_000));
    return null;
  }
  const raw = found[1].replace(',', '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const date = new Date(`${raw}T00:00:00Z`);
    return Number.isNaN(date.getTime()) || isoDay(date) !== raw ? null : raw;
  }
  let year: number | undefined;
  let month: number;
  let day: number;
  const numeric = raw.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (numeric) {
    month = Number(numeric[1]);
    day = Number(numeric[2]);
    if (numeric[3]) year = Number(numeric[3].length === 2 ? '20' + numeric[3] : numeric[3]);
  } else {
    const named = raw.match(/^([A-Za-z]+)\s+(\d{1,2})(?:\s+(\d{4}))?$/);
    if (!named) return null;
    month = new Date(`${named[1]} 1 2000`).getMonth() + 1;
    day = Number(named[2]);
    if (named[3]) year = Number(named[3]);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  let candidate = new Date(Date.UTC(year ?? received.getUTCFullYear(), month - 1, day));
  if (candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) return null;
  if (!year && candidate.getTime() < received.getTime() - 2 * 86_400_000) {
    candidate = new Date(Date.UTC(received.getUTCFullYear() + 1, month - 1, day));
  }
  return isoDay(candidate);
}

export function extractDeal(message: Message): Deal | null {
  const text = `${message.subject}\n${message.body.slice(0, 6000)}`;
  const percent = text.match(percentPattern);
  const money = text.match(moneyPattern);
  if (!percent && !money) return null;
  const senderName = message.sender.match(/^\s*([^<]+)\s*</)?.[1]?.trim().replace(/^"|"$/g, '');
  const senderEmail = message.sender.match(/<?([^<>\s]+@[^<>\s]+)>?/)?.[1] ?? '';
  const brand = (senderName || senderEmail.split('@')[0].replace(/-/g, ' ') || 'Unknown store').slice(0, 80);
  const codeMatch = text.match(codePattern);
  const code = (codeMatch?.[1] ?? codeMatch?.[2] ?? codeMatch?.[3])?.toUpperCase() ?? null;
  const minimum = text.match(minimumPattern)?.[1];
  return {
    messageId: message.id,
    brand,
    subject: message.subject.slice(0, 250),
    offer: percent ? `${percent[1]}% off` : `Save $${money![1]}`,
    percent: percent ? Number(percent[1]) : null,
    amount: money ? Number(money[1]) : null,
    code,
    minimum: minimum ? Number(minimum) : null,
    expires: parseExpiry(text, message.received),
    received: message.received.toISOString(),
    detail: message.body.replace(/\s+/g, ' ').trim().slice(0, 500),
    sourceUrl: message.sourceUrl ?? '',
    hidden: false,
  };
}

export function queryMatches(deal: Deal, query: string): number {
  const words = (query.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter(word => !stopWords.has(word));
  const haystack = `${deal.brand} ${deal.subject} ${deal.detail}`.toLowerCase();
  return words.filter(word => haystack.includes(word)).length;
}

export function dealScore(deal: Deal, query = ''): number {
  return Math.min(deal.percent ?? 0, 60) + Math.min(deal.amount ?? 0, 60) / 2
    - (deal.minimum ? Math.min(deal.minimum / 10, 15) : 0)
    + 25 * queryMatches(deal, query);
}
