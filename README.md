# Exceed Props — a 1% property selling agent

Exceed Props is a web app that **acts as your estate agent for a flat 1% commission**.
Homeowners sign up, add their property (with AI help for pricing and the listing
description), accept a simple 1% mandate, and the app **lists the property on
Property24 on their behalf** — instead of the usual 5–7% agent fee.

## What it does

- **Seller onboarding** — sign up / sign in (JWT auth).
- **AI selling assistant** (Claude `claude-opus-4-8`):
  - suggests a realistic asking-price range for the property,
  - generates a polished Property24-ready listing description,
  - a chat assistant for pricing, viewings, offers, paperwork, etc.
  - Works without a key too — falls back to built-in heuristics/templates.
- **1% mandate** — transparent agreement, accepted in-app before listing.
- **Property24 syndication** — builds a Property24-compatible listing feed and
  submits it. Runs in **sandbox mode** out of the box, or **live** when agency
  feed credentials are configured.
- **Buyer enquiries** — captured per listing (public endpoint, also usable as a
  Property24 lead webhook) and shown to the seller.
- **Agency admin** — dashboard of all listings, status management, sale-price
  capture and 1% commission totals.

## Architecture

- **Backend** — Node/Express + SQLite + JWT (`backend/`)
  - `server.js` — API + static hosting
  - `ai.js` — Claude integration (pricing, description, chat) with template fallback
  - `property24.js` — Property24 feed builder + submission (sandbox/live)
  - `db.js` — schema + promise helpers
- **Frontend** — vanilla HTML/CSS/JS (`frontend/`): landing page, dashboard,
  listing wizard, assistant chat, admin.

## Run it

```bash
cd backend
npm install
npm start
# open http://localhost:3000
```

## Environment variables

| Var | Purpose |
| --- | --- |
| `PORT` | server port (default 3000) |
| `SECRET` | JWT signing secret |
| `COMMISSION_RATE` | commission percent (default `1.0`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | seed an agency admin account on first boot |
| `ANTHROPIC_API_KEY` | enables the AI features (pricing, description, chat) |
| `ANTHROPIC_MODEL` | override the model (default `claude-opus-4-8`) |
| `P24_FEED_ENDPOINT`, `P24_API_KEY`, `P24_AGENCY_ID`, `P24_AGENCY_NAME` | enable **live** Property24 syndication; without them the app runs in sandbox mode |
| `DB_PATH` | SQLite file path (default `backend/data.sqlite`) |

> **Property24 note:** live syndication requires a registered-agency feed
> agreement with Property24. The app generates the listing feed and POSTs it to
> the configured endpoint; in sandbox mode it produces the exact payload and a
> simulated reference so the full flow is testable without a P24 account.
