# Fossgram

Peer-to-peer escrow for sharing file and link access, paid or free, built on
TON. Vanilla JavaScript throughout — no bundler, no transpiler.

A publisher locks a link; the backend verifies it, seals the destination with
a server-side key, and stores only the ciphertext in the public feed. A buyer
unlocks it by completing a sponsored task or by paying **5 GRAM**, **8 USDT**
or **8 USDC** on TON. The server verifies the actual on-chain transfer before
releasing the URL.

## Contents

- [Architecture](#architecture)
- [Payments on TON](#payments-on-ton)
- [Routes](#routes)
- [Services](#services)
- [Getting started](#getting-started)
- [Deploying](#deploying)
- [Knowledge base and roadmaps](#knowledge-base-and-roadmaps)
- [Environment](#environment)
- [Commands](#commands)
- [Brand asset](#brand-asset)

## Brand asset

`public/fossgram-mark.svg` is the source of truth for the Fossgram mark. It
uses only navy `#0B2447` and sky `#4FB4E8`, so it reproduces on any canvas —
screens, print, gifts and clothing. The favicon, PWA icons, Apple touch icon
and OG card are all generated from the same geometry.

## Architecture

```
Browser (public/, native ES modules)
  ├── services/     feed · search · lock · payment · roadmap · admin · wallet
  ├── core/         router · bus · shell · service lifecycle
  └── shared/       drop shape and column projection (shared with Functions)

Cloudflare Pages Functions (functions/)
  ├── /api/drops        publish + public feed
  ├── /api/verify       link safety judgement
  ├── /api/unlock       TON payment verification + URL release
  ├── /api/admin/*      token-authenticated curation
  └── _lib/             turso · crypto · ton · verify/*

Turso (SQLite)
  ├── drops             public rows (read by the browser with a scoped token)
  ├── drop_secrets      ciphertext + IV (never readable by the browser)
  └── unlocks/ad_tasks  unlock records and sponsored-task gates
```

Two operations cannot happen in the browser: sealing a URL (needs
`LOCKDROP_MASTER_KEY`) and releasing it (needs a verified TON transfer). Those
run server-side. Everything the frontend *reads* goes straight to Turso with a
read-only token scoped to the `drops` table.

## Payments on TON

- Wallets connect through **TON Connect** (`@tonconnect/ui`, loaded from a
  pinned CDN bundle at runtime). A `tonconnect-manifest.json` must be served
  from the app origin.
- Prices are flat: **5 GRAM** (native TON) or **8 USDT / 8 USDC** per unlock.
  No other tokens are accepted.
- The payment carries the drop id in the message comment.
- `/api/unlock` queries **TonAPI** for the receiving wallet's events and
  matches recipient, token, amount and comment. It never trusts the browser.
- Unlocks are idempotent: a payment reference already recorded cannot be
  reused.

The receiving wallet is configured with the `TON_WALLET_ADDRESS` secret.
`TONAPI_TOKEN` is optional and raises the TonAPI rate limit.

Free drops and sponsored-task unlocks are unchanged: an 8-second task is
created server-side and gated before the URL is released.

## Routes

| Hash | View |
| --- | --- |
| `#/` | Feed (chronological or path mode) |
| `#/drop/<id>` | Drop detail + unlock |
| `#/lock` | Three-step publish wizard |
| `#/admin` | Token-gated admin dashboard |

## Services

Each service owns its state and is composed by `public/app/main.js`:

- **feed** — drop list, category rail, path rail and mode toggle.
- **search** — query state and both composers (desktop pill + mobile dock).
- **lock** — the publish wizard.
- **payment** — drop detail and unlock flow.
- **roadmap** — joins the static manifest to published drops and tracks
  progress locally.
- **admin** — curation with a server-checked token.
- **wallet** — TON Connect session and payment sending.

Services communicate through `core/bus.js`; they never import each other's
internals.

## Getting started

Prerequisites: Node.js 22 and a Turso database.

```sh
npm install
cp .env.example .dev.vars   # fill in the secrets
npm run schema              # apply schema.sql to the local Turso DB
npm run dev                 # wrangler pages dev on port 8788
npm run lint && npm run check && npm test
```

## Deploying

The project is a **direct upload** — no GitHub connection. Publishing is
manual:

```sh
npm run deploy
```

`scripts/stamp.mjs` copies `public/` into `.pages/` and appends `?v=<hash>` to
every intra-app import and asset URL, then Wrangler uploads `.pages/`. Without
the stamp, returning visitors keep running stale JavaScript.

## Knowledge base and roadmaps

Roadmaps are imported from **local markdown files only** — no Google Drive
API, OAuth token or third-party CLI is involved, so nothing can touch your
Google account.

Put one folder per roadmap under `content/roadmaps/<slug>/`, with one `.md`
file per step. Each file can declare front matter (`id`, `slug`, `title`,
`summary`, `track`, `url`), where `url` is the destination revealed on unlock.
Then import one roadmap at a time:

```sh
node scripts/import-local.mjs "my-roadmap"
```

The importer derives order from front matter (with filename exam-topic
fallbacks), merges into `public/data/roadmaps.json`, and prints the payload
for seeding. Optional stage labels live in `scripts/kb-stages.json` and
curated step summaries in `scripts/kb-summaries.json`.

After seeding, paid paths are gated explicitly:

```sh
node scripts/gate-roadmaps.mjs
```

`scripts/kb-gating.json` names the paid paths and their price (Beej Git
Essentials and Linux From Scratch at 5 GRAM; FreeBSD Handbook at 3 GRAM per
chapter). GRAM prices of 3 and 5 are accepted by the publish API; other paths
remain free. Seeding publishes each step with `roadmapSlug`/`stepSlug` and
the file's `url` as the sealed link.

## Environment

Secrets (set with `wrangler pages secret put <NAME>`):

| Name | Purpose |
| --- | --- |
| `TURSO_DATABASE_URL` | libsql URL |
| `TURSO_AUTH_TOKEN` | server write token |
| `LOCKDROP_MASTER_KEY` | 32-byte key used to seal URLs |
| `ADMIN_TOKEN` | admin bearer token |
| `TON_WALLET_ADDRESS` | TON address receiving payments |
| `TONAPI_TOKEN` | optional TonAPI key |
| `ADSGRAM_BLOCK_ID` | rewarded-video block (Telegram) |
| `MONETAG_DIRECT_LINK` | sponsored-task link on the web |
| `MONETAG_ZONE_ID` | Monetag Telegram Mini App rewarded zone |
| `MONETAG_WEBSITE_ZONE_ID` | Monetag Website rewarded zone (browser) |
| `ADS_POSTBACK_SECRET` | shared secret for server-verified ad rewards |

### Verified ad rewards

When `ADS_POSTBACK_SECRET` is set, an ad-gated unlock is released only after
Monetag calls `GET /api/ads/postback` with that secret, the server task id as
`ymid`, and `reward_event_type=valued`. Configure this URL in Monetag's main
rewarded zone:

```
https://drops.ugaplex.com/api/ads/postback?secret=<ADS_POSTBACK_SECRET>&ymid={ymid}&reward_event_type={reward_event_type}
```

The endpoint acknowledges unvalued or unknown events with 200 so Monetag
stops retrying. Until the secret is configured, the existing server-gated
timer remains the unlock gate.

`public/turso.json` carries only a read-only token scoped to `drops:data_read`.
There is deliberately no write token in the browser.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local Pages dev server |
| `npm run deploy` | Stamp and deploy |
| `npm run lint` | Parse every JS file |
| `npm run check` | Category sync, module graph, PWA assets, Turso read path |
| `npm test` | Unit tests (including TON verification) |
| `npm run schema` | Apply `schema.sql` |

## Licence

See the repository licence file.
