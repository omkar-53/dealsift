import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDeal, parseExpiry, queryMatches } from './deals.ts';

test('extracts offer, code, minimum and expiry', () => {
  const deal = extractDeal({
    id: '1', sender: 'Stride <hello@stride.test>', subject: '20% off running shoes',
    body: 'Use code RUN20 on orders over $75. Ends Dec 3, 2026.',
    received: new Date('2026-11-29T00:00:00Z'),
  });
  assert.ok(deal);
  assert.equal(deal.percent, 20);
  assert.equal(deal.code, 'RUN20');
  assert.equal(deal.minimum, 75);
  assert.equal(deal.expires, '2026-12-03');
  assert.equal(queryMatches(deal, 'running shoes under $120'), 2);
});

test('ignores email without discount', () => {
  assert.equal(extractDeal({ id: '2', sender: 'shop@test.com', subject: 'Your order shipped',
    body: 'Track your package.', received: new Date() }), null);
});

test('does not mistake ordinary words after code for coupons', () => {
  const deal = extractDeal({ id: '3', sender: 'shop@test.com', subject: '50% off today',
    body: 'Review the code below to learn more. Use code SAVE50 at checkout.', received: new Date() });
  assert.equal(deal?.code, 'SAVE50');
  const withoutCoupon = extractDeal({ id: '4', sender: 'shop@test.com', subject: '50% off today',
    body: 'Read the code review below.', received: new Date() });
  assert.equal(withoutCoupon?.code, null);
});

test('parses relative and ISO expiry', () => {
  const received = new Date('2026-11-29T00:00:00Z');
  assert.equal(parseExpiry('Ends tomorrow', received), '2026-11-30');
  assert.equal(parseExpiry('Expires 2026-12-10', received), '2026-12-10');
});
