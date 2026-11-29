"""SQLite storage; all personal data stays in the local data directory."""

import sqlite3
from pathlib import Path

DATA = Path(__file__).parent / "data"
DB = DATA / "deals.db"


def connect():
    DATA.mkdir(exist_ok=True)
    connection = sqlite3.connect(DB)
    connection.row_factory = sqlite3.Row
    connection.execute("""CREATE TABLE IF NOT EXISTS deals (
        message_id TEXT PRIMARY KEY, brand TEXT NOT NULL, subject TEXT NOT NULL,
        offer TEXT NOT NULL, percent INTEGER, amount REAL, code TEXT, minimum REAL,
        expires TEXT, received TEXT NOT NULL, detail TEXT NOT NULL,
        source_url TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
    )""")
    connection.execute("""CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)""")
    return connection


def save_deal(deal):
    keys = list(deal)
    with connect() as db:
        db.execute(f"INSERT INTO deals ({','.join(keys)}) VALUES ({','.join('?' for _ in keys)}) "
                   "ON CONFLICT(message_id) DO UPDATE SET " +
                   ",".join(f"{key}=excluded.{key}" for key in keys if key != "message_id"),
                   [deal[key] for key in keys])


def list_deals(include_expired=False, query=""):
    from datetime import date
    with connect() as db:
        rows = [dict(row) for row in db.execute("SELECT * FROM deals ORDER BY received DESC")]
    if not include_expired:
        rows = [row for row in rows if not row["hidden"] and (not row["expires"] or row["expires"] >= date.today().isoformat())]
    if query:
        terms = query.lower().split()
        rows = [row for row in rows if all(term in (row["brand"] + " " + row["subject"] + " " + row["detail"]).lower() for term in terms)]
    return rows


def set_hidden(message_id, hidden):
    with connect() as db:
        db.execute("UPDATE deals SET hidden=? WHERE message_id=?", (int(hidden), message_id))


def set_setting(key, value):
    with connect() as db:
        db.execute("INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))


def get_setting(key):
    with connect() as db:
        row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return row[0] if row else None
