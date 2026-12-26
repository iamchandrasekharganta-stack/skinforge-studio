# SKINFORGE STUDIO — Precision Device Skins Storefront & No-Code CMS

Zero-dependency full-stack Node.js + TypeScript + SQLite (`node:sqlite`) e-commerce platform for precision vinyl wraps and printed design sheets across **Phones**, **Laptops**, and **PS5**.

## Core Highlights

- **360° Orbital HUD Bay & Left Vinyl Roll Rack:** Interactive 6-face CSS 3D device centerpiece suspended inside concentric moving cyber-HUD rings, with pointer/touch 360° rotation, exploded Z-layer inspection, corner peel reveal, and 8 cylindrical vinyl rolls on the left rack.
- **Multi-Product Collective Cutting Mat:** Select Phones, Laptops, and PS5 individually or simultaneously side-by-side on a precision cutting mat with live tactile telemetry and bulk cart checkout.
- **Auto-Resizing Open Space Printed Sheets Wall (`ArtWall`):** Pan (`up/down/left/right`) and zoom across 6 physical sheet categories (**Embossed Texture**, **3D Deep Embossed**, **Shine & Glitter**, **Prism Holographic**, **Soft-Touch Velvet**, **Satin UV Art**) with die-cut hardware cards, radar minimap, and a live 3D mockup pedestal preview. The open canvas automatically resizes based on active design count.
- **No-Code `/admin` CMS:** Direct-URL owner dashboard (hidden from public navigation) with Orders & Tracking sync, Claims Inbox, Skins & Live 3D Upload Preview, Homepage Slides/Videos (`HTTP 206` streaming), Copy & Exclusive Scrolling Ticker, Brand Settings, and `.sqlite` backups.
- **Zero-Spend & Security First:** Zero external runtime CDNs, `scrypt` + `timingSafeEqual` auth, HMAC-SHA256 `HttpOnly` cookies, magic-byte file validation, strict HTML/JSON-LD escaping, supplier sync quarantine (`> 30%` drop protection), and dual-mode SEO (`private-noindex` default).

## Requirements & Quick Start

- **Node.js `>= 24.0.0`** (runs native TypeScript + built-in `node:sqlite`)

```bash
npm run seed
npm start
```

Open `http://127.0.0.1:4188/` in your browser (or `http://127.0.0.1:4188/admin` for the Owner Dashboard).

## Verification & CLI Scripts

- `npm run verify` — Runs `M1–M6` integration tests, byte-budget verification, CLI lifecycle checks, and Headless Chrome responsive/UI audit.
- `npm run seed` — Seeds schema migrations & local catalog (`node src/cli.ts seed --reset` resets cleanly).
- `npm run sync:dry` / `npm run sync` — Runs supplier snapshot sync with quarantine protection.
- `npm run backup` / `npm run health` — Creates WAL-checkpointed SQLite snapshots or prints catalog health JSON.

## Production Security Note

Local preview defaults (`owner@skinforge.example` / `skinforge-owner-local` and `demoFixtures: true`) are strictly for local testing. Setting `APP_MODE=production` blocks startup unless `SESSION_SECRET` (`>= 32` chars), custom owner credentials, and `DEMO_FIXTURES=0` are configured. See [OWNER-HANDBOOK.md](./OWNER-HANDBOOK.md) for details.
