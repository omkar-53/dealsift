# Build log

## Milestone 1 — Project skeleton
- Goal: A beginner-friendly, dependency-free local Python app.
- Status: Tested and committed (`9240fe6`).

## Milestone 2 — Deal feed and Gmail
- Goal: Extract useful offers, save them, hide expired deals, connect Gmail read-only.
- Status: Local feed, sample import, parser, and read-only OAuth code built. Local HTTP paths tested. Live Gmail awaits owner credentials.

## Milestone 3 — Shopping assistant and handover
- Goal: Local recommendations, optional low-cost AI, tests, setup documentation.
- Status: Local recommendations and optional Gemini API code built; parser tests and local HTTP sample flow tested. Live Gemini awaits owner key. README includes start-to-finish setup.

## Verification record (2026-11-29)
- `python3 -m unittest discover -s tests -v`: 3 passed.
- Python compile check: passed with a temporary pycache location.
- Local HTTP: empty state, sample import, active feed, expired/all view, and running-shoes assistant response passed.
- Gmail OAuth and Gemini: not run; no account credentials or API key are present.
- GitHub publishing: pushed to `https://github.com/omkar-53/email-deal-digest` on `main`.

This log records what was actually built and tested. Live Gmail and Gemini checks require the owner's credentials and are recorded separately from local tests.
