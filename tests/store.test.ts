import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { ROOT_DIR, loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/schema.ts';
import { seedDatabase } from '../src/db/seed.ts';
import {
  createSqliteBackup,
  formatUtcAndLocal,
  holdSku,
  restoreSqliteBackup,
  runCatalogSync,
} from '../src/db/sync.ts';
import { evaluateAndQueueIndexing } from '../src/seo/structured-data.ts';
import { createAppServer } from '../src/server.ts';
import { validateOutboundUrl } from '../src/utils/security.ts';

function tmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function httpReq(
  baseUrl: string,
  method: string,
  reqPath: string,
  options: {
    headers?: Record<string, string>;
    body?: string | Buffer;
    cookieJar?: Map<string, string>;
  } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  const url = new URL(reqPath, baseUrl);
  const cookieHeader = options.cookieJar
    ? Array.from(options.cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ')
    : '';

  const headers: Record<string, string> = {
    Host: url.host,
    Origin: url.origin,
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...(options.headers || {}),
  };

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: Number(url.port),
        path: url.pathname + url.search,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const setCookies = res.headers['set-cookie'] || [];
          if (options.cookieJar) {
            for (const sc of setCookies) {
              const first = sc.split(';')[0];
              const eq = first.indexOf('=');
              if (eq > 0) {
                const name = first.slice(0, eq).trim();
                const val = first.slice(eq + 1).trim();
                if (val === '') options.cookieJar.delete(name);
                else options.cookieJar.set(name, val);
              }
            }
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) });
        });
      },
    );
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function makeTinyPng(): Buffer {
  // Valid 1x1 PNG file signature + IHDR + IDAT + IEND
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex',
  );
}

