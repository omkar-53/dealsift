# Deal Digest

A small local web app that turns Gmail Promotions emails into a searchable deal feed. It extracts a store, discount, coupon code, minimum order, and expiry date when those details are recognizable. Expired deals leave the active feed automatically. A shopping assistant searches the active deals and can optionally use Gemini to explain the best matches.

This is a **single-user student project**, built with Python's standard library and SQLite. It runs on your own computer. No paid hosting or Python packages are required.

## Try it in two minutes

1. Install Python 3.9 or newer.
2. In this folder run `python3 app.py`.
3. Open [http://127.0.0.1:8000](http://127.0.0.1:8000).
4. Click **Load sample deals**. These four offers are fictional and labeled as samples.
5. Open **Shopping assistant** and try `running shoes under $120` or `birthday gift for my sister`.
6. Use **All, including expired** to see the expired sample. Use **Hide** and **Show** to organize the local feed.

The app creates `data/deals.db` on first use. Stop it with Ctrl+C. The server listens only on `127.0.0.1`; keep it local because there is no user login.

## Connect your Gmail account

The app uses Google's OAuth consent flow with the **read-only** `gmail.readonly` scope. It never changes, deletes, or archives messages in Gmail.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Gmail API**.
2. Under **Google Auth platform**, configure the consent screen. For a personal Gmail account, choose **External**, keep the app in **Testing**, and add your own Gmail address as a test user. Add the Gmail read-only scope under Data Access if requested.
3. Under **Clients**, create an OAuth client of type **Desktop app**. Download its JSON file and save it in this project folder as `credentials.json`.
4. Run `python3 app.py`, open the local page, and click **Connect Gmail**. Sign in to your own Google account and approve read-only access. Google redirects back to the local app.
5. Click **Sync Gmail**. The app scans up to 100 messages from `category:promotions newer_than:90d` and saves recognizable discounts. Press Sync again whenever you want; while the app is running, it also syncs roughly every six hours.

If Google shows a testing or unverified-app warning, check that you are using the project you created and that your Gmail address is listed as a test user. A testing-mode authorization may expire and require reconnection. The exact redirect callback used by this app is `http://127.0.0.1:8000/oauth/callback` (or your chosen `PORT`). Desktop OAuth clients support loopback redirects. If you change the OAuth scope, remove `data/token.json` and connect again.

Your OAuth client file, access token, and SQLite database are excluded from Git by `.gitignore`. Keep `credentials.json`, `data/token.json`, and `data/deals.db` private. To disconnect, stop the app, delete `data/token.json`, and revoke the app's access in your Google Account permissions. Deleting `data/deals.db` erases saved deals and sample data.

## Optional AI shopping assistant

Local matching works without an API key and costs nothing. For better natural-language explanations, create a key in [Google AI Studio](https://aistudio.google.com/apikey), copy `.env.example` to `.env`, and set:

```text
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.1-flash-lite
```

Restart the app. The default model was chosen because Google's [current pricing page](https://ai.google.dev/gemini-api/docs/pricing) lists a limited free tier and low paid token prices. Check your own quota and pricing before enabling billing. **Free-tier Gemini prompts may be used to improve Google's products.** When enabled, the app sends your shopping question and a short summary of at most five matching deals (store, subject, offer, code, minimum, expiry) to Gemini. It does not send the full stored email body. Leave `GEMINI_API_KEY` blank if you want fully local processing.

The assistant only recommends deals that match words in your request. It cannot know the final product price from a store-wide coupon, so it does not claim that a purchase meets your budget. Open the original email and check exclusions, product availability, and price.

## Beginner-friendly project map

| File | What it does |
| --- | --- |
| `app.py` | Local web server, pages, and buttons |
| `gmail.py` | Google sign-in, token refresh, and read-only message sync |
| `deals.py` | Small regex rules for offers, codes, dates, and ranking |
| `storage.py` | SQLite database and local settings |
| `assistant.py` | Local deal matching and optional Gemini request |
| `sample_data.py` | Four fictional emails for practice |
| `static/style.css` | Responsive page styling |
| `tests/test_deals.py` | Basic parser checks |
| `PROJECT_LOG.md` | Build milestones and verification |

The flow is: **Gmail or sample emails → `extract_deal()` → SQLite → active feed → shopping assistant**. Open a file and follow the function names. No framework, build step, or deployment service is hidden behind this project.

## Run checks

```bash
python3 -m unittest discover -s tests -v
```

Then run the app and test the sample path above. Live Gmail and Gemini calls require your own credentials; they are not covered by the local tests.

## Honest limits and next steps

- Extraction is deliberately rule-based. It recognizes common **US-dollar** amounts and percent-off text; unusual formats, image-only emails, multiple offers, and complex exclusions can be missed or misread.
- Missing expiration means **unknown**, not expired. The app hides deals only when it recognized an explicit past date. It does not archive Gmail mail.
- Relevance is word matching plus a simple discount score. It is useful for a small personal inbox, but it is not a product search engine.
- The app stores a 500-character cleaned email excerpt locally. Gmail HTML content is stripped to text. Review your database privacy before sharing your computer or backups.
- The scheduler runs only while `app.py` is open. A hosted, multi-user version would need proper login, encrypted token storage, background jobs, and Google's OAuth verification requirements.

Good next student improvements: a review/edit button for extracted details, currency support, better coupon terms, and a configurable Gmail search query. Add one change at a time with a test and a Git commit.

## Git history

Each milestone has its own commit. To publish this project after signing in to GitHub, create a repository and push this folder. Keep it private until you have checked the tracked files with `git status` and `git ls-files`; credentials and personal data should never be committed.
