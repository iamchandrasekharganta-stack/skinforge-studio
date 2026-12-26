# SKINFORGE STUDIO — Verification Log, Launch Checklist & 4-Week $0 Pilot Plan

## 1. Environment Readiness Distinction
- **Working Locally (Verified):** Storefront, 360° Orbital Studio, Multi-Product Cutting Mat, Auto-Resizing Printed Sheet Wall, Customer Account/Orders/Claims, 6-Tab `/admin` CMS, and SQLite CLI run locally at `$0` external cost (`APP_MODE=private-noindex`, `demoFixtures=true`).
- **Verified for Staging / Pre-Launch:** Automated tests (`M1–M6`), Headless Chrome responsive audit, dual-mode SEO (`launch-test-harness`), and production default-credential startup guards are verified.
- **Publicly Live:** **NOT LIVE.** Live payment gateways, transactional emails, DNS/custom domains, and public indexation remain disabled until explicit owner approval.

---

## 2. Automated Verification Matrix (`npm run verify`)
| Milestone / Check | Scope Covered | Status |
| :--- | :--- | :--- |
| **M1 — Storefront, 3 Categories & Fallback** | 3 categories (`Phones`, `Laptops`, `PS5`), 26 skins × 14 devices (364 active SKUs), collective bulk bag add, JS-off bag/checkout persistence after restart, held/revoked SKU suppression | `PASS` |
| **M2 — Sync Quarantine & Backup Integrity** | `asset_grants` SHA-256 verification on disk, UTC/DST formatting, `<= 0` price rejection, empty & `> 30%` missing-SKU quarantine, backup restore re-applying `revoked_skus` | `PASS` |
| **M3 — Headless Chrome Visual & Interactive Audit** | Responsive checks (`1440`, `1280`, `768`, `390`, `320`), 0 public `/admin` or `Track Order` links, 360° homepage pointer drag + moving rings + explode + peel, 3-device cutting mat, Auto-Resizing Printed Sheet Board (shrunk when filtered), `/skins/{slug}` 3D switch/drag/zoom, all 6 `/admin` tabs | `PASS` |
| **M4 — SEO Crawl & XSS/SSRF Security** | `private-noindex` vs `launch-test-harness`, 20-route crawl (`200`/`404`/`410`/`303`), `Product` JSON-LD only on active eligible PDPs, HTML & JSON-LD escaping, `/legal/*` draft disclaimers, SSRF guard | `PASS` |
| **M5 & M6 — Byte Budgets, CMS & Upload Security** | Compressed gzip targets (`cssGz <= 25 KB`, `jsGz <= 25 KB`, initial `/` bundle `<= 180 KB`), `/admin` auth (`303`/`401`), checkout/cancel atomic stock sync, `/account` tracking & claim reply sync, CSV formula escaping, magic-byte upload rejection & `HTTP 206` video streaming, orphan upload cleanup, production credential guard | `PASS` |
| **CLI Lifecycle Check** | `seed` → `sync --dry-run` → `sync` → `hold` → `health` against isolated SQLite DB | `PASS` |

---

## 3. Commercial Launch & Spend Approval Checklist (Requires Explicit Owner Sign-Off)
1. **Owner Security Credentials:** Set custom `ADMIN_EMAIL`, `ADMIN_PASSWORD` (`>= 10` chars), `SESSION_SECRET` (`>= 32` chars), and `DEMO_FIXTURES=0` before running `APP_MODE=production`.
2. **Physical Vinyl Prototyping ($0 Software / Material Cost):** Test precision die-cut fitment and residue-free peel across real **Phones**, **Laptops**, and **PS5** units prior to accepting orders.
3. **Brand, Domain & Legal Entity:** Clear business name/trademark, purchase custom domain + DNS, form legal entity / tax registration, and have counsel finalize all 6 `/legal/*` draft templates.
4. **Support Mailbox & Payment Gateway:** Configure a monitored support inbox and obtain explicit sign-off for Stripe/Razorpay transaction fees and hosting tier (`Node VPS` or `Cloudflare Workers + D1`).
5. **Visual Asset Confirmation:** Confirm commercial clearance for final replacement product photography in `asset_grants`.

---

## 4. 4-Week Lean `$0`-First Pilot Plan
- **Week 1 — Fitment & Cutout Validation:** Cut physical vinyl samples across core phone, laptop, and PS5 silhouettes; target `< 2%` miscut defect rate and verify zero adhesive residue after 7-day thermal heat-peel testing.
- **Week 2 — Curated Signature Catalog (8 Rolls + Printed Sheet Wall):** Stock 8 architectural rolls + flagship printed sheets in SQLite (`npm run sync`), verify `< 1` minute device discovery to preview checkout across 5 real usability testers (`>= 4/5` pass rate).
- **Week 3 — Organic Creator & Campus Seeding ($0 Ad Spend):** Share sample wraps with peer hardware reviewers/gamers; track organic referral conversions and weekly owner CMS support effort (`Orders`, `Claims`, `.sqlite` backups).
- **Week 4 — Staging Review & Gateway Sign-Off:** Review usability friction, defect logs, and pilot unit economics before requesting owner approval to connect live checkout or paid distribution.
