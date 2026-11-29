import unittest
from datetime import datetime, timedelta, timezone

from deals import extract_deal


class DealTests(unittest.TestCase):
    def test_extract_offer_code_minimum_and_expiry(self):
        received = datetime(2026, 11, 29, tzinfo=timezone.utc)
        deal = extract_deal({"id": "1", "sender": "Stride <hello@stride.test>",
                             "subject": "20% off running shoes", "body": "Use code RUN20 on orders over $75. Ends Dec 3, 2026.",
                             "received": received})
        self.assertEqual(deal["percent"], 20)
        self.assertEqual(deal["code"], "RUN20")
        self.assertEqual(deal["minimum"], 75)
        self.assertEqual(deal["expires"], "2026-12-03")

    def test_non_discount_is_not_a_deal(self):
        self.assertIsNone(extract_deal({"id": "2", "subject": "Your order shipped", "body": "Track your package."}))

    def test_relative_expiry(self):
        received = datetime.now(timezone.utc)
        deal = extract_deal({"id": "3", "subject": "10% off", "body": "Ends tomorrow", "received": received})
        self.assertEqual(deal["expires"], (received + timedelta(days=1)).date().isoformat())


if __name__ == "__main__":
    unittest.main()
