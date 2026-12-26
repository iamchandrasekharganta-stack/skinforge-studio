import type { DatabaseSync } from 'node:sqlite';
import { BROWSE_VARIANT_WHERE, PUBLIC_VARIANT_WHERE } from './visibility.ts';

export const CATEGORY_DEFINITIONS = [
  {
    id: 'phones',
    index: '01',
    name: 'Phones',
    shortDesc: 'iPhone 16 Pro Max, 16 Pro, 15 Pro, 15 · Galaxy S25 Ultra · Pixel 9 Pro',
    image: '/images/editorial-phone.jpg',
    imageAlt: 'Model holding an iPhone 16 Pro wrapped in matte carbon skin with orange trim',
  },
  {
    id: 'laptops',
    index: '02',
    name: 'Laptops',
    shortDesc: 'MacBook Pro 16" & 14" · MacBook Air 15" & 13" · Zero-residue wrap',
    image: '/images/editorial-laptop.jpg',
    imageAlt: 'Model at dark stone cafe table working on a topographic-skinned MacBook Pro',
  },
  {
    id: 'ps5',
    index: '03',
    name: 'PS5',
    shortDesc: 'PS5 Disc, Digital & Slim Consoles · DualSense Controller',
    image: '/images/editorial-playstation.jpg',
    imageAlt: 'Model lounging with carbon-wrapped PlayStation DualSense and PS5 console',
  },
] as const;

export const SHEET_CATEGORIES = [
  {
    id: 'embossed',
    zone: 'ZONE 01',
    name: 'Embossed Texture',
    badge: 'Tactile Deboss · Matte Seal',
    description: 'Precision-pressed surface relief & topographic grooves with subtle side-light depth.',
    accent: '#f59e0b',
  },
  {
    id: '3d-embossed',
    zone: 'ZONE 02',
    name: '3D Deep Embossed',
    badge: 'Multi-Depth Relief · Raised Armor',
    description: 'Multi-layer sculpted 3D tactile contours engineered for extra palm grip & bold shadows.',
    accent: '#ff5a1f',
  },
  {
    id: 'shine-glitter',
    zone: 'ZONE 03',
    name: 'Shine & Glitter',
    badge: 'Metallic Flake · Sparkle Gloss',
    description: 'Sealed shimmer metallic suspended beneath clear scratch-resistant gloss over-laminate.',
    accent: '#eab308',
  },
  {
    id: 'prism-holo',
    zone: 'ZONE 04',
    name: 'Prism Holographic',
    badge: 'Rainbow Chrome · Shift Foil',
    description: 'Light-diffracting chrome film shifting dynamically across neon spectrums as you tilt.',
    accent: '#22d3ee',
  },
  {
    id: 'soft-velvet',
    zone: 'ZONE 05',
    name: 'Soft-Touch Velvet',
    badge: 'Velvet Polymer · Fingerprint Free',
    description: 'Warm, velvety suede-feel polymer layer that stays slip-free and smudge-resistant all day.',
    accent: '#34d399',
  },
  {
    id: 'satin-uv',
    zone: 'ZONE 06',
    name: 'Satin UV Art',
    badge: 'High-Res UV Print · Air-Release',
    description: 'Ultra-sharp artist illustrations cured in UV satin ink over 3M air-release channels.',
    accent: '#a78bfa',
  },
] as const;

export type SheetCategoryId = (typeof SHEET_CATEGORIES)[number]['id'];

export interface ActiveDeviceOption {
  id: number;
  slug: string;
  category_id: 'phones' | 'laptops' | 'ps5';
  category_label: string;
  name: string;
  short_name: string;
  mockup_type: 'phone' | 'laptop' | 'playstation';
  dimensions: string;
  coverage_note: string;
}

