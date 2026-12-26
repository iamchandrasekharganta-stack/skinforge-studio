# SKINFORGE STUDIO — Owner Handbook (No Coding Required)

Manage products, orders, tracking numbers, customer claims, homepage slides/videos, copy, and backups directly from your browser without touching code or terminal commands.

---

## 1. Starting Your Store (One Command or Double-Click)
- **Terminal:** Run `npm start` inside the project root (`npm run seed` initializes the local SQLite database on first run).
- **Mac Finder:** Double-click **`Start Store.command`** (right-click → Open once if macOS asks).
- **Storefront URL:** `http://127.0.0.1:4188`
- **Owner Dashboard URL:** Type `http://127.0.0.1:4188/admin` directly into your browser address bar (redirects cleanly to `/admin/login` when signed out; zero public Admin links appear anywhere on the storefront).
- **Default Local Preview Login:** `owner@skinforge.example` / `skinforge-owner-local` — **change this password in Tab 6 before launching publicly.**

---

## 2. Managing Everything in `/admin` (KPI Bar + 6 Tabs)
- **Top KPI Bar & Quick Filters:** View **Orders To Ship**, **Open Claims / Complaints**, **Live Skin Styles**, **Low-Stock SKUs (≤ 5)**, and **Order Volume**, plus one-click filter pills (`All`, `To Ship`, `Shipped`, `Open Claims`, `Low Stock`), **Export Orders (.csv)**, **Download Backup (.sqlite)**, **View Live Site**, and **Log Out**.
- **Two-Step Safe Delete:** Deleting any Order, Claim, Skin, or Slide requires clicking `Delete` → `Confirm Delete`. For skins referenced by past orders, use **Hide / Hold** instead so historical records stay intact.

### Tab 1: Orders & Tracking
1. Search orders by Order ID, customer email, or tracking number.
2. Update status (`Pending` → `Packed` → `Shipped` → `Delivered`, or `Cancelled` to automatically restore variant stock when cancelled prior to shipping).
3. Enter **Courier Name**, **Tracking ID**, and `https://` **Tracking URL** — changes sync immediately to the customer's **My Orders** view in `/account`.

### Tab 2: Claims Inbox
1. Review miscut, transit-damage, missing-item, and fit inquiries submitted via `/account` or `/support`.
2. Update status (`New`, `In Review`, `Replacement Sent`, `Resolved`, `Closed`), enter a customer-visible **Owner Reply**, and attach a **Replacement Tracking ID**.

### Tab 3: Skins & 3D Mockups
1. Add a new **Vinyl Roll** (Left Workbench Rack) or **Printed Sheet** (`Embossed Texture`, `3D Deep Embossed`, `Shine & Glitter`, `Prism Holographic`, `Soft-Touch Velvet`, `Satin UV Art` for the Open Sheet Wall), upload a flat `.jpg`/`.png`/`.webp` pattern file, and watch the **Live 3D Admin Preview** wrap **Phone, Laptop, and PS5** (with drag rotation and Zoom controls) before publishing.
2. Auto-generates SKUs across all 3 device categories (`Phones`, `Laptops`, `PS5`), replaces **3D Wrap Design** or **Sample Photo** on existing skins, toggles **Hide / Hold**, and edits per-device **Prices & Stock** in one table.

### Tab 4: Slides & Videos
- Search, reorder, edit titles/captions, replace media, **Hide**, or **Delete** homepage photos and small looping `.mp4`/`.webm` videos (up to 16 MB). When all slides are hidden/deleted, the storefront slider hides cleanly.

### Tab 5: Copy, Ticker & Fonts
- Edit hero headline, subcopy, 4 motto lines, protection section copy, footer disclosures, and **Font Preset**.
- Toggle the **Scrolling Statement Bar** ON/OFF — **only** your exact entered text scrolls across the bar.

### Tab 6: Brand, Password & Backup
- Edit Brand Name, Tagline, Domain, Legal Entity, Signer, Operating Country, Currency Symbol/Code, Tax Note, and Support Email (updates live without restart).
- Change your **Owner Password** (requires current password + `>= 10` chars) or click **Download Backup (.sqlite)** for an atomic WAL-checkpointed backup.

---

## 3. CLI Operations (`$0` Local Tools)
- `npm run seed` — Idempotent database seed (`node src/cli.ts seed --reset` resets catalog)
- `npm run sync:dry` — Validate `data/feeds/supplier-snapshot.json` without mutating DB
- `npm run sync` — Run catalog sync with `> 30%` missing-SKU quarantine & hold protection
- `npm run backup` — Create atomic `.sqlite` backup in `data/backups/`
- `npm run health` — Print DB counts, visibility totals & latest sync status
- `npm run verify` — Run complete isolated verification suite (`M1–M6` + Headless Chrome)