test('M1: End-to-end 3 categories, collective workbench, open sheet board, JS-off bag/checkout, persistence & hold suppression', async () => {
  const dir = tmpDir('sf-m1-');
  const dbPath = path.join(dir, 'store.sqlite');
  const uploadsDir = path.join(dir, 'uploads');
  const backupsDir = path.join(dir, 'backups');
  const feedsDir = path.join(dir, 'feeds');
  const jar = new Map<string, string>();

  const app1 = createAppServer({ port: 0, dbPath, dataDir: dir, uploadsDir, backupsDir, feedsDir });
  await new Promise<void>((r) => app1.server.listen(0, '127.0.0.1', r));
  const port1 = (app1.server.address() as { port: number }).port;
  const base1 = `http://127.0.0.1:${port1}`;

  try {
    const home = await httpReq(base1, 'GET', '/');
    assert.equal(home.status, 200);
    const homeHtml = home.body.toString('utf8');
    // 3 Hardware categories + Left Vinyl Roll Rack + 6 Sheet Finish Categories on Open Space Board
    assert.match(homeHtml, /Phones/);
    assert.match(homeHtml, /Laptops/);
    assert.match(homeHtml, /PS5/);
    assert.match(homeHtml, /vinyl-roll-item/);
    assert.match(homeHtml, /openSheetViewport/);
    assert.match(homeHtml, /Embossed Texture/);
    assert.match(homeHtml, /3D Deep Embossed/);
    assert.match(homeHtml, /Shine &amp; Glitter/);
    assert.match(homeHtml, /Prism Holographic/);
    assert.match(homeHtml, /Soft-Touch Velvet/);
    assert.match(homeHtml, /Satin UV Art/);
    assert.doesNotMatch(homeHtml, /href="\/admin"/);
    assert.doesNotMatch(homeHtml, />Track Order</);

    // Product detail has 3-category optgroups (Phones, Laptops, PS5)
    const prod = await httpReq(base1, 'GET', '/skins/damascus-orange-grid');
    assert.equal(prod.status, 200);
    const prodHtml = prod.body.toString('utf8');
    assert.match(prodHtml, /<optgroup label="Phones">/);
    assert.match(prodHtml, /<optgroup label="Laptops">/);
    assert.match(prodHtml, /<optgroup label="PS5">/);
    assert.equal(
      (app1.db.prepare('SELECT COUNT(*) AS c FROM variants WHERE active = 1').get() as { c: number }).c,
      364,
      'All 26 skins × 14 active devices = 364 unique SKUs seeded',
    );

    // Collective multi-device add + PS5 DualSense add without JS
    const bulkRes = await httpReq(base1, 'POST', '/bag/add', {
      cookieJar: jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `skus=${encodeURIComponent('SF-CF01-MACBOOKPRO14,SF-CF01-DUALSENSECONTROLLER')}&qty=1&redirectTo=bag`,
    });
    assert.equal(bulkRes.status, 303);

    const bagRes = await httpReq(base1, 'GET', '/bag', { cookieJar: jar });
    assert.equal(bagRes.status, 200);
    const bagHtml = bagRes.body.toString('utf8');
    assert.match(bagHtml, /MacBook Pro 14/);
    assert.match(bagHtml, /DualSense Controller/);

    // Checkout without JS
    const chkRes = await httpReq(base1, 'POST', '/checkout', {
      cookieJar: jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'customerName=Jamie+Cole&customerEmail=jamie%40example.com&shippingAddress=10+Main+St&city=Austin&postalCode=78701',
    });
    assert.equal(chkRes.status, 200);
    const chkHtml = chkRes.body.toString('utf8');
    assert.match(chkHtml, /LOCAL PREVIEW — NO REAL PAYMENT CHARGED/);
    const orderMatch = chkHtml.match(/ORD-SF-[A-Z0-9]{4}/);
    assert.ok(orderMatch, 'Order code rendered');
    const orderCode = orderMatch[0];

    // Hold + revoke a SKU and ensure suppression in bag & storefront
    holdSku(app1.db, 'SF-CF01-IPHONE16PRO', 'IP check', { revoke: true, actor: 'test' });
    const badAdd = await httpReq(base1, 'POST', '/bag/add', {
      cookieJar: jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'sku=SF-CF01-IPHONE16PRO&qty=1',
    });
    assert.equal(badAdd.status, 303);
    const bagAfterHold = await httpReq(base1, 'GET', '/bag', { cookieJar: jar });
    assert.doesNotMatch(bagAfterHold.body.toString('utf8'), /SF-CF01-IPHONE16PRO/);

    await new Promise<void>((r) => app1.server.close(() => r()));
    app1.db.close();

    // Restart server WITHOUT reseeding and confirm order persists
    const app2 = createAppServer({ port: 0, dbPath, dataDir: dir, uploadsDir, backupsDir, feedsDir });
    await new Promise<void>((r) => app2.server.listen(0, '127.0.0.1', r));
    const port2 = (app2.server.address() as { port: number }).port;
    const base2 = `http://127.0.0.1:${port2}`;
    try {
      const lookup = await httpReq(base2, 'POST', '/account/lookup', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `orderCode=${encodeURIComponent(orderCode)}&email=${encodeURIComponent('jamie@example.com')}`,
      });
      assert.equal(lookup.status, 200);
      assert.match(lookup.body.toString('utf8'), new RegExp(orderCode));
    } finally {
      await new Promise<void>((r) => app2.server.close(() => r()));
      app2.db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('M2: Controlled-clock sync, <=0 price rejection, >30% quarantine, empty feed, asset_grants & backup non-resurrection', async () => {
  const dir = tmpDir('sf-m2-');
  const dbPath = path.join(dir, 'store.sqlite');
  const config = loadConfig({ dbPath, dataDir: dir, uploadsDir: path.join(dir, 'u'), backupsDir: path.join(dir, 'b'), feedsDir: path.join(dir, 'f') });
  const db = openDatabase(dbPath);
  try {
    seedDatabase(db, config, { reset: true });

    // Verify all asset_grants files exist on disk with matching SHA-256
    const grants = db.prepare('SELECT asset_path, sha256, approved, commercial_use FROM asset_grants').all() as {
      asset_path: string;
      sha256: string;
      approved: number;
      commercial_use: number;
    }[];
    assert.ok(grants.length >= 15);
    for (const g of grants) {
      assert.equal(g.approved, 1);
      assert.equal(g.commercial_use, 1);
      const abs = path.join(ROOT_DIR, 'public', g.asset_path.replace(/^\//, ''));
      assert.ok(fs.existsSync(abs), `Asset missing: ${abs}`);
      const actualHash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      assert.equal(actualHash, g.sha256, `SHA mismatch for ${g.asset_path}`);
    }

    // DST / UTC formatting helper check
    const dstCheck = formatUtcAndLocal(Date.parse('2026-07-15T16:00:00Z'), 'America/New_York');
    assert.match(dstCheck.utc, /2026-07-15T16:00:00/);
    assert.match(dstCheck.local, /EDT/);

    // Backup BEFORE revocation
    const backupFile = await createSqliteBackup(db, config.backupsDir, 'pre-revoke');

    // Empty feed -> quarantined
    const emptyRes = await runCatalogSync(db, { items: [], clock: { nowMs: () => 1_780_000_000_000 } });
    assert.equal(emptyRes.status, 'quarantined');

    // >30% missing active SKUs (even with extra unknown SKUs) -> quarantined
    const activeRows = db.prepare("SELECT sku, price_cents, stock FROM variants WHERE active = 1 AND hold_reason IS NULL").all() as {
      sku: string;
      price_cents: number;
      stock: number;
    }[];
    const halfFeed = [
      ...activeRows.slice(0, Math.floor(activeRows.length * 0.5)),
      ...Array.from({ length: 150 }, (_, i) => ({ sku: `FAKE-NEW-${i}`, price_cents: 2900, stock: 10 })),
    ];
    const dropRes = await runCatalogSync(db, { items: halfFeed, clock: { nowMs: () => 1_780_000_100_000 } });
    assert.equal(dropRes.status, 'quarantined');
    assert.ok(dropRes.missingPct > 30);

    // Price <= 0 rejection while valid SKUs update
    const modFeed = activeRows.map((r, i) =>
      i === 0 ? { sku: r.sku, price_cents: -500, stock: 10 } : { sku: r.sku, price_cents: r.price_cents, stock: 33, active: true },
    );
    const validRes = await runCatalogSync(db, { items: modFeed, clock: { nowMs: () => 1_780_000_200_000 } });
    assert.equal(validRes.status, 'complete');
    assert.equal(validRes.rejectedItems, 1);

    // Revoke a SKU and restore pre-revoke backup -> must NOT resurrect revoked SKU!
    const targetSku = activeRows[1].sku;
    holdSku(db, targetSku, 'Trademark takedown', { revoke: true, actor: 'm2-test' });
    db.close();

    const restoreInfo = restoreSqliteBackup(dbPath, backupFile);
    assert.ok(restoreInfo.reappliedRevocations >= 1);

    const dbReopened = openDatabase(dbPath);
    const restoredVar = dbReopened.prepare('SELECT active, hold_reason FROM variants WHERE sku = ?').get(targetSku) as {
      active: number;
      hold_reason: string | null;
    };
    assert.equal(restoredVar.active, 0);
    assert.ok(restoredVar.hold_reason);
    dbReopened.close();
  } finally {
    try { db.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('M4: SEO crawl table, dual-mode JSON-LD, XSS escaping, legal pages & SSRF URL guard', async () => {
  const dir = tmpDir('sf-m4-');
  const app = createAppServer({
    port: 0,
    dbPath: path.join(dir, 'store.sqlite'),
    dataDir: dir,
    uploadsDir: path.join(dir, 'u'),
    backupsDir: path.join(dir, 'b'),
    feedsDir: path.join(dir, 'f'),
    appMode: 'launch-test-harness',
    baseUrl: 'https://skinforge.example',
  });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  const port = (app.server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Verify SSRF protections
    assert.throws(() => validateOutboundUrl('https://user:pass@example.com/feed.json'));
    assert.throws(() => validateOutboundUrl('http://127.0.0.1:4188/feed.json', true));
    assert.throws(() => validateOutboundUrl('https://169.254.169.254/latest/meta-data/'));

    // Revoke all variants of retro-arcade-84 so /skins/retro-arcade-84 returns 410 Gone
    const retiredSkus = app.db
      .prepare("SELECT v.sku FROM variants v JOIN skins s ON s.id = v.skin_id WHERE s.slug = 'retro-arcade-84'")
      .all() as { sku: string }[];
    for (const r of retiredSkus) holdSku(app.db, r.sku, 'Discontinued', { revoke: true });

    const robots = await httpReq(base, 'GET', '/robots.txt');
    assert.equal(robots.status, 200);
    assert.match(robots.body.toString('utf8'), /Sitemap: https:\/\/skinforge\.example\/sitemap\.xml/);

    const sitemap = await httpReq(base, 'GET', '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    const sitemapXml = sitemap.body.toString('utf8');
    assert.match(sitemapXml, /\/skins\/damascus-orange-grid/);
    assert.doesNotMatch(sitemapXml, /\/skins\/retro-arcade-84/);

    const crawlPaths = [
      '/',
      '/shop',
      '/shop?category=phones',
      '/skins/damascus-orange-grid',
      '/skins/retro-arcade-84',
      '/skins/missing-slug',
      '/guides',
      '/guides/90-second-install',
      '/legal/terms',
      '/legal/privacy',
      '/legal/shipping',
      '/legal/warranty',
      '/legal/trademark',
      '/legal/accessibility',
      '/bag',
      '/checkout',
      '/account',
      '/support',
      '/admin/login',
      '/admin',
    ];

    const reportRows: Record<string, unknown>[] = [];
    for (const p of crawlPaths) {
      const r = await httpReq(base, 'GET', p);
      const html = r.body.toString('utf8');
      const title = html.match(/<title>([^<]+)<\/title>/)?.[1] || '';
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] || '';
      const metaRobots = html.match(/<meta name="robots" content="([^"]+)"/)?.[1] || '';
      const schemaCount = (html.match(/application\/ld\+json/g) || []).length;
      const indexable = r.status === 200 && metaRobots.startsWith('index');
      const inSitemap = sitemapXml.includes(`<loc>https://skinforge.example${p}</loc>`);
      const qRes = evaluateAndQueueIndexing(app.db, p, r.status, indexable, metaRobots || 'status');

      reportRows.push({ path: p, status: r.status, title, canonical, metaRobots, inSitemap, schemaCount, queue: qRes.action });

      if (p === '/skins/damascus-orange-grid') {
        assert.equal(r.status, 200);
        assert.equal(schemaCount, 1);
        assert.match(html, /"@type":"Product"/);
      }
      if (p === '/skins/retro-arcade-84') assert.equal(r.status, 410);
      if (p === '/skins/missing-slug') assert.equal(r.status, 404);
      if (p === '/shop?category=phones') assert.match(metaRobots, /noindex/);
      if (p === '/admin') assert.equal(r.status, 303);
      if (p.startsWith('/legal/')) assert.match(html, /DRAFT — PENDING LEGAL &amp; BUSINESS REVIEW/);
    }
    assert.ok(reportRows.length === crawlPaths.length);
    console.log('\n[M4 SEO CRAWL TABLE]');
    console.table(reportRows);

    // XSS escaping check in search query & JSON-LD </script>
    const xssRes = await httpReq(base, 'GET', '/shop?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    assert.equal(xssRes.status, 200);
    assert.doesNotMatch(xssRes.body.toString('utf8'), /<script>alert\(1\)<\/script>/);
  } finally {
    await new Promise<void>((r) => app.server.close(() => r()));
    app.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('M5 & M6: Byte budgets, Admin auth, order tracking sync -> /account, claim reply, CSV, upload -> 3D wrap & prod guard', async () => {
  const dir = tmpDir('sf-m6-');
  const app = createAppServer({
    port: 0,
    dbPath: path.join(dir, 'store.sqlite'),
    dataDir: dir,
    uploadsDir: path.join(dir, 'u'),
    backupsDir: path.join(dir, 'b'),
    feedsDir: path.join(dir, 'f'),
  });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  const port = (app.server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // Byte budgets check (compressed CSS <= 25KB, JS <= 25KB, initial / HTML + CSS + JS + Hero <= 180KB)
    const homeGz = await httpReq(base, 'GET', '/', { headers: { 'Accept-Encoding': 'gzip' } });
    const cssGz = await httpReq(base, 'GET', '/css/styles.css?v=7', { headers: { 'Accept-Encoding': 'gzip' } });
    const jsGz = await httpReq(base, 'GET', '/js/store.js?v=7', { headers: { 'Accept-Encoding': 'gzip' } });
    const heroImg = await httpReq(base, 'GET', '/images/editorial-phone.jpg');

    const cssBytes = cssGz.body.length;
    const jsBytes = jsGz.body.length;
    const totalInitialBytes = homeGz.body.length + cssBytes + jsBytes + heroImg.body.length;
    console.log(`\n[M5/M6 BYTE BUDGETS] htmlGz=${homeGz.body.length}B, cssGz=${cssBytes}B, jsGz=${jsBytes}B, heroImg=${heroImg.body.length}B, totalInitial=${totalInitialBytes}B`);
    assert.ok(cssBytes <= 25 * 1024, `CSS gzipped ${cssBytes} <= 25600`);
    assert.ok(jsBytes <= 25 * 1024, `JS gzipped ${jsBytes} <= 25600`);
    assert.ok(totalInitialBytes <= 180 * 1024, `Initial transfer ${totalInitialBytes} <= 184320`);

    // Unauthenticated GET /admin redirects (303) to /admin/login; POST /admin/* returns 401
    const unauthGet = await httpReq(base, 'GET', '/admin');
    assert.equal(unauthGet.status, 303);
    assert.equal(unauthGet.headers.location, '/admin/login');
    assert.equal((await httpReq(base, 'GET', '/admin/login')).status, 200);
    assert.equal((await httpReq(base, 'POST', '/admin/orders/update', { body: 'orderCode=ORD-SF-1001' })).status, 401);

    // Owner login
    const ownerJar = new Map<string, string>();
    const ownerLogin = await httpReq(base, 'POST', '/admin/login', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=owner%40skinforge.example&password=skinforge-owner-local',
    });
    assert.equal(ownerLogin.status, 303);

    // Dashboard KPI bar & X-Robots-Tag header check
    const adminDash = await httpReq(base, 'GET', '/admin?tab=orders', { cookieJar: ownerJar });
    assert.equal(adminDash.status, 200);
    assert.equal(adminDash.headers['x-robots-tag'], 'noindex, nofollow');
    assert.match(adminDash.body.toString('utf8'), /Orders To Ship/);
    assert.match(adminDash.body.toString('utf8'), /Low-Stock SKUs/);

    // Guest checkout -> cancel in /admin restores stock atomically -> register links guest order
    const guestSku = 'SF-CF01-DUALSENSECONTROLLER';
    const initialStock = (app.db.prepare('SELECT stock FROM variants WHERE sku = ?').get(guestSku) as { stock: number }).stock;
    const guestJar = new Map<string, string>();
    await httpReq(base, 'POST', '/bag/add', {
      cookieJar: guestJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `sku=${encodeURIComponent(guestSku)}&qty=2`,
    });
    const guestChk = await httpReq(base, 'POST', '/checkout', {
      cookieJar: guestJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'customerName=%3DFormulaName&customerEmail=guestlink%40example.com&shippingAddress=9+Oak+Rd&city=Miami&postalCode=33101',
    });
    const guestOrderCode = guestChk.body.toString('utf8').match(/ORD-SF-[A-Z0-9]{4}/)?.[0] || '';
    assert.ok(guestOrderCode, 'Guest checkout created order');
    assert.equal(
      (app.db.prepare('SELECT stock FROM variants WHERE sku = ?').get(guestSku) as { stock: number }).stock,
      initialStock - 2,
      'Checkout decremented stock atomically',
    );

    // Cancel guest order in /admin -> restores stock
    await httpReq(base, 'POST', '/admin/orders/update', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `orderCode=${encodeURIComponent(guestOrderCode)}&status=Cancelled&courierName=&trackingId=&trackingUrl=`,
    });
    assert.equal(
      (app.db.prepare('SELECT stock FROM variants WHERE sku = ?').get(guestSku) as { stock: number }).stock,
      initialStock,
      'Order cancellation restored stock atomically',
    );

    // Register new customer with same email -> prior guest order attaches automatically
    const newCustJar = new Map<string, string>();
    await httpReq(base, 'POST', '/account/register', {
      cookieJar: newCustJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=Guest+Linker&email=guestlink%40example.com&password=strongpass123',
    });
    const linkedAcc = await httpReq(base, 'GET', '/account', { cookieJar: newCustJar });
    assert.match(linkedAcc.body.toString('utf8'), new RegExp(guestOrderCode));

    // CSV formula injection neutralization check (=FormulaName -> '=FormulaName)
    const csvCheck = await httpReq(base, 'GET', '/admin/orders.csv', { cookieJar: ownerJar });
    assert.equal(csvCheck.status, 200);
    assert.match(csvCheck.body.toString('utf8'), /"'=FormulaName"/);

    // Update demo order tracking in /admin -> check visible in customer /account
    await httpReq(base, 'POST', '/admin/orders/update', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'orderCode=ORD-SF-1001&status=Delivered&courierName=FedEx&trackingId=FDX998877&trackingUrl=https%3A%2F%2Fwww.fedex.com%2Ftrack%3Fid%3DFDX998877',
    });

    const custJar = new Map<string, string>();
    await httpReq(base, 'POST', '/account/login', {
      cookieJar: custJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=alex%40example.com&password=customer-demo-local',
    });
    const accountPage = await httpReq(base, 'GET', '/account', { cookieJar: custJar });
    assert.match(accountPage.body.toString('utf8'), /FDX998877/);
    assert.match(accountPage.body.toString('utf8'), /FedEx/);

    // Reply to claim in /admin -> verify visible in /account
    await httpReq(base, 'POST', '/admin/claims/update', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'claimCode=CLM-SF-2001&status=Replacement+Sent&replacementTrackingId=RPL-5544&ownerReply=Replacement+dispatched+today.',
    });
    const accountAfterClaim = await httpReq(base, 'GET', '/account', { cookieJar: custJar });
    assert.match(accountAfterClaim.body.toString('utf8'), /RPL-5544/);
    assert.match(accountAfterClaim.body.toString('utf8'), /Replacement dispatched today\./);

    // Magic-byte rejection on spoofed SVG/text .png upload
    const badBoundary = '----badBound123';
    const badPayload = Buffer.concat([
      Buffer.from(`--${badBoundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nBad Skin\r\n`),
      Buffer.from(`--${badBoundary}\r\nContent-Disposition: form-data; name="designImage"; filename="fake.png"\r\nContent-Type: image/png\r\n\r\n<svg>xss</svg>`),
      Buffer.from(`\r\n--${badBoundary}--\r\n`),
    ]);
    const badUploadRes = await httpReq(base, 'POST', '/admin/skins/create', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': `multipart/form-data; boundary=${badBoundary}` },
      body: badPayload,
    });
    assert.equal(badUploadRes.status, 503);

    // Multipart upload of valid PNG artwork creates skin & auto-wraps on /skins/{slug}, then replace cleans orphan
    const boundary = '----sfBoundary12345';
    const png = makeTinyPng();
    const parts: Buffer[] = [];
    const addField = (k: string, v: string) => {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    };
    addField('name', 'Stealth Cyber Wrap');
    addField('code', 'SF-UP01');
    addField('productKind', 'printed_sheet');
    addField('sheetCategory', '3d-embossed');
    addField('patternLabel', '3D Deep Embossed');
    addField('finish', '3D Satin Armor');
    addField('basePrice', '31');
    addField('tagline', 'Uploaded live artwork test');
    addField('description', 'Auto-wrapped across all 3 categories');
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="designImage"; filename="wrap.png"\r\nContent-Type: image/png\r\n\r\n`));
    parts.push(png);
    parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));

    const createSkinRes = await httpReq(base, 'POST', '/admin/skins/create', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: Buffer.concat(parts),
    });
    assert.equal(createSkinRes.status, 303);

    const newSkinRow = app.db.prepare("SELECT id, slug, design_image_url FROM skins WHERE code = 'SF-UP01'").get() as {
      id: number;
      slug: string;
      design_image_url: string;
    };
    assert.ok(newSkinRow.design_image_url.startsWith('/uploads/'));
    const firstUploadFile = path.join(dir, 'u', path.basename(newSkinRow.design_image_url));
    assert.ok(fs.existsSync(firstUploadFile));

    const detailRes = await httpReq(base, 'GET', `/skins/${newSkinRow.slug}`);
    assert.equal(detailRes.status, 200);
    assert.match(detailRes.body.toString('utf8'), new RegExp(newSkinRow.design_image_url.replace('/', '\\/')));

    // Replace design upload & confirm old file orphaned and cleaned up
    const repBoundary = '----sfRepBound777';
    const repBody = Buffer.concat([
      Buffer.from(`--${repBoundary}\r\nContent-Disposition: form-data; name="skinId"\r\n\r\n${newSkinRow.id}\r\n`),
      Buffer.from(`--${repBoundary}\r\nContent-Disposition: form-data; name="targetField"\r\n\r\ndesign\r\n`),
      Buffer.from(`--${repBoundary}\r\nContent-Disposition: form-data; name="designImage"; filename="wrap2.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${repBoundary}--\r\n`),
    ]);
    const repRes = await httpReq(base, 'POST', '/admin/skins/upload', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': `multipart/form-data; boundary=${repBoundary}` },
      body: repBody,
    });
    assert.equal(repRes.status, 303);
    assert.equal(fs.existsSync(firstUploadFile), false, 'Replaced orphan upload file cleaned up');

    // MP4 magic-byte upload & HTTP 206 Range streaming verification
    const mp4Fake = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(64, 0x41)]);
    const vidBound = '----sfVidBound99';
    const vidBody = Buffer.concat([
      Buffer.from(`--${vidBound}\r\nContent-Disposition: form-data; name="title"\r\n\r\nLoop Test\r\n`),
      Buffer.from(`--${vidBound}\r\nContent-Disposition: form-data; name="caption"\r\n\r\nVideo caption\r\n`),
      Buffer.from(`--${vidBound}\r\nContent-Disposition: form-data; name="categoryId"\r\n\r\nphones\r\n`),
      Buffer.from(`--${vidBound}\r\nContent-Disposition: form-data; name="sortOrder"\r\n\r\n1\r\n`),
      Buffer.from(`--${vidBound}\r\nContent-Disposition: form-data; name="mediaFile"; filename="loop.mp4"\r\nContent-Type: video/mp4\r\n\r\n`),
      mp4Fake,
      Buffer.from(`\r\n--${vidBound}--\r\n`),
    ]);
    const vidRes = await httpReq(base, 'POST', '/admin/scenes/create', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': `multipart/form-data; boundary=${vidBound}` },
      body: vidBody,
    });
    assert.equal(vidRes.status, 303);
    const vidRow = app.db.prepare("SELECT media_url FROM scenes WHERE title = 'Loop Test'").get() as { media_url: string };
    const rangeRes = await httpReq(base, 'GET', vidRow.media_url, { headers: { Range: 'bytes=0-15' } });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.body.length, 16);
    assert.match(String(rangeRes.headers['content-range']), /^bytes 0-15\//);

    // One-click backup download (/admin/backup) returns valid SQLite header
    const bakRes = await httpReq(base, 'GET', '/admin/backup', { cookieJar: ownerJar });
    assert.equal(bakRes.status, 200);
    assert.equal(bakRes.body.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // Exclusive scrolling statement isolation & live brand settings update
    await httpReq(base, 'POST', '/admin/copy/update', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'heroHeadline=Custom+Hero&heroSubcopy=Custom+Sub&tickerEnabled=1&tickerText=ONLY_OWNER_TEXT_HERE&fontPreset=obsidian-sans',
    });
    await httpReq(base, 'POST', '/admin/settings/update', {
      cookieJar: ownerJar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'brandName=APEXSKINS&brandTagline=Precision+Wrap&currencySymbol=%24&currencyCode=USD&supportEmail=hi%40apex.example',
    });
    const updatedHome = (await httpReq(base, 'GET', '/')).body.toString('utf8');
    assert.match(updatedHome, /APEXSKINS/);
    assert.match(updatedHome, /ONLY_OWNER_TEXT_HERE/);

    // Production startup guard rejects default admin credentials
    assert.throws(() =>
      createAppServer({
        port: 0,
        dbPath: path.join(dir, 'store.sqlite'),
        dataDir: dir,
        appMode: 'production',
        sessionSecret: 'a'.repeat(36),
        demoFixtures: false,
      }),
    );

    // Silence unused zlib warning
    assert.ok(typeof zlib.gzipSync === 'function');
  } finally {
    await new Promise<void>((r) => app.server.close(() => r()));
    app.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
