"""Run with `python3 app.py`, then open http://127.0.0.1:8000."""

import html
import json
import os
from pathlib import Path
import secrets
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import gmail
from assistant import recommend
from deals import deal_score
from sample_data import load_samples
from storage import get_setting, list_deals, set_hidden

ROOT = Path(__file__).parent
CSRF = secrets.token_urlsafe(24)


def load_env():
    """Read a tiny local .env file without adding a package dependency."""
    path = ROOT / ".env"
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env()
PORT = int(os.environ.get("PORT", "8000"))


def e(value):
    return html.escape(str(value or ""), quote=True)


def card(deal):
    expired = bool(deal["expires"] and deal["expires"] < datetime.now().date().isoformat())
    status = "Expired" if expired else ("Hidden" if deal["hidden"] else "Active")
    detail = e(deal["detail"] or deal["subject"])
    link = f'<a href="{e(deal["source_url"])}" target="_blank" rel="noopener">Open original email ↗</a>' if deal["source_url"] else '<span class="muted">Sample deal</span>'
    action = "Show" if deal["hidden"] else "Hide"
    return f'''<article class="deal"><div class="deal-top"><span class="brand">{e(deal["brand"])}</span><span class="badge {status.lower()}">{status}</span></div>
      <h3>{e(deal["offer"])}</h3><p class="subject">{e(deal["subject"])}</p>
      <p class="detail">{detail}</p><div class="facts">
      <span>Code: <strong>{e(deal["code"]) or "None found"}</strong></span>
      <span>Minimum: <strong>{('$' + str(int(deal['minimum']))) if deal['minimum'] else 'Not found'}</strong></span>
      <span>Expires: <strong>{e(deal['expires']) or 'Not found'}</strong></span></div>
      <div class="card-actions">{link}<form method="post" action="/hide"><input type="hidden" name="csrf" value="{CSRF}"><input type="hidden" name="id" value="{e(deal['message_id'])}"><input type="hidden" name="hidden" value="{0 if deal['hidden'] else 1}"><button class="text-button">{action}</button></form></div></article>'''


