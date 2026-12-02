# DealSift

**DealSift** turns Gmail Promotions emails into one useful, searchable deal feed. It extracts the store, discount, coupon code, minimum spend and expiry date when those details are present. Expired deals leave the active feed automatically. The shopping assistant finds matching active deals and can optionally ask Gemini to explain them.

The feed has quick filters for active deals, offers expiring within seven days, deals with codes, hidden deals and the full saved list. Each card puts the offer and deadline first; open **Offer details** for the email excerpt. Search keeps the selected filter.

This is a local, single-user **Node.js + TypeScript** student project. The runtime uses Node's built-in HTTP server and SQLite, so there is no backend framework or hosted database to set up. Node currently labels type stripping and SQLite experimental; the app requires **Node 22.13 or newer**.

## Try it first

```bash
cd /path/to/dealsift
npm install
npm run dev
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Click **Load sample deals** to add four clearly fictional offers. Try **Shopping assistant** with `running shoes under $120` or `birthday gift for my sister`. The **All, including expired** tab shows an expired sample that is hidden from the active feed. Stop the server with Ctrl+C.

The app creates `data/deals.db` locally. Existing data from the earlier Python version uses the same SQLite schema and remains readable. The server only listens on `127.0.0.1`; it has no user login and should stay on your own computer.

## Connect Gmail

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API**.
2. Configure the OAuth consent screen in **Google Auth platform**. For personal Gmail, choose **External**, leave the app in **Testing**, and add your own address as a test user. Add the Gmail read-only scope under Data Access if requested.
3. Under **Clients**, create an OAuth client of type **Desktop app**. Download the JSON and save it in this folder as `credentials.json`.
4. Start DealSift with `npm run dev`. Click **Connect Gmail**, sign in, and approve read-only access. Google returns you to `http://127.0.0.1:8000/oauth/callback`.
5. Click **Sync Gmail**. DealSift scans up to 100 recent messages matching `category:promotions newer_than:90d`. It saves only messages with a recognizable discount and removes sample cards after a successful sync. You can sync again manually; while the server stays open it also checks about every six hours.

The app asks only for [`gmail.readonly`](https://developers.google.com/workspace/gmail/api/auth/scopes). It **never changes, deletes or archives Gmail messages**. “Hide” and expiry filtering affect only DealSift's feed. If Google rejects sign-in, check that your address is a test user and that you used a Desktop client. Testing-mode authorization may need reconnection later. Use **Disconnect** in the app to delete the local token; you can also revoke access in your Google Account.

`credentials.json`, `.env`, `data/token.json` and `data/deals.db` are excluded from Git. Do not commit or share them. Deleting `data/deals.db` removes saved and sample deals.

## Optional Gemini explanations

The shopping assistant's local matching works without an API key. For an AI explanation, get a key from [Google AI Studio](https://aistudio.google.com/apikey), copy `.env.example` to `.env`, and edit it:

```text
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.1-flash-lite
```

Restart the server after saving. The default model was chosen for its limited free tier and low paid token prices on [Google's pricing page](https://ai.google.dev/gemini-api/docs/pricing). Check current quotas before enabling billing. **Free-tier Gemini data may be used to improve Google's products.** Local matching remains the default even with a key. Only when you tick **Use Gemini for this answer** does DealSift send your shopping question and a summary of up to five matching deals: store, subject, offer, code, minimum and expiry. It does not send full email bodies. Leave `GEMINI_API_KEY` blank for fully local use.

The assistant does not know product prices from a store-wide coupon. It will not claim a final purchase fits a budget. Always open the original email and check exclusions, availability and final price.

## Folder guide

| File | Purpose |
| --- | --- |
| `src/server.ts` | Local pages, forms and scheduled sync |
| `src/gmail.ts` | Google OAuth, token refresh and read-only Gmail sync |
| `src/deals.ts` | Offer, code, minimum, date and relevance rules |
| `src/storage.ts` | SQLite storage and settings |
| `src/assistant.ts` | Local recommendations and optional Gemini call |
| `src/sample-data.ts` | Four fictional offers for practice |
| `src/deals.test.ts` | Parser tests |
| `src/types.ts` | Shared TypeScript data shapes |
| `static/style.css` | Responsive design |
| `PROJECT_LOG.md` | Milestones and verification record |

The data flow is **Gmail or samples → `extractDeal()` → SQLite → active feed → shopping assistant**. Read one file at a time and follow the function names.

## Checks

```bash
npm run typecheck
npm test
```

Then run the sample flow in the browser. Tests do not call Gmail or Gemini; live integration needs your own credentials and key.

## Limits and good next steps

- Extraction uses small, explainable rules. It handles common percent discounts and **US-dollar** amounts, but can miss image-only emails, several offers in one message and complex exclusions.
- An unknown expiry stays visible; only a recognized past date hides a deal.
- Relevance is word matching plus a simple discount score, not a product search engine.
- DealSift saves a 500-character plain-text email excerpt locally. Review your own data and backups before sharing this computer.
- Scheduled sync runs only while the local server is open. A hosted multi-user version would need login, encrypted token storage, background jobs and Google OAuth verification.

Useful next improvements: edit extracted details, support other currencies, parse more coupon terms and let the user configure the Gmail search. Make each improvement in a small commit with a relevant test.
