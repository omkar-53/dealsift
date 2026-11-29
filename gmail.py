"""Read-only Gmail OAuth and message import using Python's standard library."""

import base64
import hashlib
import html
from html.parser import HTMLParser
import json
from pathlib import Path
import secrets
import time
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from deals import extract_deal
from storage import DATA, save_deal, set_setting

SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
TOKEN = DATA / "token.json"
CREDS = Path(__file__).parent / "credentials.json"
AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
pending = {}


class _Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        if tag in ("p", "br", "div", "li"):
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def _request(url, payload=None, bearer=None):
    headers = {"User-Agent": "StudentDealDigest/1.0"}
    if payload is not None:
        payload = urlencode(payload).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if bearer:
        headers["Authorization"] = "Bearer " + bearer
    with urlopen(Request(url, data=payload, headers=headers), timeout=25) as response:
        return json.load(response)


def _client():
    data = json.loads(CREDS.read_text())
    return data.get("installed") or data.get("web")


def begin_auth(port):
    client = _client()
    state = secrets.token_urlsafe(24)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    pending[state] = (verifier, time.time(), port)
    return AUTH + "?" + urlencode({
        "client_id": client["client_id"], "redirect_uri": f"http://127.0.0.1:{port}/oauth/callback",
        "response_type": "code", "scope": SCOPE, "access_type": "offline", "prompt": "consent",
        "state": state, "code_challenge": challenge, "code_challenge_method": "S256",
    })


def finish_auth(state, code, port):
    item = pending.pop(state, None)
    if not item or time.time() - item[1] > 600 or item[2] != port:
        raise ValueError("OAuth state expired. Start the connection again.")
    client = _client()
    token = _request(TOKEN_URL, {
        "client_id": client["client_id"], "client_secret": client.get("client_secret", ""),
        "code": code, "code_verifier": item[0], "grant_type": "authorization_code",
        "redirect_uri": f"http://127.0.0.1:{port}/oauth/callback",
    })
    token["expires_at"] = time.time() + token.get("expires_in", 3600)
    DATA.mkdir(exist_ok=True)
    TOKEN.write_text(json.dumps(token))
    TOKEN.chmod(0o600)


def access_token():
    if not TOKEN.exists():
        raise ValueError("Connect Gmail first.")
    token = json.loads(TOKEN.read_text())
    if token.get("expires_at", 0) > time.time() + 60:
        return token["access_token"]
    if not token.get("refresh_token"):
        raise ValueError("Gmail authorization expired. Reconnect Gmail.")
    client = _client()
    fresh = _request(TOKEN_URL, {
        "client_id": client["client_id"], "client_secret": client.get("client_secret", ""),
        "refresh_token": token["refresh_token"], "grant_type": "refresh_token",
    })
    token.update(fresh)
    token["expires_at"] = time.time() + fresh.get("expires_in", 3600)
    TOKEN.write_text(json.dumps(token))
    TOKEN.chmod(0o600)
    return token["access_token"]


def _decode(data):
    if not data:
        return ""
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")


def _body(part):
    if part.get("mimeType") == "text/plain" and part.get("body", {}).get("data"):
        return _decode(part["body"]["data"])
    for child in part.get("parts", []):
        result = _body(child)
        if result:
            return result
    if part.get("mimeType") == "text/html" and part.get("body", {}).get("data"):
        parser = _Text()
        parser.feed(_decode(part["body"]["data"]))
        return html.unescape(" ".join(parser.parts))
    return ""


def sync_gmail(limit=100):
    bearer = access_token()
    imported = scanned = 0
    page = None
    while scanned < limit:
        params = {"q": "category:promotions newer_than:90d", "maxResults": min(100, limit - scanned)}
        if page:
            params["pageToken"] = page
        listing = _request(API + "?" + urlencode(params), bearer=bearer)
        ids = listing.get("messages", [])
        if not ids:
            break
        for item in ids:
            raw = _request(API + "/" + item["id"] + "?format=full", bearer=bearer)
            scanned += 1
            headers = {h["name"].lower(): h["value"] for h in raw.get("payload", {}).get("headers", [])}
            message = {
                "id": raw["id"], "subject": headers.get("subject", ""),
                "sender": headers.get("from", ""), "body": _body(raw.get("payload", {})),
                "received": datetime.fromtimestamp(int(raw["internalDate"]) / 1000, timezone.utc),
                "url": "https://mail.google.com/mail/u/0/#all/" + raw["id"],
            }
            deal = extract_deal(message)
            if deal:
                save_deal(deal)
                imported += 1
        page = listing.get("nextPageToken")
        if not page:
            break
    set_setting("last_sync", datetime.now(timezone.utc).isoformat())
    return scanned, imported
