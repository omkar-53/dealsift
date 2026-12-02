# DealSift build log

## Original milestones

The project began as a Python prototype in four Git commits. It proved the local feed, Gmail read-only flow design, sample data and shopping assistant. The user then chose **Node.js and TypeScript only**, so the implementation was migrated rather than keeping two backends.

## TypeScript migration — 2026-11-29

1. **Stack and name:** Chose DealSift; Node 22+, native TypeScript execution, built-in HTTP and SQLite. Added `package.json`, lockfile and strict `tsconfig.json`.
2. **Feature migration:** Rebuilt the parser, SQLite storage, sample data, Gmail OAuth/sync, local shopping assistant, optional Gemini explanation and web interface in `src/*.ts`. Kept the database schema compatible with saved local data.
3. **Verification:** `npm run typecheck` passed; `npm test` passed (3 parser tests); local HTTP smoke test passed for home, sample import, active and expired views, and assistant budget response.
4. **External checks:** Gmail remains pending the owner's OAuth credentials. No external API was called during the initial local smoke test.

## Gemini check — 2026-11-29

- Confirmed `.env` contains a key without displaying or committing it; `.env` remains Git-ignored.
- Confirmed the SQLite database held exactly four fictional `demo-*` deals and no Gmail token before making a live request.
- Sent one running-shoes query through the local app. Gemini returned a specific Stride Running recommendation and correctly warned that a coupon alone cannot prove a final price under $120. No fallback message appeared.
- Real inbox data and Gmail OAuth are still untested.

## Gmail setup — 2026-11-29

- Google Cloud two-step verification was enabled by the owner.
- Found the existing Default Gemini Project; Gmail API was not enabled and OAuth was not configured.
- Prepared the OAuth branding form for DealSift with an External testing audience and the owner's support/contact email.
- Added an explicit per-query Gemini checkbox so imported Gmail deal summaries stay local by default.

## Live Gmail verification — 2026-12-02

- Created a local Desktop OAuth client in the existing Google Cloud project, enabled Gmail API, and connected the owner's account with `gmail.readonly`.
- Synced up to 100 recent Promotions messages. The local database contains 44 extracted Gmail deals; 41 were active on the verification date. The feed and source links loaded over local HTTP.
- Checked the shopping assistant with a running-shoes budget query. It returned local results without enabling Gemini for inbox data.
- Removed sample cards automatically after a successful Gmail sync so live results are clear. Credentials, the token, the Gemini key and the SQLite database remain Git-ignored.
- `npm run typecheck` and `npm test` passed after the integration.

## GitHub

Repository: https://github.com/omkar-53/dealsift

Track each completed migration milestone in Git. Personal credentials, tokens, `.env` and the database remain ignored.
