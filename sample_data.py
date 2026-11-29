"""Clearly labeled fictional emails for trying the app without Gmail."""

from datetime import datetime, timedelta, timezone

from deals import extract_deal
from storage import save_deal


def load_samples():
    now = datetime.now(timezone.utc)
    samples = [
        ("Stride Running", "20% off running shoes this week", "Use code RUN20 on orders over $75. Ends " + (now + timedelta(days=7)).strftime("%B %d %Y") + ". Selected running shoes only."),
        ("Book Nook", "Save $15 on books", "Use code READ15. Minimum purchase $60. Expires " + (now + timedelta(days=4)).strftime("%B %d %Y") + "."),
        ("Home & Co", "30% off home gifts", "Take 30% off gifts. Code GIFT30. Ends " + (now + timedelta(days=12)).strftime("%B %d %Y") + "."),
        ("Old Store", "10% off last month's sale", "Code OLD10. Expires " + (now - timedelta(days=3)).strftime("%B %d %Y") + "."),
    ]
    for index, (brand, subject, body) in enumerate(samples):
        deal = extract_deal({"id": f"demo-{index}", "sender": f"{brand} <deals@example.com>",
                             "subject": subject, "body": body, "received": now})
        save_deal(deal)