def page(content, title="Deal Digest", notice=""):
    connected = gmail.TOKEN.exists()
    last = get_setting("last_sync")
    status = "Gmail connected" if connected else "Gmail not connected"
    sync = f'<form method="post" action="/sync"><input type="hidden" name="csrf" value="{CSRF}"><button>Sync Gmail</button></form>' if connected else ''
    connect = '<a class="button secondary" href="/connect">Connect Gmail</a>' if gmail.CREDS.exists() and not connected else ''
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{e(title)}</title><link rel="stylesheet" href="/static/style.css"></head>
    <body><header><div class="wrap header"><div><a class="logo" href="/">✉ Deal Digest</a><p class="tagline">Promotional emails, made useful.</p></div><nav><a href="/">Deals</a><a href="/assistant">Shopping assistant</a><a href="/about">How it works</a></nav></div></header>
    <main class="wrap"><div class="intro"><div><span class="eyebrow">LOCAL STUDENT PROJECT</span><h1>{e(title)}</h1><p>One place for offers, codes, minimums and dates. Always check the source email before buying.</p></div><div class="connection"><span class="connection-status">● {status}</span><small>{'Last sync: ' + e(last[:16].replace('T',' ')) + ' UTC' if last else 'No Gmail sync yet'}</small><div class="actions">{sync}{connect}<form method="post" action="/demo"><input type="hidden" name="csrf" value="{CSRF}"><button class="secondary">Load sample deals</button></form></div></div></div>
    {f'<div class="notice">{e(notice)}</div>' if notice else ''}{content}</main><footer class="wrap">Built with Python + SQLite · Gmail access is read-only · Data stays on this computer</footer></body></html>'''


class Handler(BaseHTTPRequestHandler):
    def _send(self, content, status=200, content_type="text/html; charset=utf-8"):
        data = content.encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(data)

    def _redirect(self, path):
        self.send_response(303)
        self.send_header("Location", path)
        self.end_headers()

    def _form(self):
        size = int(self.headers.get("Content-Length", "0"))
        if size > 10000:
            raise ValueError("Request too large")
        return {k: v[0] for k, v in parse_qs(self.rfile.read(size).decode()).items()}

    def do_GET(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        if parsed.path == "/static/style.css":
            return self._send((ROOT / "static" / "style.css").read_text(), content_type="text/css; charset=utf-8")
        if parsed.path == "/connect":
            try:
                return self._redirect(gmail.begin_auth(PORT))
            except Exception as error:
                return self._send(page("", notice=str(error)), 400)
        if parsed.path == "/oauth/callback":
            try:
                gmail.finish_auth(qs.get("state", [""])[0], qs.get("code", [""])[0], PORT)
                return self._redirect("/?notice=Gmail+connected.+Click+Sync+Gmail+to+import+deals.")
            except Exception as error:
                return self._send(page("", notice=str(error)), 400)
        if parsed.path == "/":
            include = qs.get("show", [""])[0] == "all"
            query = qs.get("q", [""])[0][:100]
            deals = list_deals(include_expired=include, query=query)
            deals.sort(key=lambda d: deal_score(d), reverse=True)
            active = len(list_deals())
            body = f'''<section class="toolbar"><div><h2>{active} active deal{'s' if active != 1 else ''}</h2><p>Expired offers are hidden automatically from this feed.</p></div><form method="get" class="search"><input name="q" value="{e(query)}" placeholder="Search stores or offers"><button>Search</button></form></section>
            <div class="tabs"><a class="{'selected' if not include else ''}" href="/">Active</a><a class="{'selected' if include else ''}" href="/?show=all">All, including expired</a></div>
            <section class="grid">{''.join(card(d) for d in deals) or '<div class="empty"><h3>No deals here yet</h3><p>Load the sample deals, or connect Gmail and sync your Promotions folder.</p></div>'}</section>'''
            return self._send(page(body, notice=qs.get("notice", [""])[0]))
        if parsed.path == "/assistant":
            question = qs.get("q", [""])[0][:500]
            ranked, answer = recommend(question) if question else ([], "Ask about a product or gift to search your active deals.")
            body = f'''<section class="assistant-box"><h2>What are you shopping for?</h2><form method="get" class="ask"><input name="q" value="{e(question)}" required maxlength="500" placeholder="Running shoes under $120"><button>Find deals</button></form><p class="hint">Uses local matching for free. Add a Gemini API key for a short AI explanation.</p></section>
            <div class="answer">{e(answer)}</div><section class="grid">{''.join(card(d) for d in ranked)}</section>'''
            return self._send(page(body, "Shopping assistant"))
        if parsed.path == "/about":
            body = '''<section class="about"><h2>Simple by design</h2><ol><li>Gmail OAuth grants read-only access to recent Promotions messages.</li><li>Small parsing rules find discounts, codes, minimums and expiry dates.</li><li>SQLite saves a short excerpt and the source link on your computer.</li><li>The feed hides expired offers; the assistant ranks active deals.</li></ol><p>Only the optional AI explanation sends selected deal summaries to Gemini. This is a local, single-user learning project. The app never modifies or archives Gmail messages.</p><p>See README.md for setup, limitations, and privacy details.</p></section>'''
            return self._send(page(body, "How it works"))
        self._send(page("<p>Page not found.</p>", "Not found"), 404)

    def do_POST(self):
        try:
            form = self._form()
            if not secrets.compare_digest(form.get("csrf", ""), CSRF):
                return self._send(page("", notice="Invalid form token. Refresh and try again."), 403)
            if self.path == "/demo":
                load_samples()
                return self._redirect("/?notice=Sample+deals+loaded.")
            if self.path == "/hide":
                set_hidden(form.get("id", ""), form.get("hidden") == "1")
                return self._redirect("/")
            if self.path == "/sync":
                scanned, imported = gmail.sync_gmail()
                return self._redirect(f"/?notice=Scanned+{scanned}+emails%3B+saved+{imported}+deals.")
            return self._send(page("", notice="Unknown action"), 404)
        except Exception as error:
            return self._send(page("", notice=f"Action failed: {error}"), 400)


def scheduled_sync():
    while True:
        time.sleep(3600)
        if gmail.TOKEN.exists():
            try:
                last = get_setting("last_sync")
                if not last or (datetime.now(timezone.utc) - datetime.fromisoformat(last)).total_seconds() > 6 * 3600:
                    gmail.sync_gmail()
            except Exception as error:
                print("Scheduled sync failed:", error)


if __name__ == "__main__":
    threading.Thread(target=scheduled_sync, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Open http://127.0.0.1:{PORT}")
    server.serve_forever()
