import type { DatabaseSync } from 'node:sqlite';
import type { AppConfig } from '../config.ts';
import type { SkinSummary, VariantDetail } from '../db/catalog.ts';
import { listIndexableSkinSlugs } from '../db/catalog.ts';
import type { StoreSettings } from '../db/visibility.ts';
import { escapeHtml, safeJsonLd } from '../utils/html.ts';

export interface SeoPageMeta {
  title: string;
  description: string;
  canonicalPath: string;
  indexable: boolean;
  robotsOverride?: string;
  jsonLd?: Record<string, unknown> | null;
}

export function renderSeoHeadTags(config: AppConfig, meta: SeoPageMeta): string {
  if (config.appMode === 'private-noindex') {
    return `<meta name="robots" content="noindex, nofollow" />`;
  }

  const canonicalUrl = `${config.baseUrl.replace(/\/$/, '')}${meta.canonicalPath}`;
  const robots = meta.robotsOverride ?? (meta.indexable ? 'index, follow' : 'noindex, follow');
  const jsonLdBlock =
    meta.indexable && meta.jsonLd
      ? `<script type="application/ld+json">${safeJsonLd(meta.jsonLd)}</script>`
      : '';

  return [
    `<meta name="robots" content="${escapeHtml(robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    jsonLdBlock,
  ]
    .filter(Boolean)
    .join('\n  ');
}

export function buildProductJsonLd(
  config: AppConfig,
  settings: StoreSettings,
  skin: SkinSummary,
  variants: VariantDetail[],
): Record<string, unknown> | null {
  if (config.appMode === 'private-noindex') return null;

  const inStockVariants = variants.filter((v) => v.stock > 0);
  if (inStockVariants.length === 0) return null;

  const base = config.baseUrl.replace(/\/$/, '');
  const prices = inStockVariants.map((v) => Number((v.price_cents / 100).toFixed(2)));
  const lowPrice = Math.min(...prices).toFixed(2);
  const highPrice = Math.max(...prices).toFixed(2);
  const imagePath = skin.design_image_url || skin.sample_image_url;

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: `${skin.name} — ${skin.finish} Device Skin`,
    sku: inStockVariants[0].sku,
    description: skin.description,
    image: `${base}${imagePath}`,
    brand: {
      '@type': 'Brand',
      name: settings.brand_name,
    },
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: settings.currency_code || 'USD',
      lowPrice,
      highPrice,
      offerCount: inStockVariants.length,
      availability: 'https://schema.org/InStock',
      url: `${base}/skins/${skin.slug}`,
    },
  };
}

export function renderRobotsTxt(config: AppConfig): string {
  if (config.appMode === 'private-noindex') {
    return 'User-agent: *\nDisallow: /\n';
  }
  const base = config.baseUrl.replace(/\/$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /account',
    'Disallow: /checkout',
    'Disallow: /bag',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}

export function renderSitemapXml(db: DatabaseSync, config: AppConfig): string {
  if (config.appMode === 'private-noindex') {
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n';
  }

  const base = config.baseUrl.replace(/\/$/, '');
  const staticPaths = [
    '/',
    '/shop',
    '/guides',
    '/guides/90-second-install',
    '/guides/residue-free-removal',
    '/guides/surface-care-and-styling',
    '/legal/terms',
    '/legal/privacy',
    '/legal/shipping',
    '/legal/warranty',
    '/legal/trademark',
    '/legal/accessibility',
  ];

  const skinSlugs = listIndexableSkinSlugs(db);
  const urls: string[] = [];

  for (const p of staticPaths) {
    urls.push(`  <url><loc>${escapeHtml(`${base}${p}`)}</loc></url>`);
  }
  for (const s of skinSlugs) {
    urls.push(
      `  <url><loc>${escapeHtml(`${base}/skins/${s.slug}`)}</loc><lastmod>${escapeHtml(s.updated_at.slice(0, 10))}</lastmod></url>`,
    );
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export function evaluateAndQueueIndexing(
  db: DatabaseSync,
  urlPath: string,
  httpStatus: number,
  indexable: boolean,
  reason: string,
): { action: 'URL_UPDATED' | 'URL_DELETED' | 'SKIPPED'; reason: string } {
  const now = new Date().toISOString();
  if (httpStatus === 404 || httpStatus === 410 || !indexable) {
    db.prepare('INSERT INTO indexing_queue (url, action, reason, created_at) VALUES (?, ?, ?, ?)').run(
      urlPath,
      'URL_DELETED',
      `${httpStatus} / ${reason}`,
      now,
    );
    return { action: 'URL_DELETED', reason };
  }
  if (httpStatus === 200 && indexable) {
    db.prepare('INSERT INTO indexing_queue (url, action, reason, created_at) VALUES (?, ?, ?, ?)').run(
      urlPath,
      'URL_UPDATED',
      reason,
      now,
    );
    return { action: 'URL_UPDATED', reason };
  }
  return { action: 'SKIPPED', reason };
}
