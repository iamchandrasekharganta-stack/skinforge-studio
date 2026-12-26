import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { assertProductionSafe, loadConfig, ROOT_DIR, type AppConfig } from './config.ts';
import {
  getPurchasableVariantBySku,
  getSkinDetailBySlug,
  getWorkbenchCatalogData,
  listActiveScenes,
  listCatalogSkins,
} from './db/catalog.ts';
import { logAudit, openDatabase } from './db/schema.ts';
import { seedDatabase } from './db/seed.ts';
import { createSqliteBackup } from './db/sync.ts';
import {
  DEFAULT_SETTINGS,
  getStoreSettings,
  isAssetApproved,
  PUBLIC_VARIANT_WHERE,
} from './db/visibility.ts';
import {
  buildProductJsonLd,
  renderRobotsTxt,
  renderSitemapXml,
} from './seo/structured-data.ts';
import { sanitizeSlug } from './utils/html.ts';
import {
  detectMagicMediaType,
  hashPassword,
  isSameOriginPost,
  parseCookies,
  sanitizeUploadFilename,
  signSessionToken,
  validateHttpsUrl,
  verifyPassword,
  verifySessionToken,
  type VerifiedMediaKind,
} from './utils/security.ts';
import {
  renderAccountPage,
  renderBagPage,
  renderCheckoutPage,
  renderSavedPage,
  renderSupportPage,
  type BagDisplayItem,
  type ClaimRecord,
  type OrderRecord,
} from './views/account.ts';
import {
  renderAdminDashboard,
  renderAdminLoginPage,
  type AdminSceneRow,
  type AdminSkinRow,
  type AdminVariantRow,
} from './views/admin.ts';
import { renderGuideDetail, renderGuidesIndex } from './views/guides.ts';
import { renderLayout } from './views/layout.ts';
import { renderErrorPage, renderLegalPage } from './views/legal.ts';
import { renderProductDetailPage } from './views/product.ts';
import { renderHomepage, renderShopPage } from './views/storefront.ts';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_MAP: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.json': 'application/json; charset=utf-8',
};

interface BagEntry {
  sku: string;
  qty: number;
}

