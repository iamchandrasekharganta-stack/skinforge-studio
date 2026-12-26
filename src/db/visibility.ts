import type { DatabaseSync } from 'node:sqlite';

export const PUBLIC_VARIANT_WHERE = `
  v.active = 1
  AND s.active = 1
  AND d.active = 1
  AND v.stock > 0
  AND v.hold_reason IS NULL
  AND NOT EXISTS (SELECT 1 FROM revoked_skus r WHERE r.sku = v.sku)
`;

export const BROWSE_VARIANT_WHERE = `
  v.active = 1
  AND s.active = 1
  AND d.active = 1
  AND v.hold_reason IS NULL
  AND NOT EXISTS (SELECT 1 FROM revoked_skus r WHERE r.sku = v.sku)
`;

export interface StoreSettings {
  brand_name: string;
  brand_tagline: string;
  domain_preference: string;
  operating_country: string;
  language: string;
  currency_symbol: string;
  currency_code: string;
  legal_entity: string;
  legal_signer: string;
  tax_note: string;
  support_email: string;
  hero_headline: string;
  hero_subcopy: string;
  mottos_json: string;
  ticker_enabled: string;
  ticker_text: string;
  protection_headline: string;
  protection_subcopy: string;
  footer_disclaimer: string;
  font_preset: string;
}

export const DEFAULT_SETTINGS: StoreSettings = {
  brand_name: 'SKINFORGE',
  brand_tagline: 'Precision Hardware Wraps',
  domain_preference: 'skinforge.example',
  operating_country: 'United States',
  language: 'en-US',
  currency_symbol: '$',
  currency_code: 'USD',
  legal_entity: 'SkinForge Hardware Studio LLC [Pending Formation]',
  legal_signer: 'Store Owner [Pending Designation]',
  tax_note: 'Applicable sales tax / GST calculated upon live gateway activation',
  support_email: 'support@skinforge.example',
  hero_headline: 'Cases hide design. Skins elevate it.',
  hero_subcopy:
    'Select Phones, Laptops, or PS5 devices onto the cutting mat workbench, pick matte vinyl rolls from the rack, or explore the open auto-sizing printed sheet wall.',
  mottos_json: JSON.stringify([
    'Cases hide design. Skins elevate it.',
    'Slim enough to forget. Bold enough to remember.',
    'Zero bulk. Zero sticky residue.',
    'Change your vibe in 90 seconds.',
  ]),
  ticker_enabled: '1',
  ticker_text:
    'SCRATCH & DUST ARMOR WITH ZERO-RESIDUE CLEAN PEEL — KEEP YOUR HARDWARE FACTORY-MINT FOR TOP RESALE VALUE.',
  protection_headline: 'Flex the Look Now. Cash In Factory-Mint Later.',
  protection_subcopy:
    'Shield against pocket keys, desk grit, and dust—then peel off spotless in seconds when you upgrade or sell.',
  footer_disclaimer:
    'All third-party product names (iPhone, Galaxy, Pixel, MacBook, PlayStation, PS5, DualSense) are referenced strictly for fit compatibility under nominative fair use. No OEM affiliation or endorsement is implied. Vinyl skins protect against everyday scratches, scuffs, and smudges and are not drop-proof impact cases.',
  font_preset: 'obsidian-sans',
};

export function getStoreSettings(db: DatabaseSync): StoreSettings {
  const rows = db.prepare('SELECT key, value FROM store_settings').all() as { key: string; value: string }[];
  const merged: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in merged) {
      merged[row.key] = row.value;
    }
  }
  return merged as unknown as StoreSettings;
}

export function getMottoLines(settings: StoreSettings): string[] {
  try {
    const parsed = JSON.parse(settings.mottos_json);
    if (Array.isArray(parsed)) {
      return parsed.map((v) => String(v).trim()).filter(Boolean).slice(0, 6);
    }
  } catch {
    // Fallback below
  }
  return [
    'Cases hide design. Skins elevate it.',
    'Slim enough to forget. Bold enough to remember.',
    'Zero bulk. Zero sticky residue.',
    'Change your vibe in 90 seconds.',
  ];
}

export function isAssetApproved(db: DatabaseSync, assetPath: string): boolean {
  if (assetPath.startsWith('/uploads/')) return true;
  const row = db
    .prepare('SELECT approved, commercial_use FROM asset_grants WHERE asset_path = ?')
    .get(assetPath) as { approved: number; commercial_use: number } | undefined;
  return Boolean(row && row.approved === 1 && row.commercial_use === 1);
}
