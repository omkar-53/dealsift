import { extractDeal } from './deals.ts';
import { saveDeal } from './storage.ts';

function dayAfter(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export function loadSamples(): void {
  const samples = [
    ['Stride Running', '20% off running shoes this week', `Use code RUN20 on orders over $75. Ends ${dayAfter(7)}. Selected running shoes only.`],
    ['Book Nook', 'Save $15 on books', `Use code READ15. Minimum purchase $60. Expires ${dayAfter(4)}.`],
    ['Home & Co', '30% off home gifts', `Take 30% off gifts. Code GIFT30. Ends ${dayAfter(12)}.`],
    ['Old Store', "10% off last month's sale", `Code OLD10. Expires ${dayAfter(-3)}.`],
  ];
  samples.forEach(([brand, subject, body], index) => {
    const deal = extractDeal({ id: `demo-${index}`, sender: `${brand} <deals@example.com>`,
      subject, body, received: new Date() });
    if (deal) saveDeal(deal);
  });
}