export interface SkinSummary {
  id: number;
  slug: string;
  code: string;
  pattern_family: string;
  pattern_label: string;
  name: string;
  finish: string;
  tagline: string;
  description: string;
  base_price_cents: number;
  min_price_cents: number;
  swatch_hex: string;
  accent_hex: string;
  pattern_kind: string;
  product_kind: 'vinyl_roll' | 'printed_sheet';
  sheet_category: string;
  grip_score: number;
  sheen_score: number;
  shield_score: number;
  sample_image_url: string;
  design_image_url: string | null;
  available_variants: number;
}

export interface VariantDetail {
  id: number;
  sku: string;
  skin_id: number;
  device_id: number;
  device_slug: string;
  category_id: 'phones' | 'laptops' | 'ps5' | 'macbooks' | 'chargers' | 'cameras' | 'playstation';
  category_label: string;
  device_name: string;
  device_short_name: string;
  mockup_type: 'phone' | 'laptop' | 'charger' | 'camera' | 'playstation';
  dimensions: string;
  coverage: string;
  price_cents: number;
  stock: number;
}

export interface SceneItem {
  id: number;
  title: string;
  caption: string;
  category_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  sort_order: number;
}

export function listActiveScenes(db: DatabaseSync): SceneItem[] {
  return db
    .prepare(
      `SELECT id, title, caption, category_id, media_url, media_type, sort_order
       FROM scenes WHERE active = 1 ORDER BY sort_order ASC, id ASC`,
    )
    .all() as unknown as SceneItem[];
}

export interface ShopFilterParams {
  categories?: string[];
  patterns?: string[];
  finishes?: string[];
  productKind?: 'vinyl_roll' | 'printed_sheet' | '';
  sheetCategories?: string[];
  inStockOnly?: boolean;
  query?: string;
  sort?: string;
  page?: number;
  pageSize?: number;
}

export function listCatalogSkins(db: DatabaseSync, filters: ShopFilterParams = {}): {
  items: SkinSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  patternOptions: { id: string; label: string }[];
  finishOptions: string[];
} {
  const pageSize = Math.max(1, Math.min(48, filters.pageSize ?? 12));
  const page = Math.max(1, filters.page ?? 1);

  const patternRows = db
    .prepare('SELECT DISTINCT pattern_family AS id, pattern_label AS label FROM skins WHERE active = 1 ORDER BY sort_order ASC')
    .all() as { id: string; label: string }[];
  const finishRows = db
    .prepare('SELECT DISTINCT finish FROM skins WHERE active = 1 ORDER BY finish ASC')
    .all() as { finish: string }[];

  const whereParts: string[] = [BROWSE_VARIANT_WHERE];
  const params: (string | number)[] = [];

  if (filters.inStockOnly) {
    whereParts.push('v.stock > 0');
  }

  if (filters.categories && filters.categories.length > 0) {
    whereParts.push(`d.category_id IN (${filters.categories.map(() => '?').join(',')})`);
    params.push(...filters.categories);
  }

  if (filters.patterns && filters.patterns.length > 0) {
    whereParts.push(`s.pattern_family IN (${filters.patterns.map(() => '?').join(',')})`);
    params.push(...filters.patterns);
  }

  if (filters.finishes && filters.finishes.length > 0) {
    whereParts.push(`s.finish IN (${filters.finishes.map(() => '?').join(',')})`);
    params.push(...filters.finishes);
  }

  if (filters.productKind) {
    whereParts.push('s.product_kind = ?');
    params.push(filters.productKind);
  }

  if (filters.sheetCategories && filters.sheetCategories.length > 0) {
    whereParts.push(`s.sheet_category IN (${filters.sheetCategories.map(() => '?').join(',')})`);
    params.push(...filters.sheetCategories);
  }

  if (filters.query && filters.query.trim()) {
    const like = `%${filters.query.trim()}%`;
    whereParts.push('(s.name LIKE ? OR s.pattern_label LIKE ? OR s.finish LIKE ? OR s.tagline LIKE ? OR d.name LIKE ?)');
    params.push(like, like, like, like, like);
  }

  let orderBy = 's.sort_order ASC, s.id ASC';
  if (filters.sort === 'price-asc') orderBy = 'min_price_cents ASC, s.sort_order ASC';
  else if (filters.sort === 'price-desc') orderBy = 'min_price_cents DESC, s.sort_order ASC';
  else if (filters.sort === 'name') orderBy = 's.name ASC';

  const baseSql = `
    SELECT
      s.id, s.slug, s.code, s.pattern_family, s.pattern_label, s.name, s.finish,
      s.tagline, s.description, s.base_price_cents, s.swatch_hex, s.accent_hex,
      s.pattern_kind, s.product_kind, s.sheet_category, s.grip_score, s.sheen_score, s.shield_score,
      s.sample_image_url, s.design_image_url,
      MIN(v.price_cents) AS min_price_cents,
      COUNT(CASE WHEN v.stock > 0 THEN 1 END) AS available_variants
    FROM skins s
    JOIN variants v ON v.skin_id = s.id
    JOIN devices d ON d.id = v.device_id
    WHERE ${whereParts.join(' AND ')}
    GROUP BY s.id
  `;

  const allItems = db.prepare(`${baseSql} ORDER BY ${orderBy}`).all(...params) as unknown as SkinSummary[];
  const total = allItems.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: allItems.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
    patternOptions: patternRows,
    finishOptions: finishRows.map((r) => r.finish),
  };
}