interface MultipartResult {
  fields: Record<string, string>;
  files: Record<string, { filename: string; contentType: string; data: Buffer }>;
}

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function setSecurityHeaders(res: http.ServerResponse, noStore = true): void {
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (noStore) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

function sendTextOrHtml(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
  options: { cacheControl?: string; extraHeaders?: Record<string, string> } = {},
): void {
  const noStore = !options.cacheControl;
  setSecurityHeaders(res, noStore);
  if (options.cacheControl) {
    res.setHeader('Cache-Control', options.cacheControl);
  }
  if (options.extraHeaders) {
    for (const [k, v] of Object.entries(options.extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.setHeader('Content-Type', contentType);

  const rawBuf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  const acceptsGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
  const compressible =
    contentType.startsWith('text/') ||
    contentType.includes('javascript') ||
    contentType.includes('json') ||
    contentType.includes('xml') ||
    contentType.includes('svg');

  if (acceptsGzip && compressible && rawBuf.length > 256) {
    const gz = zlib.gzipSync(rawBuf);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', String(gz.length));
    res.writeHead(status);
    res.end(gz);
    return;
  }

  res.setHeader('Content-Length', String(rawBuf.length));
  res.writeHead(status);
  res.end(rawBuf);
}

function redirect(res: http.ServerResponse, location: string, cookies: string[] = []): void {
  setSecurityHeaders(res, true);
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
  res.writeHead(303, { Location: location });
  res.end();
}

async function readBodyBuffer(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error(`Request body exceeded limit of ${maxBytes} bytes`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

async function parseFormBody(req: http.IncomingMessage): Promise<Record<string, string>> {
  const buf = await readBodyBuffer(req, 256 * 1024);
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('application/json')) {
    const obj = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = String(v ?? '');
    }
    return out;
  }
  const params = new URLSearchParams(buf.toString('utf8'));
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return out;
}

async function parseMultipartBody(req: http.IncomingMessage, maxBytes = 16 * 1024 * 1024): Promise<MultipartResult> {
  const ct = String(req.headers['content-type'] || '');
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!m) {
    throw new Error('Missing multipart boundary');
  }
  const boundary = m[1] || m[2];
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const body = await readBodyBuffer(req, maxBytes);

  const fields: Record<string, string> = {};
  const files: MultipartResult['files'] = {};

  let pos = body.indexOf(boundaryBuf);
  if (pos === -1) return { fields, files };

  while (pos !== -1) {
    pos += boundaryBuf.length;
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break; // -- closing boundary
    if (body[pos] === 0x0d && body[pos + 1] === 0x0a) pos += 2;

    const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), pos);
    if (headerEnd === -1) break;

    const headersRaw = body.subarray(pos, headerEnd).toString('utf8');
    const contentStart = headerEnd + 4;
    const nextBoundary = body.indexOf(boundaryBuf, contentStart);
    if (nextBoundary === -1) break;

    // Strip trailing \r\n before next boundary
    let contentEnd = nextBoundary;
    if (body[contentEnd - 2] === 0x0d && body[contentEnd - 1] === 0x0a) {
      contentEnd -= 2;
    }

    const partData = body.subarray(contentStart, contentEnd);
    const nameMatch = headersRaw.match(/name="([^"]+)"/i);
    const fileMatch = headersRaw.match(/filename="([^"]*)"/i);
    const typeMatch = headersRaw.match(/content-type:\s*([^\r\n;]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (fileMatch && fileMatch[1]) {
        files[fieldName] = {
          filename: fileMatch[1],
          contentType: (typeMatch?.[1] || 'application/octet-stream').trim().toLowerCase(),
          data: Buffer.from(partData),
        };
      } else if (!fileMatch) {
        fields[fieldName] = partData.toString('utf8');
      }
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

function readBagCookie(req: http.IncomingMessage, secret: string): BagEntry[] {
  const cookies = parseCookies(req);
  const raw = cookies.sf_bag;
  if (!raw) return [];
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return [];
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return [];
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as BagEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((i) => ({ sku: String(i.sku || '').trim(), qty: Math.max(0, Math.min(20, Math.round(Number(i.qty || 0)))) }))
      .filter((i) => i.sku && i.qty > 0);
  } catch {
    return [];
  }
}

function buildBagCookieHeader(bag: BagEntry[], secret: string): string {
  const payload = Buffer.from(JSON.stringify(bag), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `sf_bag=${encodeURIComponent(`${payload}.${sig}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`;
}

function buildAuthCookieHeader(name: string, token: string, maxAge = 604800): string {
  return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function clearCookieHeader(name: string): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function revalidateBag(db: DatabaseSync, entries: BagEntry[]): {
  validEntries: BagEntry[];
  displayItems: BagDisplayItem[];
  notices: string[];
} {
  const validEntries: BagEntry[] = [];
  const displayItems: BagDisplayItem[] = [];
  const notices: string[] = [];

  for (const entry of entries) {
    const variant = getPurchasableVariantBySku(db, entry.sku);
    if (!variant) {
      notices.push(`Removed unavailable or held item (${entry.sku}) from your cart.`);
      continue;
    }
    const clampedQty = Math.min(entry.qty, variant.stock);
    if (clampedQty < entry.qty) {
      notices.push(`Adjusted quantity for ${variant.skin_name} (${variant.device_name}) to remaining stock (${variant.stock}).`);
    }
    if (clampedQty <= 0) continue;

    validEntries.push({ sku: variant.sku, qty: clampedQty });
    displayItems.push({
      sku: variant.sku,
      skinSlug: variant.skin_slug,
      skinName: variant.skin_name,
      skinFinish: variant.skin_finish,
      deviceName: variant.device_name,
      coverage: variant.coverage,
      priceCents: variant.price_cents,
      qty: clampedQty,
      maxStock: variant.stock,
      thumbUrl: variant.design_image_url || variant.sample_image_url,
    });
  }

  return { validEntries, displayItems, notices };
}

function streamMediaFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string,
  mime: string,
): void {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  setSecurityHeaders(res, false);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Accept-Ranges', 'bytes');

  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
    if (start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1),
      'Content-Type': mime,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(total),
  });
  fs.createReadStream(filePath).pipe(res);
}

function saveVerifiedUpload(
  db: DatabaseSync,
  config: AppConfig,
  file: { filename: string; data: Buffer },
  allowedKinds: VerifiedMediaKind[],
  actor: string,
): { url: string; kind: VerifiedMediaKind } {
  const detected = detectMagicMediaType(file.data, allowedKinds);
  if (!detected) {
    throw new Error('Unsupported or invalid file signature. Allowed: JPG, PNG, WebP (or MP4/WebM for slides).');
  }
  const maxBytes = detected.kind === 'video' ? 16 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.data.length > maxBytes) {
    throw new Error(`Upload too large (${detected.kind} limit is ${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const safeName = sanitizeUploadFilename(file.filename, detected.ext);
  const destAbs = path.join(config.uploadsDir, safeName);
  fs.writeFileSync(destAbs, file.data);

  const relUrl = `/uploads/${safeName}`;
  const sha = crypto.createHash('sha256').update(file.data).digest('hex');
  db.prepare(
    `INSERT OR REPLACE INTO asset_grants (asset_path, source, license, commercial_use, attribution, sha256, approved, created_at)
     VALUES (?, ?, 'Owner Uploaded Asset', 1, ?, ?, 1, ?)`,
  ).run(relUrl, `Admin Upload by ${actor}`, actor, sha, new Date().toISOString());

  return { url: relUrl, kind: detected.kind };
}

function cleanupOrphanUpload(db: DatabaseSync, config: AppConfig, oldUrl: string | null | undefined): void {
  if (!oldUrl || !oldUrl.startsWith('/uploads/')) return;
  const skinRefs = (
    db
      .prepare('SELECT COUNT(*) AS c FROM skins WHERE sample_image_url = ? OR design_image_url = ?')
      .get(oldUrl, oldUrl) as { c: number }
  ).c;
  const sceneRefs = (db.prepare('SELECT COUNT(*) AS c FROM scenes WHERE media_url = ?').get(oldUrl) as { c: number }).c;
  if (skinRefs > 0 || sceneRefs > 0) return;

  const fileName = path.basename(oldUrl);
  const abs = path.resolve(config.uploadsDir, fileName);
  if (abs.startsWith(path.resolve(config.uploadsDir)) && fs.existsSync(abs)) {
    fs.unlinkSync(abs);
  }
  db.prepare('DELETE FROM asset_grants WHERE asset_path = ?').run(oldUrl);
}

export function createAppServer(overrides: Partial<AppConfig> = {}): {
  server: http.Server;
  db: DatabaseSync;
  config: AppConfig;
} {
  const config = loadConfig(overrides);
  const db = openDatabase(config.dbPath);

  const deviceCount = (db.prepare('SELECT COUNT(*) AS c FROM devices').get() as { c: number }).c;
  if (deviceCount === 0) {
    seedDatabase(db, config, { reset: false });
  }

  const ownerRow = db
    .prepare("SELECT must_change_password FROM users WHERE role = 'owner' LIMIT 1")
    .get() as { must_change_password: number } | undefined;
  assertProductionSafe(config, ownerRow?.must_change_password === 1);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = decodeURIComponent(reqUrl.pathname);
      const method = req.method || 'GET';

      if (method === 'POST' && !isSameOriginPost(req)) {
        return sendTextOrHtml(req, res, 403, 'text/plain; charset=utf-8', 'Cross-origin POST rejected');
      }

      const settings = getStoreSettings(db);
      const cookies = parseCookies(req);
      const customerSession = verifySessionToken(cookies.sf_customer, config.sessionSecret);
      const ownerSession = verifySessionToken(cookies.sf_owner, config.sessionSecret);

      const signedCustomer =
        customerSession?.role === 'customer'
          ? (db
              .prepare("SELECT id, email, name, role FROM users WHERE id = ? AND role = 'customer'")
              .get(customerSession.userId) as { id: number; email: string; name: string; role: 'customer' } | undefined) ?? null
          : null;

      const signedOwner =
        ownerSession?.role === 'owner'
          ? (db
              .prepare("SELECT id, email, name, role, must_change_password FROM users WHERE id = ? AND role = 'owner'")
              .get(ownerSession.userId) as
              | { id: number; email: string; name: string; role: 'owner'; must_change_password: number }
              | undefined) ?? null
          : null;

      const bagRaw = readBagCookie(req, config.sessionSecret);
      const { displayItems: bagItems } = revalidateBag(db, bagRaw);
      const cartCount = bagItems.reduce((s, i) => s + i.qty, 0);

      // Static assets under /css/, /js/, /images/, /assets/
      if (
        method === 'GET' &&
        (pathname.startsWith('/css/') ||
          pathname.startsWith('/js/') ||
          pathname.startsWith('/images/') ||
          pathname.startsWith('/assets/'))
      ) {
        const safeRel = pathname.replace(/^\/+/, '');
        const resolved = path.resolve(PUBLIC_DIR, safeRel);
        if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
          return sendTextOrHtml(req, res, 404, 'text/plain; charset=utf-8', 'Not Found');
        }
        const ext = path.extname(resolved).toLowerCase();
        const mime = MIME_MAP[ext] || 'application/octet-stream';
        const data = fs.readFileSync(resolved);
        return sendTextOrHtml(req, res, 200, mime, data, {
          cacheControl: config.appMode === 'production' ? 'public, max-age=3600' : 'no-cache',
        });
      }

      // Uploaded media under /uploads/ with Range support
      if (method === 'GET' && pathname.startsWith('/uploads/')) {
        const fileName = path.basename(pathname);
        const resolved = path.resolve(config.uploadsDir, fileName);
        if (!resolved.startsWith(path.resolve(config.uploadsDir)) || !fs.existsSync(resolved)) {
          return sendTextOrHtml(req, res, 404, 'text/plain; charset=utf-8', 'Not Found');
        }
        const ext = path.extname(resolved).toLowerCase();
        const mime = MIME_MAP[ext] || 'application/octet-stream';
        streamMediaFile(req, res, resolved, mime);
        return;
      }

      // Technical SEO endpoints
      if (method === 'GET' && pathname === '/robots.txt') {
        return sendTextOrHtml(req, res, 200, 'text/plain; charset=utf-8', renderRobotsTxt(config));
      }

      if (method === 'GET' && pathname === '/sitemap.xml') {
        return sendTextOrHtml(req, res, 200, 'application/xml; charset=utf-8', renderSitemapXml(db, config));
      }

      if (method === 'GET' && pathname === '/health') {
        return sendTextOrHtml(
          req,
          res,
          200,
          'application/json; charset=utf-8',
          JSON.stringify({ ok: true, mode: config.appMode }),
        );
      }

      // API: Saved skins & bag revalidation
      if (method === 'POST' && pathname === '/api/saved/resolve') {
        const body = await parseFormBody(req);
        let ids: number[] = [];
        try {
          const parsed = JSON.parse(body.ids || '[]');
          if (Array.isArray(parsed)) ids = parsed.map(Number).filter(Number.isFinite);
        } catch {
          ids = [];
        }
        if (ids.length === 0) {
          return sendTextOrHtml(req, res, 200, 'application/json; charset=utf-8', '[]');
        }
        const placeholders = ids.map(() => '?').join(',');
        const rows = db
          .prepare(
            `SELECT s.id, s.slug, s.name, s.finish, s.pattern_label, s.sample_image_url, s.design_image_url,
                    MIN(v.price_cents) AS min_price_cents
             FROM skins s
             JOIN variants v ON v.skin_id = s.id
             JOIN devices d ON d.id = v.device_id
             WHERE s.id IN (${placeholders}) AND ${PUBLIC_VARIANT_WHERE}
             GROUP BY s.id`,
          )
          .all(...ids);
        return sendTextOrHtml(req, res, 200, 'application/json; charset=utf-8', JSON.stringify(rows));
      }

      // Storefront Home
      if (method === 'GET' && pathname === '/') {
        const scenes = listActiveScenes(db).filter((sc) => isAssetApproved(db, sc.media_url));
        const workbench = getWorkbenchCatalogData(db);
        const body = renderHomepage({ settings, scenes, workbench });
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            meta: {
              title: `${settings.brand_name} — ${settings.brand_tagline}`,
              description: settings.hero_subcopy,
              canonicalPath: '/',
              indexable: true,
            },
          },
          body,
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Shop Catalog (/shop)
      if (method === 'GET' && pathname === '/shop') {
        const categories = reqUrl.searchParams.getAll('category').map((v) => v.trim()).filter(Boolean);
        const patterns = reqUrl.searchParams.getAll('pattern').map((v) => v.trim()).filter(Boolean);
        const finishes = reqUrl.searchParams.getAll('finish').map((v) => v.trim()).filter(Boolean);
        const sheetCategories = reqUrl.searchParams.getAll('sheet').map((v) => v.trim()).filter(Boolean);
        const rawKind = reqUrl.searchParams.get('kind');
        const productKind = rawKind === 'vinyl_roll' || rawKind === 'printed_sheet' ? rawKind : '';
        const inStockOnly = reqUrl.searchParams.get('inStock') === '1';
        const query = reqUrl.searchParams.get('q') || '';
        const sort = reqUrl.searchParams.get('sort') || 'featured';
        const page = Math.max(1, Number(reqUrl.searchParams.get('page') || 1));

        const hasFacetOrSearch =
          categories.length > 0 ||
          patterns.length > 0 ||
          finishes.length > 0 ||
          sheetCategories.length > 0 ||
          Boolean(productKind) ||
          inStockOnly ||
          query.trim().length > 0 ||
          sort !== 'featured';

        const catalog = listCatalogSkins(db, {
          categories,
          patterns,
          finishes,
          productKind,
          sheetCategories,
          inStockOnly,
          query,
          sort,
          page,
          pageSize: 8,
        });

        const body = renderShopPage({
          settings,
          catalog,
          filters: { categories, patterns, finishes, productKind, sheetCategories, inStockOnly, query, sort },
        });
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'shop',
            meta: {
              title: `All Skin Styles — ${settings.brand_name}`,
              description: 'Browse precision-cut vinyl rolls and printed sheets across Phones, Laptops, and PS5.',
              canonicalPath: page > 1 ? `/shop?page=${page}` : '/shop',
              indexable: !hasFacetOrSearch,
            },
          },
          body,
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Dedicated Product Detail (/skins/{slug})
      if (method === 'GET' && pathname.startsWith('/skins/')) {
        const slug = pathname.slice('/skins/'.length).replace(/\/+$/, '');
        const detail = getSkinDetailBySlug(db, slug);

        if (detail.status === 'gone') {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedCustomer,
              cartCount,
              meta: {
                title: `Skin Removed — ${settings.brand_name}`,
                description: 'This skin SKU is no longer available.',
                canonicalPath: pathname,
                indexable: false,
              },
            },
            renderErrorPage(410, 'Skin Permanently Removed', 'This SKU has been retired or removed from sale.'),
          );
          return sendTextOrHtml(req, res, 410, 'text/html; charset=utf-8', html);
        }

        if (detail.status === 'not_found' || !detail.skin) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedCustomer,
              cartCount,
              meta: {
                title: `Not Found — ${settings.brand_name}`,
                description: 'Requested skin style could not be found.',
                canonicalPath: pathname,
                indexable: false,
              },
            },
            renderErrorPage(404, 'Skin Not Found', 'This skin style could not be found or is currently on temporary hold.'),
          );
          return sendTextOrHtml(req, res, 404, 'text/html; charset=utf-8', html);
        }

        const requestedVariant = reqUrl.searchParams.get('variant');
        const requestedDevice = reqUrl.searchParams.get('device');
        const selectedVariant =
          detail.variants.find((v) => v.sku === requestedVariant) ||
          detail.variants.find((v) => v.device_slug === requestedDevice) ||
          detail.variants.find((v) => v.stock > 0) ||
          detail.variants[0];

        const jsonLd = buildProductJsonLd(config, settings, detail.skin, detail.variants);
        const isIndexable = detail.variants.some((v) => v.stock > 0);
        const flash = reqUrl.searchParams.get('added') === '1' ? `Added ${detail.skin.name} to your cart.` : undefined;

        const body = renderProductDetailPage({
          settings,
          skin: detail.skin,
          variants: detail.variants,
          selectedVariant,
          flashMessage: flash,
        });

        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'shop',
            meta: {
              title: `${detail.skin.name} (${detail.skin.finish}) — ${settings.brand_name}`,
              description: detail.skin.tagline,
              canonicalPath: `/skins/${detail.skin.slug}`,
              indexable: isIndexable,
              jsonLd,
            },
          },
          body,
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Saved Looks Page
      if (method === 'GET' && pathname === '/saved') {
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'saved',
            meta: {
              title: `Saved Skins — ${settings.brand_name}`,
              description: 'Your saved device skin looks.',
              canonicalPath: '/saved',
              indexable: false,
            },
          },
          renderSavedPage(),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Cart (/bag)
      if (method === 'GET' && pathname === '/bag') {
        const { validEntries, displayItems, notices } = revalidateBag(db, bagRaw);
        const extraCookie = validEntries.length !== bagRaw.length ? buildBagCookieHeader(validEntries, config.sessionSecret) : null;
        if (extraCookie) res.setHeader('Set-Cookie', extraCookie);

        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount: validEntries.reduce((s, i) => s + i.qty, 0),
            activeNav: 'bag',
            meta: {
              title: `Cart — ${settings.brand_name}`,
              description: 'Review your device skin cart before preview checkout.',
              canonicalPath: '/bag',
              indexable: false,
            },
          },
          renderBagPage({ settings, items: displayItems, notices }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'POST' && pathname === '/bag/add') {
        const form = await parseFormBody(req);
        const skuList = [
          ...(form.skus ? String(form.skus).split(',') : []),
          ...(form.sku ? [String(form.sku)] : []),
        ]
          .map((s) => s.trim())
          .filter(Boolean);
        const qty = Math.max(1, Math.min(10, Math.round(Number(form.qty || 1))));
        const nextBag = [...bagRaw];
        let lastVariant: ReturnType<typeof getPurchasableVariantBySku> = null;
        let addedCount = 0;

        for (const sku of skuList) {
          const variant = getPurchasableVariantBySku(db, sku);
          if (!variant) continue;
          const existing = nextBag.find((i) => i.sku === variant.sku);
          if (existing) {
            existing.qty = Math.min(variant.stock, existing.qty + qty);
          } else {
            nextBag.push({ sku: variant.sku, qty: Math.min(variant.stock, qty) });
          }
          lastVariant = variant;
          addedCount += 1;
        }

        if (!lastVariant || addedCount === 0) {
          return redirect(res, '/bag');
        }
        const target =
          form.redirectTo === 'bag' || addedCount > 1
            ? '/bag'
            : `/skins/${lastVariant.skin_slug}?variant=${encodeURIComponent(lastVariant.sku)}&added=1`;
        return redirect(res, target, [
          buildBagCookieHeader(nextBag, config.sessionSecret),
        ]);
      }

      if (method === 'POST' && pathname === '/bag/update') {
        const form = await parseFormBody(req);
        const sku = String(form.sku || '').trim();
        const qty = Math.max(0, Math.min(10, Math.round(Number(form.qty || 0))));
        const nextBag = bagRaw.filter((i) => i.sku !== sku);
        if (qty > 0) {
          const variant = getPurchasableVariantBySku(db, sku);
          if (variant) nextBag.push({ sku, qty: Math.min(qty, variant.stock) });
        }
        return redirect(res, '/bag', [buildBagCookieHeader(nextBag, config.sessionSecret)]);
      }

      // Checkout (/checkout)
      if (method === 'GET' && pathname === '/checkout') {
        const { displayItems } = revalidateBag(db, bagRaw);
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            meta: {
              title: `Preview Checkout — ${settings.brand_name}`,
              description: 'Local preview checkout — no real payment charged.',
              canonicalPath: '/checkout',
              indexable: false,
            },
          },
          renderCheckoutPage({ settings, items: displayItems, user: signedCustomer }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'POST' && pathname === '/checkout') {
        const form = await parseFormBody(req);
        const { validEntries, displayItems, notices } = revalidateBag(db, bagRaw);
        if (validEntries.length === 0 || notices.length > 0) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedCustomer,
              cartCount: validEntries.reduce((s, i) => s + i.qty, 0),
              meta: {
                title: `Preview Checkout — ${settings.brand_name}`,
                description: 'Preview checkout validation',
                canonicalPath: '/checkout',
                indexable: false,
              },
            },
            renderCheckoutPage({
              settings,
              items: displayItems,
              user: signedCustomer,
              errorMessage: notices[0] || 'Your cart is empty or items are no longer available.',
            }),
          );
          return sendTextOrHtml(req, res, 400, 'text/html; charset=utf-8', html);
        }

        const customerName = (form.customerName || '').trim();
        const customerEmail = (form.customerEmail || '').trim().toLowerCase();
        const shippingAddress = (form.shippingAddress || '').trim();
        const city = (form.city || '').trim();
        const postalCode = (form.postalCode || '').trim();

        if (!customerName || !customerEmail || !shippingAddress || !city || !postalCode) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedCustomer,
              cartCount,
              meta: {
                title: `Preview Checkout — ${settings.brand_name}`,
                description: 'Preview checkout validation',
                canonicalPath: '/checkout',
                indexable: false,
              },
            },
            renderCheckoutPage({
              settings,
              items: displayItems,
              user: signedCustomer,
              errorMessage: 'Please complete all shipping fields.',
            }),
          );
          return sendTextOrHtml(req, res, 400, 'text/html; charset=utf-8', html);
        }

        const subtotal = displayItems.reduce((s, i) => s + i.priceCents * i.qty, 0);
        const orderCode = `ORD-SF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const now = new Date().toISOString();
        const orderItemsPayload = displayItems.map((i) => ({
          sku: i.sku,
          skinName: i.skinName,
          skinSlug: i.skinSlug,
          deviceName: i.deviceName,
          coverage: i.coverage,
          qty: i.qty,
          price_cents: i.priceCents,
        }));

        db.exec('BEGIN;');
        try {
          const decStmt = db.prepare('UPDATE variants SET stock = stock - ?, updated_at = ? WHERE sku = ? AND stock >= ?');
          for (const item of displayItems) {
            const upd = decStmt.run(item.qty, now, item.sku, item.qty);
            if (upd.changes === 0) throw new Error(`Insufficient stock for ${item.sku}`);
          }
          db.prepare(
            `INSERT INTO preview_orders (order_code, user_id, customer_name, customer_email, shipping_address, city, postal_code, items_json, subtotal_cents, shipping_cents, total_cents, status, courier_name, tracking_id, tracking_url, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'Pending', '', '', '', ?, ?)`,
          ).run(
            orderCode,
            signedCustomer?.id ?? null,
            customerName,
            customerEmail,
            shippingAddress,
            city,
            postalCode,
            JSON.stringify(orderItemsPayload),
            subtotal,
            subtotal,
            now,
            now,
          );
          db.exec('COMMIT;');
        } catch (err) {
          db.exec('ROLLBACK;');
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedCustomer,
              cartCount,
              meta: {
                title: `Preview Checkout — ${settings.brand_name}`,
                description: 'Preview checkout stock error',
                canonicalPath: '/checkout',
                indexable: false,
              },
            },
            renderCheckoutPage({
              settings,
              items: displayItems,
              user: signedCustomer,
              errorMessage: err instanceof Error ? err.message : 'Checkout error',
            }),
          );
          return sendTextOrHtml(req, res, 409, 'text/html; charset=utf-8', html);
        }

        const confirmed = db
          .prepare('SELECT * FROM preview_orders WHERE order_code = ?')
          .get(orderCode) as unknown as OrderRecord;

        res.setHeader('Set-Cookie', clearCookieHeader('sf_bag'));
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount: 0,
            meta: {
              title: `Order Confirmed ${orderCode} — ${settings.brand_name}`,
              description: 'Preview order confirmed',
              canonicalPath: '/checkout',
              indexable: false,
            },
          },
          renderCheckoutPage({ settings, items: [], user: signedCustomer, confirmedOrder: confirmed }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Customer Account & Order Tracking (/account)
      if (method === 'GET' && pathname === '/account') {
        const orders = signedCustomer
          ? (db
              .prepare(
                'SELECT * FROM preview_orders WHERE user_id = ? OR LOWER(customer_email) = ? ORDER BY created_at DESC',
              )
              .all(signedCustomer.id, signedCustomer.email.toLowerCase()) as unknown as OrderRecord[])
          : [];
        const claims = signedCustomer
          ? (db
              .prepare(
                'SELECT * FROM claims WHERE user_id = ? OR LOWER(customer_email) = ? ORDER BY created_at DESC',
              )
              .all(signedCustomer.id, signedCustomer.email.toLowerCase()) as unknown as ClaimRecord[])
          : [];

        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'account',
            meta: {
              title: `My Orders & Account — ${settings.brand_name}`,
              description: 'Sign in or track order status with Order ID and email verification.',
              canonicalPath: '/account',
              indexable: false,
              robotsOverride: 'noindex, nofollow',
            },
          },
          renderAccountPage({
            settings,
            user: signedCustomer,
            orders,
            claims,
            flashMessage: reqUrl.searchParams.get('msg') || undefined,
          }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'POST' && pathname === '/account/login') {
        const form = await parseFormBody(req);
        const email = (form.email || '').trim().toLowerCase();
        const password = form.password || '';
        const userRow = db
          .prepare("SELECT id, email, name, password_hash, role FROM users WHERE LOWER(email) = ? AND role = 'customer'")
          .get(email) as { id: number; email: string; name: string; password_hash: string; role: 'customer' } | undefined;

        if (!userRow || !verifyPassword(password, userRow.password_hash)) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: null,
              cartCount,
              activeNav: 'account',
              meta: { title: `Sign In — ${settings.brand_name}`, description: 'Sign in', canonicalPath: '/account', indexable: false },
            },
            renderAccountPage({ settings, user: null, orders: [], claims: [], errorMessage: 'Invalid email or password.' }),
          );
          return sendTextOrHtml(req, res, 401, 'text/html; charset=utf-8', html);
        }

        db.prepare('UPDATE preview_orders SET user_id = ? WHERE user_id IS NULL AND LOWER(customer_email) = ?').run(
          userRow.id,
          email,
        );
        db.prepare('UPDATE claims SET user_id = ? WHERE user_id IS NULL AND LOWER(customer_email) = ?').run(
          userRow.id,
          email,
        );

        const token = signSessionToken(
          { userId: userRow.id, email: userRow.email, role: 'customer', exp: Date.now() + 7 * 86400000 },
          config.sessionSecret,
        );
        return redirect(res, '/account', [buildAuthCookieHeader('sf_customer', token)]);
      }

      if (method === 'POST' && pathname === '/account/register') {
        const form = await parseFormBody(req);
        const name = (form.name || '').trim();
        const email = (form.email || '').trim().toLowerCase();
        const password = form.password || '';

        if (!name || !email || password.length < 8) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: null,
              cartCount,
              activeNav: 'account',
              meta: { title: `Sign In — ${settings.brand_name}`, description: 'Register', canonicalPath: '/account', indexable: false },
            },
            renderAccountPage({ settings, user: null, orders: [], claims: [], errorMessage: 'Name, email, and >= 8 char password required.' }),
          );
          return sendTextOrHtml(req, res, 400, 'text/html; charset=utf-8', html);
        }

        const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
        if (exists) {
          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: null,
              cartCount,
              activeNav: 'account',
              meta: { title: `Sign In — ${settings.brand_name}`, description: 'Register', canonicalPath: '/account', indexable: false },
            },
            renderAccountPage({ settings, user: null, orders: [], claims: [], errorMessage: 'An account with that email already exists.' }),
          );
          return sendTextOrHtml(req, res, 409, 'text/html; charset=utf-8', html);
        }

        const info = db
          .prepare('INSERT INTO users (email, name, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, ?, 0, ?)')
          .run(email, name, hashPassword(password), 'customer', new Date().toISOString());

        const userId = Number(info.lastInsertRowid);
        db.prepare('UPDATE preview_orders SET user_id = ? WHERE user_id IS NULL AND LOWER(customer_email) = ?').run(
          userId,
          email,
        );
        db.prepare('UPDATE claims SET user_id = ? WHERE user_id IS NULL AND LOWER(customer_email) = ?').run(
          userId,
          email,
        );
        const token = signSessionToken(
          { userId, email, role: 'customer', exp: Date.now() + 7 * 86400000 },
          config.sessionSecret,
        );
        return redirect(res, '/account', [buildAuthCookieHeader('sf_customer', token)]);
      }

      if (method === 'POST' && pathname === '/account/logout') {
        return redirect(res, '/account', [clearCookieHeader('sf_customer')]);
      }

      if (method === 'POST' && pathname === '/account/lookup') {
        const form = await parseFormBody(req);
        const orderCode = (form.orderCode || '').trim().toUpperCase();
        const email = (form.email || '').trim().toLowerCase();
        const found =
          orderCode && email
            ? (db
                .prepare('SELECT * FROM preview_orders WHERE UPPER(order_code) = ? AND LOWER(customer_email) = ?')
                .get(orderCode, email) as unknown as OrderRecord | undefined)
            : undefined;

        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'account',
            meta: {
              title: `Order Lookup — ${settings.brand_name}`,
              description: 'Verify order ID and email to view tracking.',
              canonicalPath: '/account',
              indexable: false,
            },
          },
          renderAccountPage({
            settings,
            user: null,
            orders: [],
            claims: [],
            guestLookupOrder: found || null,
            guestLookupError: found ? undefined : 'No order matched that exact Order ID and email address.',
          }),
        );
        return sendTextOrHtml(req, res, found ? 200 : 404, 'text/html; charset=utf-8', html);
      }

      // Support & Claims (/support)
      if (method === 'GET' && pathname === '/support') {
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            meta: {
              title: `Claims & Support — ${settings.brand_name}`,
              description: 'Submit replacement claims, miscut reports, or fit questions.',
              canonicalPath: '/support',
              indexable: false,
            },
          },
          renderSupportPage({
            user: signedCustomer,
            prefillSku: reqUrl.searchParams.get('sku') || '',
            flashMessage: reqUrl.searchParams.get('sent') === '1' ? 'Claim recorded in local preview inbox. No external email was sent.' : undefined,
          }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'POST' && pathname === '/support/submit') {
        const form = await parseFormBody(req);
        const customerName = (form.customerName || signedCustomer?.name || '').trim();
        const customerEmail = (form.customerEmail || signedCustomer?.email || '').trim().toLowerCase();
        const orderCode = (form.orderCode || '').trim().toUpperCase();
        const sku = (form.sku || '').trim().toUpperCase();
        const claimType = (form.claimType || 'Fit Question').trim();
        const message = (form.message || '').trim();

        if (!customerName || !customerEmail || !message) {
          return redirect(res, '/support');
        }

        const claimCode = `CLM-SF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO claims (claim_code, user_id, order_code, sku, customer_name, customer_email, claim_type, message, status, owner_reply, replacement_tracking_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New', '', '', ?, ?)`,
        ).run(claimCode, signedCustomer?.id ?? null, orderCode, sku, customerName, customerEmail, claimType, message, now, now);

        if (signedCustomer) {
          return redirect(res, `/account?msg=${encodeURIComponent(`Submitted claim ${claimCode} (recorded locally — no external email sent).`)}`);
        }
        return redirect(res, '/support?sent=1');
      }

      // Free Guides Hub (/guides)
      if (method === 'GET' && pathname === '/guides') {
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'guides',
            meta: {
              title: `Install & Care Guides — ${settings.brand_name}`,
              description: '90-second installation, clean peel removal, and device styling guides.',
              canonicalPath: '/guides',
              indexable: true,
            },
          },
          renderGuidesIndex(),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'GET' && pathname.startsWith('/guides/')) {
        const slug = pathname.slice('/guides/'.length).replace(/\/+$/, '');
        const guideBody = renderGuideDetail(slug);
        if (!guideBody) {
          return sendTextOrHtml(
            req,
            res,
            404,
            'text/html; charset=utf-8',
            renderLayout(
              {
                config,
                settings,
                signedInUser: signedCustomer,
                cartCount,
                meta: { title: 'Guide Not Found', description: 'Guide missing', canonicalPath: pathname, indexable: false },
              },
              renderErrorPage(404, 'Guide Not Found', 'The requested guide does not exist.'),
            ),
          );
        }
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            activeNav: 'guides',
            meta: {
              title: `Guide: ${slug} — ${settings.brand_name}`,
              description: 'Step-by-step skin install and care guide.',
              canonicalPath: `/guides/${slug}`,
              indexable: true,
            },
          },
          guideBody,
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // Draft Legal Pages (/legal/*)
      if (method === 'GET' && pathname.startsWith('/legal/')) {
        const slug = pathname.slice('/legal/'.length).replace(/\/+$/, '');
        const legalDoc = renderLegalPage(slug, settings);
        if (!legalDoc) {
          return sendTextOrHtml(
            req,
            res,
            404,
            'text/html; charset=utf-8',
            renderLayout(
              {
                config,
                settings,
                signedInUser: signedCustomer,
                cartCount,
                meta: { title: 'Legal Page Not Found', description: 'Missing legal doc', canonicalPath: pathname, indexable: false },
              },
              renderErrorPage(404, 'Legal Document Not Found', 'Requested policy page does not exist.'),
            ),
          );
        }
        const html = renderLayout(
          {
            config,
            settings,
            signedInUser: signedCustomer,
            cartCount,
            meta: {
              title: `${legalDoc.title} — ${settings.brand_name}`,
              description: `${legalDoc.title} for ${settings.brand_name}.`,
              canonicalPath: `/legal/${slug}`,
              indexable: true,
            },
          },
          legalDoc.html,
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      // ===================== OWNER ADMIN (/admin) =====================
      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }

      if (method === 'GET' && pathname === '/admin/login') {
        if (signedOwner) {
          return redirect(res, '/admin');
        }
        const defaultFlag =
          (db.prepare("SELECT must_change_password FROM users WHERE role = 'owner' LIMIT 1").get() as { must_change_password: number } | undefined)
            ?.must_change_password === 1;
        const html = renderLayout(
          {
            config,
            settings,
            cartCount: 0,
            isAdminPage: true,
            meta: { title: 'Owner Sign In', description: 'Restricted', canonicalPath: '/admin/login', indexable: false, robotsOverride: 'noindex, nofollow' },
          },
          renderAdminLoginPage({ config, ownerMustChangePassword: defaultFlag }),
        );
        return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
      }

      if (method === 'POST' && pathname === '/admin/login') {
        const form = await parseFormBody(req);
        const email = (form.email || '').trim().toLowerCase();
        const password = form.password || '';
        const owner = db
          .prepare("SELECT id, email, name, password_hash, role, must_change_password FROM users WHERE LOWER(email) = ? AND role = 'owner'")
          .get(email) as
          | { id: number; email: string; name: string; password_hash: string; role: 'owner'; must_change_password: number }
          | undefined;

        if (!owner || !verifyPassword(password, owner.password_hash)) {
          const defaultFlag =
            (db.prepare("SELECT must_change_password FROM users WHERE role = 'owner' LIMIT 1").get() as { must_change_password: number } | undefined)
              ?.must_change_password === 1;
          const html = renderLayout(
            {
              config,
              settings,
              cartCount: 0,
              isAdminPage: true,
              meta: { title: 'Owner Sign In', description: 'Restricted', canonicalPath: '/admin/login', indexable: false, robotsOverride: 'noindex, nofollow' },
            },
            renderAdminLoginPage({ config, ownerMustChangePassword: defaultFlag, errorMessage: 'Invalid owner credentials.' }),
          );
          return sendTextOrHtml(req, res, 401, 'text/html; charset=utf-8', html);
        }

        const token = signSessionToken(
          { userId: owner.id, email: owner.email, role: 'owner', exp: Date.now() + 8 * 3600000 },
          config.sessionSecret,
        );
        logAudit(db, owner.email, 'owner_login', 'user', String(owner.id));
        return redirect(res, '/admin', [buildAuthCookieHeader('sf_owner', token, 8 * 3600)]);
      }

      if (method === 'POST' && pathname === '/admin/logout') {
        return redirect(res, '/admin/login', [clearCookieHeader('sf_owner')]);
      }

      // Guard all other /admin routes strictly
      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        if (!signedOwner) {
          if (method !== 'GET') {
            return sendTextOrHtml(req, res, 401, 'text/plain; charset=utf-8', 'Owner authentication required');
          }
          return redirect(res, '/admin/login');
        }

        if (method === 'GET' && pathname === '/admin') {
          const tab = reqUrl.searchParams.get('tab') || 'orders';
          const filter = reqUrl.searchParams.get('filter') || 'all';
          const q = (reqUrl.searchParams.get('q') || '').trim();
          const page = Math.max(1, Number(reqUrl.searchParams.get('page') || 1));
          const pageSize = 25;
          const offset = (page - 1) * pageSize;
          const like = `%${q}%`;

          const kpis = {
            ordersToShip: (db.prepare("SELECT COUNT(*) AS c FROM preview_orders WHERE status IN ('Pending','Packed')").get() as { c: number }).c,
            openClaims: (db.prepare("SELECT COUNT(*) AS c FROM claims WHERE status IN ('New','In Review')").get() as { c: number }).c,
            liveSkins: (db.prepare('SELECT COUNT(*) AS c FROM skins WHERE active = 1 AND held = 0').get() as { c: number }).c,
            lowStockSkus: (db.prepare('SELECT COUNT(*) AS c FROM variants WHERE active = 1 AND stock <= 5').get() as { c: number }).c,
            orderCount: (db.prepare("SELECT COUNT(*) AS c FROM preview_orders WHERE status != 'Cancelled'").get() as { c: number }).c,
            orderVolumeCents: (
              db.prepare("SELECT COALESCE(SUM(total_cents), 0) AS t FROM preview_orders WHERE status != 'Cancelled'").get() as { t: number }
            ).t,
          };

          let totalItems = 0;
          let orders: OrderRecord[] = [];
          let claims: ClaimRecord[] = [];
          let skins: AdminSkinRow[] = [];
          let variants: AdminVariantRow[] = [];
          let scenes: AdminSceneRow[] = [];

          if (tab === 'orders' || !['claims', 'skins', 'media', 'copy', 'settings'].includes(tab)) {
            const conds: string[] = [];
            const params: (string | number)[] = [];
            if (q) {
              conds.push('(order_code LIKE ? OR customer_email LIKE ? OR tracking_id LIKE ?)');
              params.push(like, like, like);
            }
            if (filter === 'to-ship') conds.push("status IN ('Pending','Packed')");
            else if (filter === 'shipped') conds.push("status = 'Shipped'");
            const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
            totalItems = (db.prepare(`SELECT COUNT(*) AS c FROM preview_orders ${where}`).get(...params) as { c: number }).c;
            orders = db
              .prepare(`SELECT * FROM preview_orders ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
              .all(...params, pageSize, offset) as unknown as OrderRecord[];
          } else if (tab === 'claims') {
            const conds: string[] = [];
            const params: (string | number)[] = [];
            if (q) {
              conds.push('(claim_code LIKE ? OR customer_email LIKE ? OR sku LIKE ? OR message LIKE ?)');
              params.push(like, like, like, like);
            }
            if (filter === 'open') conds.push("status IN ('New','In Review')");
            const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
            totalItems = (db.prepare(`SELECT COUNT(*) AS c FROM claims ${where}`).get(...params) as { c: number }).c;
            claims = db
              .prepare(`SELECT * FROM claims ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
              .all(...params, pageSize, offset) as unknown as ClaimRecord[];
          } else if (tab === 'skins') {
            const skinWhere = q ? 'WHERE name LIKE ? OR code LIKE ? OR finish LIKE ?' : '';
            const skinParams = q ? [like, like, like] : [];
            const rawSkins = db
              .prepare(`SELECT * FROM skins ${skinWhere} ORDER BY sort_order ASC, id DESC`)
              .all(...skinParams) as unknown as AdminSkinRow[];

            const allOrderItems = db.prepare('SELECT items_json FROM preview_orders').all() as { items_json: string }[];
            const refCountBySlug = new Map<string, number>();
            for (const o of allOrderItems) {
              try {
                const parsed = JSON.parse(o.items_json) as { skinSlug?: string }[];
                for (const it of parsed) {
                  if (it.skinSlug) refCountBySlug.set(it.skinSlug, (refCountBySlug.get(it.skinSlug) || 0) + 1);
                }
              } catch {}
            }
            skins = rawSkins.map((s) => ({ ...s, referenced_orders: refCountBySlug.get(s.slug) || 0 }));

            const vConds: string[] = [];
            const vParams: (string | number)[] = [];
            if (q) {
              vConds.push('(v.sku LIKE ? OR s.name LIKE ? OR d.name LIKE ?)');
              vParams.push(like, like, like);
            }
            if (filter === 'low-stock') vConds.push('v.stock <= 5');
            const vWhere = vConds.length ? `WHERE ${vConds.join(' AND ')}` : '';
            totalItems = (
              db
                .prepare(`SELECT COUNT(*) AS c FROM variants v JOIN skins s ON s.id = v.skin_id JOIN devices d ON d.id = v.device_id ${vWhere}`)
                .get(...vParams) as { c: number }
            ).c;
            variants = db
              .prepare(
                `SELECT v.id, v.sku, v.skin_id, s.name AS skin_name, d.name AS device_name, d.category_label, v.price_cents, v.stock, v.active, v.hold_reason
                 FROM variants v JOIN skins s ON s.id = v.skin_id JOIN devices d ON d.id = v.device_id
                 ${vWhere}
                 ORDER BY s.sort_order ASC, d.sort_order ASC LIMIT ? OFFSET ?`,
              )
              .all(...vParams, pageSize, offset) as unknown as AdminVariantRow[];
          } else if (tab === 'media') {
            const mWhere = q ? 'WHERE title LIKE ? OR caption LIKE ?' : '';
            const mParams = q ? [like, like] : [];
            totalItems = (db.prepare(`SELECT COUNT(*) AS c FROM scenes ${mWhere}`).get(...mParams) as { c: number }).c;
            scenes = db
              .prepare(`SELECT * FROM scenes ${mWhere} ORDER BY sort_order ASC, id ASC LIMIT ? OFFSET ?`)
              .all(...mParams, pageSize, offset) as unknown as AdminSceneRow[];
          }

          const html = renderLayout(
            {
              config,
              settings,
              signedInUser: signedOwner,
              cartCount: 0,
              isAdminPage: true,
              includeAdminJs: true,
              meta: { title: `Owner CMS — ${settings.brand_name}`, description: 'Owner admin', canonicalPath: '/admin', indexable: false, robotsOverride: 'noindex, nofollow' },
            },
            renderAdminDashboard({
              config,
              settings,
              tab,
              searchQuery: q,
              filter,
              page,
              pageSize,
              totalItems,
              kpis,
              ownerMustChangePassword: signedOwner.must_change_password === 1,
              orders,
              claims,
              skins,
              variants,
              scenes,
              flashMessage: reqUrl.searchParams.get('msg') || undefined,
              errorMessage: reqUrl.searchParams.get('err') || undefined,
            }),
          );
          return sendTextOrHtml(req, res, 200, 'text/html; charset=utf-8', html);
        }

        if (method === 'GET' && pathname === '/admin/orders.csv') {
          const rows = db.prepare('SELECT * FROM preview_orders ORDER BY created_at DESC').all() as unknown as OrderRecord[];
          const csvCell = (v: unknown) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) {
              s = `'${s}`;
            }
            return `"${s.replace(/"/g, '""')}"`;
          };
          const header = ['order_code', 'customer_name', 'customer_email', 'status', 'courier_name', 'tracking_id', 'total_cents', 'created_at'].join(',');
          const lines = rows.map((r) =>
            [r.order_code, r.customer_name, r.customer_email, r.status, r.courier_name, r.tracking_id, r.total_cents, r.created_at]
              .map(csvCell)
              .join(','),
          );
          return sendTextOrHtml(req, res, 200, 'text/csv; charset=utf-8', `${header}\n${lines.join('\n')}\n`, {
            extraHeaders: { 'Content-Disposition': 'attachment; filename="skinforge-orders.csv"' },
          });
        }

        if (method === 'GET' && (pathname === '/admin/backup' || pathname === '/admin/backup.sqlite')) {
          if (config.dbPath !== ':memory:') {
            db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          }
          const backupPath = await createSqliteBackup(db, config.backupsDir, 'admin-download');
          const fileBuf = fs.readFileSync(backupPath);
          setSecurityHeaders(res, true);
          res.setHeader('Content-Type', 'application/x-sqlite3');
          res.setHeader('Content-Disposition', `attachment; filename="${path.basename(backupPath)}"`);
          res.setHeader('Content-Length', String(fileBuf.length));
          res.writeHead(200);
          res.end(fileBuf);
          return;
        }

        if (method === 'POST' && pathname === '/admin/orders/update') {
          const form = await parseFormBody(req);
          const validatedUrl = validateHttpsUrl(form.trackingUrl || '');
          if (validatedUrl === null) {
            return redirect(res, `/admin?tab=orders&err=${encodeURIComponent('Tracking URL must start with https:// and point to a public host.')}`);
          }
          const orderCode = form.orderCode || '';
          const nextStatus = form.status || 'Pending';
          const existing = db.prepare('SELECT status, items_json FROM preview_orders WHERE order_code = ?').get(orderCode) as
            | { status: string; items_json: string }
            | undefined;

          const now = new Date().toISOString();
          db.exec('BEGIN;');
          try {
            if (
              existing &&
              nextStatus === 'Cancelled' &&
              (existing.status === 'Pending' || existing.status === 'Packed')
            ) {
              const items = JSON.parse(existing.items_json) as { sku: string; qty: number }[];
              const restockStmt = db.prepare('UPDATE variants SET stock = stock + ?, updated_at = ? WHERE sku = ?');
              for (const item of items) {
                restockStmt.run(Math.max(1, Number(item.qty || 1)), now, item.sku);
              }
            }
            db.prepare(
              'UPDATE preview_orders SET status = ?, courier_name = ?, tracking_id = ?, tracking_url = ?, updated_at = ? WHERE order_code = ?',
            ).run(
              nextStatus,
              (form.courierName || '').trim(),
              (form.trackingId || '').trim(),
              validatedUrl,
              now,
              orderCode,
            );
            db.exec('COMMIT;');
          } catch (err) {
            db.exec('ROLLBACK;');
            throw err;
          }

          logAudit(db, signedOwner.email, 'update_order', 'order', orderCode, { status: nextStatus });
          return redirect(res, `/admin?tab=orders&msg=${encodeURIComponent(`Updated order ${orderCode}.`)}`);
        }

        if (method === 'POST' && pathname === '/admin/orders/delete') {
          const form = await parseFormBody(req);
          db.prepare('DELETE FROM preview_orders WHERE order_code = ?').run(form.orderCode || '');
          logAudit(db, signedOwner.email, 'delete_order', 'order', form.orderCode || '');
          return redirect(res, `/admin?tab=orders&msg=${encodeURIComponent(`Deleted order ${form.orderCode}.`)}`);
        }

        if (method === 'POST' && pathname === '/admin/claims/update') {
          const form = await parseFormBody(req);
          db.prepare(
            'UPDATE claims SET status = ?, owner_reply = ?, replacement_tracking_id = ?, updated_at = ? WHERE claim_code = ?',
          ).run(
            form.status || 'In Review',
            (form.ownerReply || '').trim(),
            (form.replacementTrackingId || '').trim(),
            new Date().toISOString(),
            form.claimCode || '',
          );
          logAudit(db, signedOwner.email, 'update_claim', 'claim', form.claimCode || '', { status: form.status });
          return redirect(res, `/admin?tab=claims&msg=${encodeURIComponent(`Saved reply on claim ${form.claimCode}.`)}`);
        }

        if (method === 'POST' && pathname === '/admin/claims/delete') {
          const form = await parseFormBody(req);
          db.prepare('DELETE FROM claims WHERE claim_code = ?').run(form.claimCode || '');
          logAudit(db, signedOwner.email, 'delete_claim', 'claim', form.claimCode || '');
          return redirect(res, `/admin?tab=claims&msg=${encodeURIComponent(`Deleted claim ${form.claimCode}.`)}`);
        }

        if (method === 'POST' && pathname === '/admin/skins/create') {
          const mp = await parseMultipartBody(req);
          const name = (mp.fields.name || '').trim();
          const code = (mp.fields.code || 'SF-NEW').trim().toUpperCase();
          const productKind = mp.fields.productKind === 'vinyl_roll' ? 'vinyl_roll' : 'printed_sheet';
          const allowedSheetCats = new Set(['embossed', '3d-embossed', 'shine-glitter', 'prism-holo', 'soft-velvet', 'satin-uv', 'roll']);
          const rawSheetCat = (mp.fields.sheetCategory || (productKind === 'vinyl_roll' ? 'roll' : 'satin-uv')).trim();
          const sheetCategory = allowedSheetCats.has(rawSheetCat) ? rawSheetCat : (productKind === 'vinyl_roll' ? 'roll' : 'satin-uv');
          const patternLabel = (mp.fields.patternLabel || 'Custom Edition').trim();
          const patternFamily = sanitizeSlug(sheetCategory !== 'roll' ? sheetCategory : patternLabel) || 'custom';
          const finish = (mp.fields.finish || 'Matte Vinyl').trim();
          const basePriceCents = Math.max(1000, Math.round(Number(mp.fields.basePrice || 28) * 100));
          const swatchHex = /^#[0-9a-fA-F]{6}$/.test(mp.fields.swatchHex || '') ? mp.fields.swatchHex : '#161820';
          const accentHex = /^#[0-9a-fA-F]{6}$/.test(mp.fields.accentHex || '') ? mp.fields.accentHex : '#ff5a1f';
          const tagline = (mp.fields.tagline || '').trim();
          const description = (mp.fields.description || '').trim();

          if (!name) {
            return redirect(res, `/admin?tab=skins&err=${encodeURIComponent('Skin name is required.')}`);
          }

          let uploadedUrl: string | null = null;
          if (mp.files.designImage) {
            const saved = saveVerifiedUpload(db, config, mp.files.designImage, ['image'], signedOwner.email);
            uploadedUrl = saved.url;
          }

          const slug = `${sanitizeSlug(name)}-${crypto.randomBytes(2).toString('hex')}`;
          const now = new Date().toISOString();
          const sampleUrl = '/assets/samples/damascus-orange-grid.svg';

          const info = db
            .prepare(
              `INSERT INTO skins (slug, code, pattern_family, pattern_label, name, finish, tagline, description, base_price_cents, swatch_hex, accent_hex, pattern_kind, product_kind, sheet_category, sample_image_url, design_image_url, active, featured, sort_order, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'custom', ?, ?, ?, ?, 1, 1, 99, ?, ?)`,
            )
            .run(slug, code, patternFamily, patternLabel, name, finish, tagline, description, basePriceCents, swatchHex, accentHex, productKind, sheetCategory, sampleUrl, uploadedUrl, now, now);

          const skinId = Number(info.lastInsertRowid);
          const devices = db.prepare('SELECT id, slug, category_id, coverage_note FROM devices WHERE active = 1').all() as {
            id: number;
            slug: string;
            category_id: string;
            coverage_note: string;
          }[];
          const insVar = db.prepare(
            'INSERT OR IGNORE INTO variants (sku, skin_id, device_id, coverage, price_cents, stock, active, updated_at) VALUES (?, ?, ?, ?, ?, 20, 1, ?)',
          );
          for (const d of devices) {
            const delta = d.category_id === 'laptops' || d.category_id === 'macbooks' ? 1400 : d.category_id === 'ps5' || d.category_id === 'playstation' ? 1600 : 0;
            const sku = `${code}-${d.slug.toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
            insVar.run(sku, skinId, d.id, d.coverage_note, Math.max(1200, basePriceCents + delta), now);
          }

          logAudit(db, signedOwner.email, 'create_skin', 'skin', slug, { uploadedUrl, productKind, sheetCategory });
          return redirect(res, `/admin?tab=skins&msg=${encodeURIComponent(`Published ${name} across all 3 device categories!`)}`);
        }

        if (method === 'POST' && pathname === '/admin/skins/upload') {
          const mp = await parseMultipartBody(req);
          const skinId = Number(mp.fields.skinId || 0);
          const targetField = mp.fields.targetField === 'sample' ? 'sample_image_url' : 'design_image_url';
          if (!skinId || !mp.files.designImage) {
            return redirect(res, `/admin?tab=skins&err=${encodeURIComponent('Select an image file first.')}`);
          }
          const oldRow = db.prepare('SELECT sample_image_url, design_image_url FROM skins WHERE id = ?').get(skinId) as
            | { sample_image_url: string; design_image_url: string | null }
            | undefined;
          const oldUrl = targetField === 'sample_image_url' ? oldRow?.sample_image_url : oldRow?.design_image_url;

          const saved = saveVerifiedUpload(db, config, mp.files.designImage, ['image'], signedOwner.email);
          db.prepare(`UPDATE skins SET ${targetField} = ?, updated_at = ? WHERE id = ?`).run(
            saved.url,
            new Date().toISOString(),
            skinId,
          );
          cleanupOrphanUpload(db, config, oldUrl);
          return redirect(res, `/admin?tab=skins&msg=${encodeURIComponent('Uploaded new artwork — 3D mockups updated automatically.')}`);
        }

        if (method === 'POST' && pathname === '/admin/skins/toggle') {
          const form = await parseFormBody(req);
          const skinId = Number(form.skinId || 0);
          db.prepare('UPDATE skins SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?').run(
            new Date().toISOString(),
            skinId,
          );
          return redirect(res, `/admin?tab=skins&msg=${encodeURIComponent('Updated skin visibility.')}`);
        }

        if (method === 'POST' && pathname === '/admin/skins/delete') {
          const form = await parseFormBody(req);
          const skinId = Number(form.skinId || 0);
          const oldRow = db.prepare('SELECT sample_image_url, design_image_url FROM skins WHERE id = ?').get(skinId) as
            | { sample_image_url: string; design_image_url: string | null }
            | undefined;
          db.prepare('DELETE FROM skins WHERE id = ?').run(skinId);
          cleanupOrphanUpload(db, config, oldRow?.sample_image_url);
          cleanupOrphanUpload(db, config, oldRow?.design_image_url);
          return redirect(res, `/admin?tab=skins&msg=${encodeURIComponent('Deleted skin style.')}`);
        }

        if (method === 'POST' && pathname === '/admin/variants/update') {
          const form = await parseFormBody(req);
          const sku = (form.sku || '').trim();
          const priceCents = Math.max(100, Math.round(Number(form.priceDollars || 24) * 100));
          const stock = Math.max(0, Math.round(Number(form.stock || 0)));
          const active = form.active === '1' ? 1 : 0;
          const holdReason = active === 1 ? null : 'Manual Owner Hold';
          db.prepare('UPDATE variants SET price_cents = ?, stock = ?, active = ?, hold_reason = ?, updated_at = ? WHERE sku = ?').run(
            priceCents,
            stock,
            active,
            holdReason,
            new Date().toISOString(),
            sku,
          );
          return redirect(res, `/admin?tab=skins&msg=${encodeURIComponent(`Updated variant ${sku}.`)}`);
        }

        if (method === 'POST' && pathname === '/admin/scenes/create') {
          const mp = await parseMultipartBody(req);
          if (!mp.files.mediaFile) {
            return redirect(res, `/admin?tab=media&err=${encodeURIComponent('Media file required.')}`);
          }
          const saved = saveVerifiedUpload(db, config, mp.files.mediaFile, ['image', 'video'], signedOwner.email);
          db.prepare(
            'INSERT INTO scenes (title, caption, category_id, media_url, media_type, active, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
          ).run(
            (mp.fields.title || 'Featured Hardware').trim(),
            (mp.fields.caption || '').trim(),
            (mp.fields.categoryId || 'phones').trim(),
            saved.url,
            saved.kind,
            Number(mp.fields.sortOrder || 1),
            new Date().toISOString(),
          );
          return redirect(res, `/admin?tab=media&msg=${encodeURIComponent('Added homepage slide.')}`);
        }

        if (method === 'POST' && pathname === '/admin/scenes/update') {
          const form = await parseFormBody(req);
          db.prepare('UPDATE scenes SET title = ?, caption = ?, sort_order = ? WHERE id = ?').run(
            (form.title || '').trim(),
            (form.caption || '').trim(),
            Number(form.sortOrder || 1),
            Number(form.sceneId || 0),
          );
          return redirect(res, `/admin?tab=media&msg=${encodeURIComponent('Updated slide.')}`);
        }

        if (method === 'POST' && pathname === '/admin/scenes/replace') {
          const mp = await parseMultipartBody(req);
          const sceneId = Number(mp.fields.sceneId || 0);
          if (!sceneId || !mp.files.mediaFile) {
            return redirect(res, `/admin?tab=media&err=${encodeURIComponent('Media file required.')}`);
          }
          const oldRow = db.prepare('SELECT media_url FROM scenes WHERE id = ?').get(sceneId) as { media_url: string } | undefined;
          const saved = saveVerifiedUpload(db, config, mp.files.mediaFile, ['image', 'video'], signedOwner.email);
          db.prepare('UPDATE scenes SET media_url = ?, media_type = ? WHERE id = ?').run(saved.url, saved.kind, sceneId);
          cleanupOrphanUpload(db, config, oldRow?.media_url);
          return redirect(res, `/admin?tab=media&msg=${encodeURIComponent('Replaced slide media.')}`);
        }

        if (method === 'POST' && pathname === '/admin/scenes/toggle') {
          const form = await parseFormBody(req);
          db.prepare('UPDATE scenes SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END WHERE id = ?').run(
            Number(form.sceneId || 0),
          );
          return redirect(res, `/admin?tab=media&msg=${encodeURIComponent('Toggled slide visibility.')}`);
        }

        if (method === 'POST' && pathname === '/admin/scenes/delete') {
          const form = await parseFormBody(req);
          const sceneId = Number(form.sceneId || 0);
          const oldRow = db.prepare('SELECT media_url FROM scenes WHERE id = ?').get(sceneId) as { media_url: string } | undefined;
          db.prepare('DELETE FROM scenes WHERE id = ?').run(sceneId);
          cleanupOrphanUpload(db, config, oldRow?.media_url);
          return redirect(res, `/admin?tab=media&msg=${encodeURIComponent('Deleted slide.')}`);
        }

        if (method === 'POST' && pathname === '/admin/copy/update') {
          const form = await parseFormBody(req);
          const now = new Date().toISOString();
          const mottos = [form.motto1, form.motto2, form.motto3, form.motto4].map((v) => (v || '').trim()).filter(Boolean);
          const updates: Record<string, string> = {
            hero_headline: (form.heroHeadline || DEFAULT_SETTINGS.hero_headline).trim(),
            hero_subcopy: (form.heroSubcopy || DEFAULT_SETTINGS.hero_subcopy).trim(),
            mottos_json: JSON.stringify(mottos.length ? mottos : ['Cases hide design. Skins elevate it.']),
            protection_headline: (form.protectionHeadline || DEFAULT_SETTINGS.protection_headline).trim(),
            protection_subcopy: (form.protectionSubcopy || DEFAULT_SETTINGS.protection_subcopy).trim(),
            ticker_enabled: form.tickerEnabled === '1' ? '1' : '0',
            ticker_text: (form.tickerText || '').trim(),
            font_preset: form.fontPreset || 'obsidian-sans',
            footer_disclaimer: (form.footerDisclaimer || DEFAULT_SETTINGS.footer_disclaimer).trim(),
          };
          const stmt = db.prepare(
            'INSERT INTO store_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          );
          for (const [k, v] of Object.entries(updates)) stmt.run(k, v, now);
          return redirect(res, `/admin?tab=copy&msg=${encodeURIComponent('Updated storefront copy, ticker & fonts.')}`);
        }

        if (method === 'POST' && pathname === '/admin/settings/update') {
          const form = await parseFormBody(req);
          const now = new Date().toISOString();
          const updates: Record<string, string> = {
            brand_name: (form.brandName || DEFAULT_SETTINGS.brand_name).trim(),
            brand_tagline: (form.brandTagline || DEFAULT_SETTINGS.brand_tagline).trim(),
            domain_preference: (form.domainPreference || DEFAULT_SETTINGS.domain_preference).trim(),
            operating_country: (form.operatingCountry || DEFAULT_SETTINGS.operating_country).trim(),
            currency_symbol: (form.currencySymbol || '$').trim(),
            currency_code: (form.currencyCode || 'USD').trim().toUpperCase(),
            legal_entity: (form.legalEntity || DEFAULT_SETTINGS.legal_entity).trim(),
            legal_signer: (form.legalSigner || DEFAULT_SETTINGS.legal_signer).trim(),
            tax_note: (form.taxNote || DEFAULT_SETTINGS.tax_note).trim(),
            support_email: (form.supportEmail || DEFAULT_SETTINGS.support_email).trim(),
          };
          const stmt = db.prepare(
            'INSERT INTO store_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          );
          for (const [k, v] of Object.entries(updates)) stmt.run(k, v, now);
          return redirect(res, `/admin?tab=settings&msg=${encodeURIComponent('Saved commercial settings.')}`);
        }

        if (method === 'POST' && pathname === '/admin/password') {
          const form = await parseFormBody(req);
          const current = form.currentPassword || '';
          const next = form.newPassword || '';
          const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(signedOwner.id) as { password_hash: string };
          if (!verifyPassword(current, row.password_hash)) {
            return redirect(res, `/admin?tab=settings&err=${encodeURIComponent('Current password did not match.')}`);
          }
          if (next.length < 10) {
            return redirect(res, `/admin?tab=settings&err=${encodeURIComponent('New password must be at least 10 characters.')}`);
          }
          db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
            hashPassword(next),
            signedOwner.id,
          );
          logAudit(db, signedOwner.email, 'change_owner_password', 'user', String(signedOwner.id));
          return redirect(res, `/admin?tab=settings&msg=${encodeURIComponent('Owner password updated cleanly.')}`);
        }
      }

      // Catch-all 404
      const html404 = renderLayout(
        {
          config,
          settings,
          signedInUser: signedCustomer,
          cartCount,
          meta: { title: `Not Found — ${settings.brand_name}`, description: 'Page not found', canonicalPath: pathname, indexable: false },
        },
        renderErrorPage(404, 'Page Not Found', 'The requested URL does not exist.'),
      );
      return sendTextOrHtml(req, res, 404, 'text/html; charset=utf-8', html404);
    } catch (err) {
      setSecurityHeaders(res, true);
      res.setHeader('Retry-After', '30');
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err instanceof Error ? `Service Unavailable: ${err.message}` : 'Service Unavailable');
    }
  });

  return { server, db, config };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, config } = createAppServer();
  server.listen(config.port, config.host, () => {
    console.log(`SKINFORGE running at http://${config.host}:${config.port} [mode=${config.appMode}]`);
  });
}
