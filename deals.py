"""Small, explainable rules for turning promotional email into deal cards."""

import re
from datetime import datetime, timedelta, timezone
from email.utils import parseaddr


PERCENT = re.compile(r"\b(\d{1,2})\s*%\s*off\b", re.I)
MONEY = re.compile(r"\b(?:save|take|get)\s*\$\s*(\d+(?:\.\d{2})?)\b", re.I)
CODE = re.compile(r"\b(?:code|coupon|promo(?:\s+code)?)\s*[:\-]?\s*([A-Z0-9]{4,16})\b", re.I)
MINIMUM = re.compile(r"\b(?:on orders? (?:of|over)|minimum (?:purchase|spend)(?: of)?|spend)\s*\$\s*(\d+(?:\.\d{2})?)", re.I)
DATE = re.compile(r"\b(?:expir(?:es|y)|ends?|valid (?:until|through)|offer (?:ends|valid until))\s*(?:on\s*)?(?:at\s*)?([A-Za-z]{3,9}\s+\d{1,2}(?:,?\s+\d{4})?|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)", re.I)
STOP = {"your", "with", "from", "that", "this", "shop", "sale", "save", "code", "offer", "orders", "today", "free", "under", "below", "less", "than", "want", "need", "buy", "find", "some", "pair", "new", "for", "the", "and"}


def query_matches(deal, query):
    words = [w for w in re.findall(r"[a-z]{3,}", query.lower()) if w not in STOP]
    haystack = (deal["brand"] + " " + deal["subject"] + " " + deal["detail"]).lower()
    return sum(word in haystack for word in words)


def parse_expiry(text, received):
    match = DATE.search(text)
    if not match:
        if re.search(r"\b(?:ends?|expires?)\s+(?:tonight|today)\b", text, re.I):
            return received.date().isoformat()
        if re.search(r"\b(?:ends?|expires?)\s+tomorrow\b", text, re.I):
            return (received + timedelta(days=1)).date().isoformat()
        return None
    raw = match.group(1).replace(",", "")
    for fmt in ("%B %d %Y", "%b %d %Y", "%m/%d/%Y", "%m-%d-%Y", "%m/%d/%y", "%m-%d-%y"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            pass
    for fmt in ("%B %d", "%b %d", "%m/%d", "%m-%d"):
        try:
            parsed = datetime.strptime(raw, fmt).date().replace(year=received.year)
            if parsed < received.date() - timedelta(days=2):
                parsed = parsed.replace(year=received.year + 1)
            return parsed.isoformat()
        except ValueError:
            pass
    return None


def extract_deal(message):
    """Return one deal, or None when there is no recognizable offer."""
    subject = message.get("subject", "")
    body = message.get("body", "")[:6000]
    text = subject + "\n" + body
    percent = PERCENT.search(text)
    money = MONEY.search(text)
    if not percent and not money:
        return None
    sender_name, sender_email = parseaddr(message.get("sender", ""))
    brand = sender_name.strip(' "') or sender_email.split("@")[0].replace("-", " ").title() or "Unknown store"
    brand = brand[:80]
    code = CODE.search(text)
    minimum = MINIMUM.search(text)
    received = message.get("received") or datetime.now(timezone.utc)
    if isinstance(received, str):
        received = datetime.fromisoformat(received)
    expiry = parse_expiry(text, received)
    offer = (percent.group(1) + "% off") if percent else ("Save $" + money.group(1))
    # Keep a short source excerpt for review; never claim the rules understand all fine print.
    detail = re.sub(r"\s+", " ", body).strip()[:500]
    return {
        "message_id": message["id"], "brand": brand, "subject": subject[:250],
        "offer": offer, "percent": int(percent.group(1)) if percent else None,
        "amount": float(money.group(1)) if money else None,
        "code": code.group(1).upper() if code else None,
        "minimum": float(minimum.group(1)) if minimum else None,
        "expires": expiry, "received": received.isoformat(), "detail": detail,
        "source_url": message.get("url", ""),
    }


def deal_score(deal, query=""):
    score = min(deal.get("percent") or 0, 60) + min(deal.get("amount") or 0, 60) / 2
    if deal.get("minimum"):
        score -= min(deal["minimum"] / 10, 15)
    score += 25 * query_matches(deal, query)
    return score
