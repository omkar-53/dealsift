# DealSift build log

## Original milestones

The project began as a Python prototype in four Git commits. It proved the local feed, Gmail read-only flow design, sample data and shopping assistant. The user then chose **Node.js and TypeScript only**, so the implementation was migrated rather than keeping two backends.

## TypeScript migration — 2026-11-29

1. **Stack and name:** Chose DealSift; Node 22+, native TypeScript execution, built-in HTTP and SQLite. Added `package.json`, lockfile and strict `tsconfig.json`.
2. **Feature migration:** Rebuilt the parser, SQLite storage, sample data, Gmail OAuth/sync, local shopping assistant, optional Gemini explanation and web interface in `src/*.ts`. Kept the database schema compatible with saved local data.
3. **Verification:** `npm run typecheck` passed; `npm test` passed (3 parser tests); local HTTP smoke test passed for home, sample import, active and expired views, and assistant budget response.
4. **External checks:** Live Gmail and Gemini are pending the owner's OAuth credentials and API key. No external API was called during the local smoke test.

## GitHub

Repository: https://github.com/omkar-53/email-deal-digest

Track each completed migration milestone in Git. Personal credentials, tokens, `.env` and the database remain ignored.