export function getSkinDetailBySlug(
  db: DatabaseSync,
  slug: string,
): {
  status: 'ok' | 'not_found' | 'gone';
  skin?: SkinSummary;
  variants: VariantDetail[];
} {
  const skinRow = db
    .prepare(
      `SELECT id, slug, code, pattern_family, pattern_label, name, finish, tagline, description,
              base_price_cents, base_price_cents AS min_price_cents, swatch_hex, accent_hex,
              pattern_kind, product_kind, sheet_category, grip_score, sheen_score, shield_score,
              sample_image_url, design_image_url, active, 0 AS available_variants
       FROM skins WHERE slug = ?`,
    )
    .get(slug) as (SkinSummary & { active: number }) | undefined;

  if (!skinRow) {
    return { status: 'not_found', variants: [] };
  }

  // Check if all variants of this skin were revoked
  const totalVariants = (
    db.prepare('SELECT COUNT(*) AS c FROM variants WHERE skin_id = ?').get(skinRow.id) as { c: number }
  ).c;
  const revokedVariants = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM variants v
         JOIN revoked_skus r ON r.sku = v.sku
         WHERE v.skin_id = ?`,
      )
      .get(skinRow.id) as { c: number }
  ).c;

  if (totalVariants > 0 && revokedVariants === totalVariants) {
    return { status: 'gone', variants: [] };
  }

  if (skinRow.active !== 1) {
    return { status: 'not_found', variants: [] };
  }

  const variants = db
    .prepare(
      `SELECT
         v.id, v.sku, v.skin_id, v.device_id,
         d.slug AS device_slug, d.category_id, d.category_label,
         d.name AS device_name, d.short_name AS device_short_name,
         d.mockup_type, d.dimensions, v.coverage, v.price_cents, v.stock
       FROM variants v
       JOIN skins s ON s.id = v.skin_id
       JOIN devices d ON d.id = v.device_id
       WHERE s.id = ? AND ${BROWSE_VARIANT_WHERE}
       ORDER BY d.sort_order ASC, v.id ASC`,
    )
    .all(skinRow.id) as unknown as VariantDetail[];

  if (variants.length === 0) {
    return { status: 'not_found', variants: [] };
  }

  skinRow.available_variants = variants.filter((v) => v.stock > 0).length;
  skinRow.min_price_cents = Math.min(...variants.map((v) => v.price_cents));

  return { status: 'ok', skin: skinRow, variants };
}

export function getPurchasableVariantBySku(db: DatabaseSync, sku: string): (VariantDetail & {
  skin_slug: string;
  skin_name: string;
  skin_finish: string;
  swatch_hex: string;
  accent_hex: string;
  pattern_kind: string;
  sample_image_url: string;
  design_image_url: string | null;
}) | null {
  const row = db
    .prepare(
      `SELECT
         v.id, v.sku, v.skin_id, v.device_id,
         d.slug AS device_slug, d.category_id, d.category_label,
         d.name AS device_name, d.short_name AS device_short_name,
         d.mockup_type, d.dimensions, v.coverage, v.price_cents, v.stock,
         s.slug AS skin_slug, s.name AS skin_name, s.finish AS skin_finish,
         s.swatch_hex, s.accent_hex, s.pattern_kind, s.sample_image_url, s.design_image_url
       FROM variants v
       JOIN skins s ON s.id = v.skin_id
       JOIN devices d ON d.id = v.device_id
       WHERE v.sku = ? AND ${PUBLIC_VARIANT_WHERE}`,
    )
    .get(sku) as
    | (VariantDetail & {
        skin_slug: string;
        skin_name: string;
        skin_finish: string;
        swatch_hex: string;
        accent_hex: string;
        pattern_kind: string;
        sample_image_url: string;
        design_image_url: string | null;
      })
    | undefined;
  return row ?? null;
}

export function listIndexableSkinSlugs(db: DatabaseSync): { slug: string; updated_at: string }[] {
  return db
    .prepare(
      `SELECT DISTINCT s.slug, s.updated_at
       FROM skins s
       JOIN variants v ON v.skin_id = s.id
       JOIN devices d ON d.id = v.device_id
       WHERE ${PUBLIC_VARIANT_WHERE}
       ORDER BY s.sort_order ASC`,
    )
    .all() as { slug: string; updated_at: string }[];
}

export interface WorkbenchSkinItem extends SkinSummary {
  variants_by_device: Record<
    string,
    { sku: string; price_cents: number; stock: number; coverage: string }
  >;
}

export function getWorkbenchCatalogData(db: DatabaseSync): {
  devices: ActiveDeviceOption[];
  rolls: WorkbenchSkinItem[];
  sheets: WorkbenchSkinItem[];
} {
  const devices = db
    .prepare(
      `SELECT id, slug, category_id, category_label, name, short_name, mockup_type, dimensions, coverage_note
       FROM devices
       WHERE active = 1 AND category_id IN ('phones', 'laptops', 'ps5')
       ORDER BY sort_order ASC, id ASC`,
    )
    .all() as unknown as ActiveDeviceOption[];

  const allSkins = listCatalogSkins(db, { page: 1, pageSize: 100 }).items;
  const variantRows = db
    .prepare(
      `SELECT v.skin_id, d.slug AS device_slug, v.sku, v.price_cents, v.stock, v.coverage
       FROM variants v
       JOIN skins s ON s.id = v.skin_id
       JOIN devices d ON d.id = v.device_id
       WHERE ${BROWSE_VARIANT_WHERE} AND d.category_id IN ('phones', 'laptops', 'ps5')
       ORDER BY d.sort_order ASC`,
    )
    .all() as {
    skin_id: number;
    device_slug: string;
    sku: string;
    price_cents: number;
    stock: number;
    coverage: string;
  }[];

  const bySkinId = new Map<number, Record<string, { sku: string; price_cents: number; stock: number; coverage: string }>>();
  for (const row of variantRows) {
    let map = bySkinId.get(row.skin_id);
    if (!map) {
      map = {};
      bySkinId.set(row.skin_id, map);
    }
    map[row.device_slug] = {
      sku: row.sku,
      price_cents: row.price_cents,
      stock: row.stock,
      coverage: row.coverage,
    };
  }

  const enriched: WorkbenchSkinItem[] = allSkins.map((s) => ({
    ...s,
    variants_by_device: bySkinId.get(s.id) ?? {},
  }));

  return {
    devices,
    rolls: enriched.filter((s) => s.product_kind === 'vinyl_roll'),
    sheets: enriched.filter((s) => s.product_kind === 'printed_sheet'),
  };
}
