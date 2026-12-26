import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ROOT_DIR, type AppConfig } from '../config.ts';
import { hashPassword } from '../utils/security.ts';
import { DEFAULT_SETTINGS } from './visibility.ts';

interface DeviceSeed {
  slug: string;
  category_id: 'phones' | 'laptops' | 'ps5';
  category_label: string;
  name: string;
  short_name: string;
  mockup_type: 'phone' | 'laptop' | 'playstation';
  dimensions: string;
  coverage_note: string;
  price_delta_cents: number;
}

export const DEVICE_SEEDS: DeviceSeed[] = [
  // Phones
  { slug: 'iphone-16-pro-max', category_id: 'phones', category_label: 'Phones', name: 'iPhone 16 Pro Max', short_name: 'iPhone 16 Pro Max', mockup_type: 'phone', dimensions: '163.0 × 77.6 mm', coverage_note: 'Full rear backplate + camera island + side rails', price_delta_cents: 200 },
  { slug: 'iphone-16-pro', category_id: 'phones', category_label: 'Phones', name: 'iPhone 16 Pro', short_name: 'iPhone 16 Pro', mockup_type: 'phone', dimensions: '149.6 × 71.5 mm', coverage_note: 'Full rear backplate + camera ring + titanium rail strips', price_delta_cents: 0 },
  { slug: 'iphone-15-pro', category_id: 'phones', category_label: 'Phones', name: 'iPhone 15 Pro', short_name: 'iPhone 15 Pro', mockup_type: 'phone', dimensions: '146.6 × 70.6 mm', coverage_note: 'Full rear backplate + MagSafe flush precision wrap', price_delta_cents: 0 },
  { slug: 'iphone-15', category_id: 'phones', category_label: 'Phones', name: 'iPhone 15', short_name: 'iPhone 15', mockup_type: 'phone', dimensions: '147.6 × 71.6 mm', coverage_note: 'Full rear glass wrap + dual-lens bezel cut', price_delta_cents: -100 },
  { slug: 'galaxy-s25-ultra', category_id: 'phones', category_label: 'Phones', name: 'Samsung Galaxy S25 Ultra', short_name: 'Galaxy S25 Ultra', mockup_type: 'phone', dimensions: '162.8 × 77.6 mm', coverage_note: 'Backplate + quad-ring lens armor + S-Pen side clearance', price_delta_cents: 100 },
  { slug: 'pixel-9-pro', category_id: 'phones', category_label: 'Phones', name: 'Google Pixel 9 Pro', short_name: 'Pixel 9 Pro', mockup_type: 'phone', dimensions: '152.8 × 72.0 mm', coverage_note: 'Rear matte glass wrap + camera visor precision bar', price_delta_cents: 0 },

  // Laptops
  { slug: 'macbook-pro-16', category_id: 'laptops', category_label: 'Laptops', name: 'MacBook Pro 16"', short_name: 'MacBook Pro 16"', mockup_type: 'laptop', dimensions: '355.7 × 248.1 mm', coverage_note: 'Top lid + palm rest + trackpad border wrap', price_delta_cents: 1800 },
  { slug: 'macbook-pro-14', category_id: 'laptops', category_label: 'Laptops', name: 'MacBook Pro 14"', short_name: 'MacBook Pro 14"', mockup_type: 'laptop', dimensions: '312.6 × 221.2 mm', coverage_note: 'Top lid + bottom shell precision cutout', price_delta_cents: 1400 },
  { slug: 'macbook-air-15', category_id: 'laptops', category_label: 'Laptops', name: 'MacBook Air 15"', short_name: 'MacBook Air 15"', mockup_type: 'laptop', dimensions: '340.4 × 237.6 mm', coverage_note: 'Top lid + MagSafe hinge clearance cut', price_delta_cents: 1400 },
  { slug: 'macbook-air-13', category_id: 'laptops', category_label: 'Laptops', name: 'MacBook Air 13"', short_name: 'MacBook Air 13"', mockup_type: 'laptop', dimensions: '304.1 × 215.0 mm', coverage_note: 'Top lid precision wrap (logo cutout optional)', price_delta_cents: 1200 },

  // PS5
  { slug: 'ps5-disc-console', category_id: 'ps5', category_label: 'PS5', name: 'PS5 Disc Console', short_name: 'PS5 Disc Console', mockup_type: 'playstation', dimensions: '390 × 260 mm', coverage_note: 'Full side plates + center spine with vent cutouts', price_delta_cents: 2200 },
  { slug: 'ps5-digital-console', category_id: 'ps5', category_label: 'PS5', name: 'PS5 Digital Console', short_name: 'PS5 Digital', mockup_type: 'playstation', dimensions: '390 × 260 mm', coverage_note: 'Twin symmetrical plates + center glossy spine', price_delta_cents: 2000 },
  { slug: 'ps5-slim-console', category_id: 'ps5', category_label: 'PS5', name: 'PS5 Slim Console', short_name: 'PS5 Slim', mockup_type: 'playstation', dimensions: '358 × 216 mm', coverage_note: '4-panel precision wrap + dual front USB-C cut', price_delta_cents: 1800 },
  { slug: 'dualsense-controller', category_id: 'ps5', category_label: 'PS5', name: 'PS5 DualSense Controller', short_name: 'DualSense Controller', mockup_type: 'playstation', dimensions: '160 × 106 mm', coverage_note: 'Front faceplate, touchpad & anti-slip grip wraps', price_delta_cents: 0 },
];

interface SkinSeed {
  slug: string;
  code: string;
  pattern_family: string;
  pattern_label: string;
  name: string;
  finish: string;
  tagline: string;
  description: string;
  base_price_cents: number;
  swatch_hex: string;
  accent_hex: string;
  pattern_kind: string;
  product_kind: 'vinyl_roll' | 'printed_sheet';
  sheet_category: string;
  grip_score: number;
  sheen_score: number;
  shield_score: number;
}

export const SKIN_SEEDS: SkinSeed[] = [
  // === 8 ARCHITECTURAL VINYL ROLLS (LEFT RACK) ===
  {
    slug: 'damascus-orange-grid',
    code: 'SF-CF01',
    pattern_family: 'topographic',
    pattern_label: 'Vinyl Roll · Etched Damascus',
    name: 'Damascus Topo',
    finish: 'Micro-Etched Matte',
    tagline: 'Architectural Damascus contour grooves with micro-grip tactile grain.',
    description: 'Precision-textured architectural vinyl roll engraved with flowing Damascus topographic channels. Shields hardware cleanly and peels off zero-residue.',
    base_price_cents: 2800,
    swatch_hex: '#191c22',
    accent_hex: '#c7a46b',
    pattern_kind: 'damascus',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 86,
    sheen_score: 36,
    shield_score: 100,
  },
  {
    slug: '3m-carbon-fiber',
    code: 'SF-CF02',
    pattern_family: 'carbon-alloy',
    pattern_label: 'Vinyl Roll · Woven Carbon',
    name: '3M Carbon Fiber',
    finish: '3D Directional Twill',
    tagline: 'Iconic 2x2 structural carbon weave with light-catching fiber relief.',
    description: 'Authentic 3M cast vinyl roll featuring a crisp woven carbon grain for superior finger grip and smudge resistance.',
    base_price_cents: 2400,
    swatch_hex: '#14161b',
    accent_hex: '#848b9c',
    pattern_kind: 'carbon',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 92,
    sheen_score: 48,
    shield_score: 100,
  },
  {
    slug: 'forged-carbon',
    code: 'SF-CF03',
    pattern_family: 'carbon-alloy',
    pattern_label: 'Vinyl Roll · Forged Composite',
    name: 'Forged Carbon',
    finish: 'Marbled Matte Composite',
    tagline: 'Chopped aerospace carbon flakes suspended in deep stealth matte.',
    description: 'Irregular marbled composite texture inspired by forged supercar chassis components. Every device wrap has unique flake geometry.',
    base_price_cents: 2900,
    swatch_hex: '#171920',
    accent_hex: '#64748b',
    pattern_kind: 'forged',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 84,
    sheen_score: 54,
    shield_score: 100,
  },
  {
    slug: 'cyberpunk-purple',
    code: 'SF-RL04',
    pattern_family: 'anodized-metal',
    pattern_label: 'Vinyl Roll · Satin Metallic',
    name: 'Cyberpunk Purple',
    finish: 'Anodized Violet Satin',
    tagline: 'Deep metallic ultraviolet cast film with satin studio edge gleam.',
    description: 'Silky anodized violet metal-flake cast vinyl designed to turn understated hardware into a studio centerpiece.',
    base_price_cents: 2700,
    swatch_hex: '#3b1f63',
    accent_hex: '#c084fc',
    pattern_kind: 'purple-satin',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 72,
    sheen_score: 78,
    shield_score: 98,
  },
  {
    slug: 'brushed-titanium',
    code: 'SF-RL05',
    pattern_family: 'carbon-alloy',
    pattern_label: 'Vinyl Roll · Metallic Brushed',
    name: 'Brushed Titanium',
    finish: 'Directional Alloy Satin',
    tagline: 'Horizontal micro-brushed alloy grain built for Apple & Sony aesthetics.',
    description: 'Tactile directional brushed titanium roll engineered to shield aluminum lids and glass rails without adding bulk.',
    base_price_cents: 2600,
    swatch_hex: '#4b515d',
    accent_hex: '#e2e8f0',
    pattern_kind: 'titanium',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 78,
    sheen_score: 72,
    shield_score: 98,
  },
  {
    slug: 'cyber-gold-topo',
    code: 'SF-RL06',
    pattern_family: 'topographic',
    pattern_label: 'Vinyl Roll · Metallic Relief',
    name: 'Cyber Gold Topo',
    finish: 'Gold Foil Contour',
    tagline: 'Obsidian black contours etched with luminous molten gold ridges.',
    description: 'Precision terrain map printed with metallic gold hairline elevations over ultra-dark matte cast vinyl.',
    base_price_cents: 3100,
    swatch_hex: '#141311',
    accent_hex: '#f5b841',
    pattern_kind: 'gold-topo',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 85,
    sheen_score: 64,
    shield_score: 100,
  },
  {
    slug: 'obsidian-pebbled',
    code: 'SF-ML01',
    pattern_family: 'matte-leather',
    pattern_label: 'Vinyl Roll · Velvet & Suede',
    name: 'Alcantara Suede',
    finish: 'Soft-Touch Micro-Suede',
    tagline: 'Charcoal automotive suede texture for warm winter grip and zero glare.',
    description: 'Plush low-profile synthetic suede film engineered for maximum palm comfort and scratch defense.',
    base_price_cents: 2700,
    swatch_hex: '#1d1e23',
    accent_hex: '#94a3b8',
    pattern_kind: 'leather',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 96,
    sheen_score: 14,
    shield_score: 98,
  },
  {
    slug: 'hex-honeycomb',
    code: 'SF-RL08',
    pattern_family: 'carbon-alloy',
    pattern_label: 'Vinyl Roll · 3D Micro-Hex',
    name: 'Hex Honeycomb',
    finish: '3D Tactile Matrix',
    tagline: 'Embossed hex-cell matrix engineered for competitive grip and drop safety.',
    description: 'Micro-raised hexagonal matrix cells catch light from every angle while locking effortlessly into your hand.',
    base_price_cents: 2800,
    swatch_hex: '#14171d',
    accent_hex: '#84cc16',
    pattern_kind: 'hex',
    product_kind: 'vinyl_roll',
    sheet_category: 'roll',
    grip_score: 98,
    sheen_score: 52,
    shield_score: 100,
  },

  // === 18 PRINTED SHEETS (CATEGORIZED BY SHEET TYPE ON OPEN BOARD) ===
  // 1) Embossed Texture
  {
    slug: 'embossed-stealth-topo',
    code: 'SF-EM01',
    pattern_family: 'embossed',
    pattern_label: 'Embossed Texture',
    name: 'Stealth Contour Relief',
    finish: 'Embossed Matte',
    tagline: 'Tone-on-tone debossed contour channels on a full print sheet.',
    description: 'Full-sheet pressed topographic relief print designed to elevate plain matte hardware with architectural texture.',
    base_price_cents: 2700,
    swatch_hex: '#1b1d24',
    accent_hex: '#fbbf24',
    pattern_kind: 'topo',
    product_kind: 'printed_sheet',
    sheet_category: 'embossed',
    grip_score: 88,
    sheen_score: 30,
    shield_score: 99,
  },
  {
    slug: 'embossed-carbon-armor',
    code: 'SF-EM02',
    pattern_family: 'embossed',
    pattern_label: 'Embossed Texture',
    name: 'Embossed Signal Weave',
    finish: 'Embossed Tactical Matte',
    tagline: 'Pressed herringbone carbon cells accented with caution amber lines.',
    description: 'Precision sheet press creating tactile herringbone traction ridges across backplates and PS5 shells.',
    base_price_cents: 2800,
    swatch_hex: '#1a1a1f',
    accent_hex: '#ff5a1f',
    pattern_kind: 'embossed-weave',
    product_kind: 'printed_sheet',
    sheet_category: 'embossed',
    grip_score: 91,
    sheen_score: 38,
    shield_score: 100,
  },
  {
    slug: 'embossed-circuit-grid',
    code: 'SF-EM03',
    pattern_family: 'embossed',
    pattern_label: 'Embossed Texture',
    name: 'Embossed Trace Matrix',
    finish: 'Embossed Satin',
    tagline: 'Raised logic-board traces stamped across slate polymer sheeting.',
    description: 'Physical raised PCB lines you can trace with your thumb while protecting laptops and controllers.',
    base_price_cents: 2900,
    swatch_hex: '#161b22',
    accent_hex: '#f59e0b',
    pattern_kind: 'xray',
    product_kind: 'printed_sheet',
    sheet_category: 'embossed',
    grip_score: 86,
    sheen_score: 42,
    shield_score: 99,
  },

  // 2) 3D Deep Embossed
  {
    slug: '3d-magma-facets',
    code: 'SF-3D01',
    pattern_family: '3d-embossed',
    pattern_label: '3D Deep Embossed',
    name: '3D Magma Poly-Armor',
    finish: '3D Raised Sculpture',
    tagline: 'Deep polygonal 3D ridges split by glowing magma vector channels.',
    description: 'High-relief 3D cured polymer triangles create dramatic depth and cushion everyday desk impacts.',
    base_price_cents: 3300,
    swatch_hex: '#1a1112',
    accent_hex: '#ff5a1f',
    pattern_kind: 'magma',
    product_kind: 'printed_sheet',
    sheet_category: '3d-embossed',
    grip_score: 95,
    sheen_score: 56,
    shield_score: 100,
  },
  {
    slug: '3d-koi-relief',
    code: 'SF-3D02',
    pattern_family: '3d-embossed',
    pattern_label: '3D Deep Embossed',
    name: '3D Wave Scale Relief',
    finish: '3D Sculpted Ink',
    tagline: 'Layered ocean-crest scales sculpted with multi-pass UV depth ink.',
    description: 'Tactile raised wave arcs crafted with triple-pass UV resin droplets that shimmer along ridge edges.',
    base_price_cents: 3400,
    swatch_hex: '#121c26',
    accent_hex: '#fb7185',
    pattern_kind: 'waves-3d',
    product_kind: 'printed_sheet',
    sheet_category: '3d-embossed',
    grip_score: 94,
    sheen_score: 62,
    shield_score: 100,
  },
  {
    slug: '3d-cyber-exo',
    code: 'SF-3D03',
    pattern_family: '3d-embossed',
    pattern_label: '3D Deep Embossed',
    name: '3D Exo-Ribbed Armor',
    finish: '3D Heavy Ribbed',
    tagline: 'Architectural exoskeleton ribs molded for aggressive handheld grip.',
    description: 'Bold industrial 3D ribs engineered for PS5 DualSense controllers, flagship phones, and gaming laptops.',
    base_price_cents: 3400,
    swatch_hex: '#18181b',
    accent_hex: '#a3e635',
    pattern_kind: 'hex',
    product_kind: 'printed_sheet',
    sheet_category: '3d-embossed',
    grip_score: 97,
    sheen_score: 48,
    shield_score: 100,
  },

  // 3) Shine & Glitter
  {
    slug: 'stardust-obsidian',
    code: 'SF-GL01',
    pattern_family: 'shine-glitter',
    pattern_label: 'Shine & Glitter',
    name: 'Stardust Obsidian Glitter',
    finish: 'Sealed Sparkle Gloss',
    tagline: 'Midnight black crystal flake laminated smooth—zero shedding glitter.',
    description: 'Embedded micro-diamond sparkles sealed beneath a silky clear coat so it catches light without rough edges.',
    base_price_cents: 3000,
    swatch_hex: '#14131c',
    accent_hex: '#facc15',
    pattern_kind: 'glitter-dark',
    product_kind: 'printed_sheet',
    sheet_category: 'shine-glitter',
    grip_score: 66,
    sheen_score: 96,
    shield_score: 98,
  },
  {
    slug: 'champagne-shimmer',
    code: 'SF-GL02',
    pattern_family: 'shine-glitter',
    pattern_label: 'Shine & Glitter',
    name: 'Champagne Quartz Shimmer',
    finish: 'Metallic Mica Shine',
    tagline: 'Warm rose-gold mica flecks suspended over brushed champagne film.',
    description: 'Luminous high-shine quartz particles sealed under UV gloss laminate for effortless editorial glam.',
    base_price_cents: 3100,
    swatch_hex: '#3b2e26',
    accent_hex: '#fde047',
    pattern_kind: 'glitter-gold',
    product_kind: 'printed_sheet',
    sheet_category: 'shine-glitter',
    grip_score: 64,
    sheen_score: 98,
    shield_score: 97,
  },
  {
    slug: 'cosmic-cobalt',
    code: 'SF-GL03',
    pattern_family: 'shine-glitter',
    pattern_label: 'Shine & Glitter',
    name: 'Cosmic Cobalt Sparkle',
    finish: 'Galaxy Flake Gloss',
    tagline: 'Deep sapphire glitter nebula encased in optical gloss armor.',
    description: 'Sapphire and cyan metallic flakes layered at dual depths for electric flash under sunlight or RGB LEDs.',
    base_price_cents: 3000,
    swatch_hex: '#0e1b3a',
    accent_hex: '#38bdf8',
    pattern_kind: 'glitter-blue',
    product_kind: 'printed_sheet',
    sheet_category: 'shine-glitter',
    grip_score: 65,
    sheen_score: 97,
    shield_score: 98,
  },

  // 4) Prism Holographic
  {
    slug: 'prism-aurora',
    code: 'SF-PR01',
    pattern_family: 'prism-holo',
    pattern_label: 'Prism Holographic',
    name: 'Prism Aurora Holo',
    finish: 'Diffraction Chrome',
    tagline: 'Liquid rainbow spectrum chrome that reacts to every wrist flick.',
    description: 'Pure diffraction holographic sheet engineered to refract cyan, violet, and solar gold light with zero bubbles.',
    base_price_cents: 3200,
    swatch_hex: '#1c2541',
    accent_hex: '#22d3ee',
    pattern_kind: 'prism',
    product_kind: 'printed_sheet',
    sheet_category: 'prism-holo',
    grip_score: 68,
    sheen_score: 100,
    shield_score: 98,
  },
  {
    slug: 'chameleon-sunset',
    code: 'SF-PR02',
    pattern_family: 'prism-holo',
    pattern_label: 'Prism Holographic',
    name: 'Chameleon Sunset Chrome',
    finish: 'Color-Shift Satin',
    tagline: 'Dichroic magenta-to-amber shift across satin metallic vinyl.',
    description: 'Optical color-shift pigmentation smoothly transitions from coral sunset to deep violet under angled light.',
    base_price_cents: 3200,
    swatch_hex: '#4c1d4b',
    accent_hex: '#fb923c',
    pattern_kind: 'chameleon',
    product_kind: 'printed_sheet',
    sheet_category: 'prism-holo',
    grip_score: 70,
    sheen_score: 94,
    shield_score: 98,
  },
  {
    slug: 'liquid-mercury',
    code: 'SF-PR03',
    pattern_family: 'prism-holo',
    pattern_label: 'Prism Holographic',
    name: 'Liquid Mercury Holo',
    finish: 'Mirror Prism Wave',
    tagline: 'Molten silver chrome ripples sliced by iridescent cyan edge refraction.',
    description: 'Reflective liquid metal sheet artwork combining crisp mirror clarity with rainbow prism edges.',
    base_price_cents: 3300,
    swatch_hex: '#27303f',
    accent_hex: '#67e8f9',
    pattern_kind: 'liquid-holo',
    product_kind: 'printed_sheet',
    sheet_category: 'prism-holo',
    grip_score: 67,
    sheen_score: 99,
    shield_score: 98,
  },

  // 5) Soft-Touch Velvet
  {
    slug: 'botanical-moss',
    code: 'SF-SV01',
    pattern_family: 'soft-velvet',
    pattern_label: 'Soft-Touch Velvet',
    name: 'Botanical Moss Velvet',
    finish: 'Velvet Matte Botanical',
    tagline: 'Soft-touch sage suede sheet printed with pressed fern & floral silhouettes.',
    description: 'Zero-glare suede-coated print sheet combining warm botanical serenity with durable scratch armor.',
    base_price_cents: 2900,
    swatch_hex: '#1c2b24',
    accent_hex: '#6ee7b7',
    pattern_kind: 'botanical',
    product_kind: 'printed_sheet',
    sheet_category: 'soft-velvet',
    grip_score: 93,
    sheen_score: 12,
    shield_score: 98,
  },
  {
    slug: 'espresso-velvet',
    code: 'SF-SV02',
    pattern_family: 'soft-velvet',
    pattern_label: 'Soft-Touch Velvet',
    name: 'Espresso Suede Monolith',
    finish: 'Velvet Soft-Touch',
    tagline: 'Deep roasted espresso suede wrap with tonal stitching detail.',
    description: 'Minimalist warm-brown velvet sheet that removes cold metal shock and feels incredible in palm.',
    base_price_cents: 2700,
    swatch_hex: '#281e1a',
    accent_hex: '#d6a57a',
    pattern_kind: 'leather',
    product_kind: 'printed_sheet',
    sheet_category: 'soft-velvet',
    grip_score: 95,
    sheen_score: 15,
    shield_score: 99,
  },
  {
    slug: 'arctic-mist',
    code: 'SF-SV03',
    pattern_family: 'soft-velvet',
    pattern_label: 'Soft-Touch Velvet',
    name: 'Arctic Mist Alabaster',
    finish: 'Anti-Stain Velvet Matte',
    tagline: 'Clean ceramic alabaster soft-touch coat engineered to resist yellowing.',
    description: 'Fluoro-sealed soft matte white wrap offering silky paper-like grip and instant smudge wipe-off.',
    base_price_cents: 2700,
    swatch_hex: '#d8dee9',
    accent_hex: '#38bdf8',
    pattern_kind: 'matte-solid',
    product_kind: 'printed_sheet',
    sheet_category: 'soft-velvet',
    grip_score: 88,
    sheen_score: 18,
    shield_score: 97,
  },

  // 6) Satin UV Art
  {
    slug: 'neo-shibuya-2088',
    code: 'SF-UV01',
    pattern_family: 'satin-uv',
    pattern_label: 'Satin UV Art',
    name: 'Neo-Shibuya 2088',
    finish: 'Satin HD UV Print',
    tagline: 'Cybernetic rain-slicked alleyways rendered in vivid cyan & neon magenta.',
    description: 'Artist studio edition UV-cured graphic print delivering crisp gallery color without dulling reflections.',
    base_price_cents: 3200,
    swatch_hex: '#101228',
    accent_hex: '#f43f5e',
    pattern_kind: 'cyber-city',
    product_kind: 'printed_sheet',
    sheet_category: 'satin-uv',
    grip_score: 76,
    sheen_score: 58,
    shield_score: 99,
  },
  {
    slug: 'retro-arcade-84',
    code: 'SF-UV02',
    pattern_family: 'satin-uv',
    pattern_label: 'Satin UV Art',
    name: 'Retro Synthwave ’84',
    finish: 'Satin UV Vector',
    tagline: 'Solar synth-horizon grid meets laser-magenta horizon scanlines.',
    description: 'Crisp high-density UV art sheet celebrating classic outrun cassettes and retro computer terminals.',
    base_price_cents: 3100,
    swatch_hex: '#1e1035',
    accent_hex: '#fb7185',
    pattern_kind: 'synthwave',
    product_kind: 'printed_sheet',
    sheet_category: 'satin-uv',
    grip_score: 75,
    sheen_score: 60,
    shield_score: 99,
  },
  {
    slug: 'translucent-circuit',
    code: 'SF-CR01',
    pattern_family: 'satin-uv',
    pattern_label: 'Satin UV Art',
    name: 'Translucent Teardown',
    finish: 'Satin Schematic UV',
    tagline: 'Internal copper coils, silicon die lines & cyan telemetry printed to scale.',
    description: 'High-contrast teardown schematic graphic sheet revealing internal engineering beauty while protecting glass.',
    base_price_cents: 3200,
    swatch_hex: '#111620',
    accent_hex: '#22d3ee',
    pattern_kind: 'circuit',
    product_kind: 'printed_sheet',
    sheet_category: 'satin-uv',
    grip_score: 78,
    sheen_score: 55,
    shield_score: 100,
  },
];

function generateSampleSvg(skin: SkinSeed): string {
  const b = skin.swatch_hex;
  const a = skin.accent_hex;
  let patternSvg = '';

  if (skin.pattern_kind === 'carbon' || skin.pattern_kind === 'damascus' || skin.pattern_kind === 'embossed-weave') {
    patternSvg = `
      <defs>
        <linearGradient id="cbG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#2c313d"/>
          <stop offset="50%" stop-color="#14171f"/>
          <stop offset="100%" stop-color="#232732"/>
        </linearGradient>
        <pattern id="tw" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
          <rect width="14" height="14" fill="${b}"/>
          <rect width="7" height="7" fill="url(#cbG)"/>
          <rect x="7" y="7" width="7" height="7" fill="#2e3442" opacity="0.82"/>
          <line x1="0" y1="0" x2="7" y2="0" stroke="#ffffff" stroke-opacity="0.14" stroke-width="1"/>
        </pattern>
        <radialGradient id="cbV" cx="35%" cy="28%" r="80%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.12"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.45"/>
        </radialGradient>
      </defs>
      <rect width="320" height="320" fill="url(#tw)"/>
      <rect width="320" height="320" fill="url(#cbV)"/>
      ${
        skin.pattern_kind === 'damascus'
          ? `<g fill="none" stroke-linecap="round">
               <path d="M-30 35 Q70 5 155 48 T350 30 M-30 62 Q80 28 168 72 T350 56 M-30 92 Q90 55 180 100 T350 84 M-30 124 Q85 88 175 134 T350 118 M-30 156 Q95 118 190 166 T350 148 M-30 190 Q85 154 185 202 T350 184 M-30 226 Q95 190 195 236 T350 218 M-30 264 Q105 224 205 272 T350 256 M-30 298 Q115 262 215 305 T350 292" stroke="#cbd5e1" stroke-opacity="0.28" stroke-width="1.5"/>
               <path d="M-20 48 Q82 14 168 58 T340 42 M-20 140 Q95 102 185 150 T340 132 M-20 245 Q102 208 202 254 T340 238" stroke="${a}" stroke-opacity="0.72" stroke-width="1.8"/>
             </g>`
          : skin.pattern_kind === 'embossed-weave'
          ? `<path d="M235 12 L308 85 V225 L252 275" fill="none" stroke="${a}" stroke-width="6" stroke-linecap="round"/><path d="M18 220 L74 276 V320" fill="none" stroke="${a}" stroke-opacity="0.8" stroke-width="5" stroke-linecap="round"/>`
          : `<ellipse cx="160" cy="145" rx="110" ry="110" fill="none" stroke="#ffffff" stroke-opacity="0.06" stroke-width="24"/>`
      }
    `;
  } else if (skin.pattern_kind === 'forged') {
    patternSvg = `
      <defs>
        <linearGradient id="fgBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e222b"/><stop offset="100%" stop-color="#0b0c10"/></linearGradient>
      </defs>
      <rect width="320" height="320" fill="url(#fgBg)"/>
      <g opacity="0.9">
        <polygon points="8,16 74,4 98,46 28,68" fill="#323846"/><polygon points="74,4 98,46 58,28" fill="#475569" opacity="0.5"/>
        <polygon points="104,10 182,28 144,88 82,62" fill="#0f1218"/><polygon points="188,12 284,8 310,68 208,84" fill="#3a4254"/>
        <polygon points="22,92 108,78 124,148 42,164" fill="#171a22"/><polygon points="132,94 228,88 254,158 152,178" fill="#434c60"/>
        <polygon points="238,94 316,112 296,184 234,166" fill="#252a36"/><polygon points="12,184 114,174 134,248 34,268" fill="#2d3342"/>
        <polygon points="142,184 238,178 216,258 122,246" fill="#111319"/><polygon points="234,194 316,204 302,298 208,286" fill="#465066"/>
        <polygon points="36,274 162,258 184,316 18,318" fill="#282d38"/><polygon points="168,266 250,248 292,315 186,318" fill="#171a24"/>
      </g>
    `;
  } else if (skin.pattern_kind === 'topo' || skin.pattern_kind === 'topo-tight' || skin.pattern_kind === 'gold-topo') {
    const stroke = skin.pattern_kind === 'gold-topo' ? a : '#94a3b8';
    const op = skin.pattern_kind === 'gold-topo' ? '0.82' : '0.52';
    patternSvg = `
      <defs>
        <radialGradient id="tpG" cx="50%" cy="45%" r="75%"><stop offset="0%" stop-color="${a}" stop-opacity="0.16"/><stop offset="100%" stop-color="${b}"/></radialGradient>
      </defs>
      <rect width="320" height="320" fill="${b}"/><rect width="320" height="320" fill="url(#tpG)"/>
      <g fill="none" stroke="${stroke}" stroke-width="1.6" stroke-opacity="${op}">
        <ellipse cx="165" cy="175" rx="165" ry="118" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="140" ry="96" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="115" ry="76" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="90" ry="56" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="64" ry="38" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="38" ry="22" transform="rotate(-18 165 175)"/>
        <ellipse cx="165" cy="175" rx="16" ry="9" transform="rotate(-18 165 175)"/>
        <circle cx="74" cy="74" r="56"/><circle cx="74" cy="74" r="38"/><circle cx="74" cy="74" r="20"/>
      </g>
      <path d="M-10 295 C95 215, 200 175, 330 58" fill="none" stroke="${a}" stroke-width="3"/>
    `;
  } else if (skin.pattern_kind === 'hex') {
    patternSvg = `
      <defs>
        <pattern id="hx" width="28" height="24" patternUnits="userSpaceOnUse">
          <rect width="28" height="24" fill="${b}"/>
          <polygon points="7,1 21,1 27,12 21,23 7,23 1,12" fill="#232834" stroke="#3b4354" stroke-width="1.4"/>
          <polygon points="9,4 19,4 24,12 19,20 9,20 4,12" fill="#151820" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1"/>
        </pattern>
      </defs>
      <rect width="320" height="320" fill="url(#hx)"/>
      <polygon points="118,108 202,108 236,160 202,212 118,212 84,160" fill="${a}" fill-opacity="0.1" stroke="${a}" stroke-width="2.5"/>
      <polygon points="132,126 188,126 212,160 188,194 132,194 108,160" fill="none" stroke="${a}" stroke-opacity="0.55" stroke-width="1.4"/>
    `;
  } else if (skin.pattern_kind === 'circuit' || skin.pattern_kind === 'xray') {
    patternSvg = `
      <defs>
        <pattern id="gr" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" fill="none" stroke="${a}" stroke-opacity="0.18" stroke-width="1"/>
        </pattern>
        <radialGradient id="crG" cx="50%" cy="62%" r="48%"><stop offset="0%" stop-color="${a}" stop-opacity="0.28"/><stop offset="100%" stop-color="transparent"/></radialGradient>
      </defs>
      <rect width="320" height="320" fill="${b}"/><rect width="320" height="320" fill="url(#gr)"/><rect width="320" height="320" fill="url(#crG)"/>
      <rect x="40" y="34" width="64" height="58" rx="6" fill="#182234" stroke="${a}" stroke-width="1.5"/>
      <rect x="116" y="40" width="96" height="72" rx="8" fill="#121a28" stroke="${a}" stroke-width="2"/>
      <rect x="134" y="56" width="60" height="40" rx="4" fill="#1e293b" stroke="#f59e0b" stroke-width="1.5"/>
      <circle cx="164" cy="212" r="56" fill="none" stroke="#f59e0b" stroke-opacity="0.82" stroke-width="9" stroke-dasharray="6 3"/>
      <circle cx="164" cy="212" r="42" fill="none" stroke="${a}" stroke-width="3"/>
      <path d="M22 70 H116 M212 72 H284 V212 H222 M44 128 H94 V270 H164" fill="none" stroke="${a}" stroke-width="2"/>
      <rect x="228" y="232" width="62" height="56" rx="6" fill="#182234" stroke="${a}" stroke-width="1.5"/>
    `;
  } else if (skin.pattern_kind === 'titanium' || skin.pattern_kind === 'purple-satin') {
    patternSvg = `
      <defs>
        <linearGradient id="mt" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${b}"/><stop offset="35%" stop-color="${a}" stop-opacity="0.58"/>
          <stop offset="52%" stop-color="#ffffff" stop-opacity="0.24"/><stop offset="72%" stop-color="${a}" stop-opacity="0.45"/><stop offset="100%" stop-color="${b}"/>
        </linearGradient>
        <pattern id="tg" width="4" height="40" patternUnits="userSpaceOnUse">
          <line x1="1" y1="0" x2="1" y2="40" stroke="#ffffff" stroke-opacity="0.1"/>
          <line x1="3" y1="0" x2="3" y2="40" stroke="#000000" stroke-opacity="0.22"/>
        </pattern>
      </defs>
      <rect width="320" height="320" fill="url(#mt)"/><rect width="320" height="320" fill="url(#tg)"/>
      <rect x="14" y="14" width="292" height="292" rx="18" fill="none" stroke="${a}" stroke-opacity="0.55" stroke-width="2"/>
    `;
  } else if (skin.pattern_kind === 'leather') {
    patternSvg = `
      <defs>
        <pattern id="lt" width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill="${b}"/>
          <circle cx="4" cy="4" r="2.8" fill="#ffffff" opacity="0.06"/>
          <circle cx="9" cy="8" r="3" fill="#000000" opacity="0.32"/>
        </pattern>
      </defs>
      <rect width="320" height="320" fill="url(#lt)"/>
      <rect x="14" y="14" width="292" height="292" rx="20" fill="none" stroke="${a}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="6 4"/>
    `;
  } else if (skin.pattern_kind === 'magma') {
    patternSvg = `
      <defs>
        <linearGradient id="mgG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff8a00"/><stop offset="50%" stop-color="${a}"/><stop offset="100%" stop-color="#dc2626"/></linearGradient>
      </defs>
      <rect width="320" height="320" fill="#180e10"/>
      <polygon points="0,30 165,135 65,305 0,255" fill="#2a1618"/><polygon points="320,18 175,142 320,248" fill="#221215"/>
      <polygon points="10,0 295,0 165,126" fill="#1c1114"/><polygon points="80,315 170,152 315,260 285,320" fill="#2d171a"/>
      <path d="M0 32 L168 138 L320 245 M168 138 L68 310 M292 0 L168 138" fill="none" stroke="url(#mgG)" stroke-width="7" stroke-linecap="round"/>
      <path d="M0 32 L168 138 L320 245 M168 138 L68 310 M292 0 L168 138" fill="none" stroke="#fef08a" stroke-width="2" stroke-linecap="round"/>
    `;
  } else if (skin.pattern_kind === 'waves-3d') {
    patternSvg = `
      <defs>
        <linearGradient id="wvG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${a}"/><stop offset="100%" stop-color="#6366f1"/></linearGradient>
      </defs>
      <rect width="320" height="320" fill="${b}"/>
      <path d="M0 90 Q80 35 160 90 T320 90 V320 H0 Z" fill="#1d2b44"/>
      <path d="M0 145 Q80 90 160 145 T320 145 V320 H0 Z" fill="#243554"/>
      <path d="M0 200 Q80 145 160 200 T320 200 V320 H0 Z" fill="#2b3f66"/>
      <path d="M0 255 Q80 200 160 255 T320 255 V320 H0 Z" fill="#182238"/>
      <g fill="none" stroke="url(#wvG)" stroke-width="3.5">
        <path d="M0 90 Q80 35 160 90 T320 90"/><path d="M0 145 Q80 90 160 145 T320 145"/><path d="M0 200 Q80 145 160 200 T320 200"/><path d="M0 255 Q80 200 160 255 T320 255"/>
      </g>
    `;
  } else if (skin.pattern_kind.startsWith('glitter-')) {
    patternSvg = `
      <defs>
        <radialGradient id="glBg" cx="35%" cy="30%" r="85%"><stop offset="0%" stop-color="${a}" stop-opacity="0.34"/><stop offset="100%" stop-color="${b}"/></radialGradient>
        <pattern id="gl" width="36" height="36" patternUnits="userSpaceOnUse">
          <circle cx="7" cy="8" r="1.8" fill="${a}" opacity="0.95"/><circle cx="21" cy="14" r="1.4" fill="#ffffff" opacity="0.85"/>
          <circle cx="29" cy="26" r="2" fill="${a}" opacity="0.9"/><circle cx="12" cy="28" r="1.3" fill="#ffffff" opacity="0.72"/>
          <polygon points="24,4 25.5,9 30.5,10.5 25.5,12 24,17 22.5,12 17.5,10.5 22.5,9" fill="#ffffff" opacity="0.9"/>
        </pattern>
      </defs>
      <rect width="320" height="320" fill="${b}"/><rect width="320" height="320" fill="url(#glBg)"/><rect width="320" height="320" fill="url(#gl)"/>
    `;
  } else if (skin.pattern_kind === 'prism' || skin.pattern_kind === 'chameleon' || skin.pattern_kind === 'liquid-holo') {
    patternSvg = `
      <defs>
        <linearGradient id="pr" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#06b6d4"/><stop offset="28%" stop-color="#8b5cf6"/>
          <stop offset="56%" stop-color="#ec4899"/><stop offset="82%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#22d3ee"/>
        </linearGradient>
      </defs>
      <rect width="320" height="320" fill="url(#pr)"/>
      <path d="M-20 75 C85 15, 200 140, 340 55" fill="none" stroke="#ffffff" stroke-opacity="0.68" stroke-width="10"/>
      <path d="M-20 175 C105 110, 215 240, 340 155" fill="none" stroke="#ffffff" stroke-opacity="0.48" stroke-width="6"/>
      <path d="M-20 265 C120 205, 230 300, 340 235" fill="none" stroke="#ffffff" stroke-opacity="0.58" stroke-width="8"/>
    `;
  } else if (skin.pattern_kind === 'botanical') {
    patternSvg = `
      <defs><radialGradient id="btG" cx="65%" cy="25%" r="80%"><stop offset="0%" stop-color="${a}" stop-opacity="0.28"/><stop offset="100%" stop-color="${b}"/></radialGradient></defs>
      <rect width="320" height="320" fill="${b}"/><rect width="320" height="320" fill="url(#btG)"/>
      <g fill="${a}" fill-opacity="0.45" stroke="${a}" stroke-width="2">
        <path d="M55 315 C78 205, 130 120, 195 30" fill="none" stroke-width="3"/>
        <ellipse cx="102" cy="200" rx="38" ry="14" transform="rotate(-35 102 200)"/><ellipse cx="152" cy="150" rx="34" ry="13" transform="rotate(32 152 150)"/>
        <ellipse cx="136" cy="94" rx="28" ry="11" transform="rotate(-32 136 94)"/><ellipse cx="222" cy="215" rx="36" ry="14" transform="rotate(-52 222 215)"/>
        <circle cx="235" cy="82" r="14" fill="#fde047" fill-opacity="0.8" stroke="#fff" stroke-width="1.5"/>
        <circle cx="88" cy="128" r="10" fill="#fb7185" fill-opacity="0.82" stroke="#fff" stroke-width="1"/>
      </g>
    `;
  } else if (skin.pattern_kind === 'cyber-city' || skin.pattern_kind === 'synthwave') {
    patternSvg = `
      <defs>
        <linearGradient id="cy" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0b1026"/><stop offset="60%" stop-color="#4c1d95"/><stop offset="100%" stop-color="${a}"/></linearGradient>
      </defs>
      <rect width="320" height="320" fill="url(#cy)"/>
      <circle cx="160" cy="118" r="64" fill="#fde047"/><rect x="90" y="138" width="140" height="6" fill="#4c1d95"/><rect x="90" y="152" width="140" height="8" fill="#4c1d95"/>
      <rect x="26" y="128" width="44" height="122" fill="#090d1f" stroke="#22d3ee" stroke-width="1.5"/>
      <rect x="82" y="92" width="48" height="158" fill="#0f172a" stroke="${a}" stroke-width="1.8"/>
      <rect x="190" y="102" width="50" height="148" fill="#090d1f" stroke="#22d3ee" stroke-width="1.8"/>
      <rect x="250" y="136" width="44" height="114" fill="#0f172a" stroke="${a}" stroke-width="1.5"/>
      <rect x="94" y="108" width="8" height="10" fill="#22d3ee"/><rect x="110" y="108" width="8" height="10" fill="#f43f5e"/>
      <rect x="204" y="122" width="10" height="12" fill="#fde047"/><rect x="220" y="122" width="10" height="12" fill="#22d3ee"/>
      <path d="M0 250 H320 M0 272 H320 M0 296 H320 M55 250 L0 320 M160 250 V320 M265 250 L320 320" stroke="#22d3ee" stroke-width="1.8" stroke-opacity="0.85"/>
    `;
  } else {
    patternSvg = `
      <defs><linearGradient id="stG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="${b}"/></linearGradient></defs>
      <rect width="320" height="320" fill="url(#stG)"/>
      <rect x="18" y="18" width="284" height="284" rx="18" fill="none" stroke="${a}" stroke-opacity="0.55" stroke-width="2"/>
    `;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">${patternSvg}</svg>`;
}

function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function seedDatabase(db: DatabaseSync, config: AppConfig, options: { reset?: boolean } = {}): void {
  const now = new Date().toISOString();

  if (options.reset) {
    db.exec(`
      DELETE FROM variants;
      DELETE FROM skins;
      DELETE FROM devices;
      DELETE FROM scenes;
      DELETE FROM asset_grants;
      DELETE FROM store_settings;
    `);
  }

  const samplesDir = path.join(ROOT_DIR, 'public', 'assets', 'samples');
  fs.mkdirSync(samplesDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  fs.mkdirSync(config.backupsDir, { recursive: true });
  fs.mkdirSync(config.feedsDir, { recursive: true });

  // Ensure store_settings defaults exist
  const upsertSetting = db.prepare(
    'INSERT OR IGNORE INTO store_settings (key, value, updated_at) VALUES (?, ?, ?)',
  );
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    upsertSetting.run(k, v, now);
  }

  // Upsert devices (and mark removed legacy categories inactive cleanly)
  db.exec(`UPDATE devices SET active = 0 WHERE category_id IN ('chargers', 'cameras') OR slug NOT IN (${DEVICE_SEEDS.map(() => '?').join(',')})`);
  const markActiveSlugs = db.prepare(`UPDATE devices SET active = 1 WHERE slug = ?`);
  void markActiveSlugs;

  const insertDevice = db.prepare(`
    INSERT INTO devices (slug, category_id, category_label, name, short_name, mockup_type, dimensions, coverage_note, sort_order, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(slug) DO UPDATE SET
      category_id = excluded.category_id,
      category_label = excluded.category_label,
      name = excluded.name,
      short_name = excluded.short_name,
      mockup_type = excluded.mockup_type,
      dimensions = excluded.dimensions,
      coverage_note = excluded.coverage_note,
      sort_order = excluded.sort_order,
      active = 1
  `);

  DEVICE_SEEDS.forEach((d, idx) => {
    insertDevice.run(
      d.slug,
      d.category_id,
      d.category_label,
      d.name,
      d.short_name,
      d.mockup_type,
      d.dimensions,
      d.coverage_note,
      idx + 1,
    );
  });

  // Upsert skins & generate verified sample SVG files
  const insertSkin = db.prepare(`
    INSERT INTO skins (slug, code, pattern_family, pattern_label, name, finish, tagline, description, base_price_cents, swatch_hex, accent_hex, pattern_kind, product_kind, sheet_category, grip_score, sheen_score, shield_score, sample_image_url, design_image_url, active, featured, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      code = excluded.code,
      pattern_family = excluded.pattern_family,
      pattern_label = excluded.pattern_label,
      name = excluded.name,
      finish = excluded.finish,
      tagline = excluded.tagline,
      description = excluded.description,
      base_price_cents = excluded.base_price_cents,
      swatch_hex = excluded.swatch_hex,
      accent_hex = excluded.accent_hex,
      pattern_kind = excluded.pattern_kind,
      product_kind = excluded.product_kind,
      sheet_category = excluded.sheet_category,
      grip_score = excluded.grip_score,
      sheen_score = excluded.sheen_score,
      shield_score = excluded.shield_score,
      sample_image_url = excluded.sample_image_url,
      sort_order = excluded.sort_order,
      updated_at = excluded.updated_at
  `);

  const upsertGrant = db.prepare(`
    INSERT INTO asset_grants (asset_path, source, license, commercial_use, attribution, sha256, approved, created_at)
    VALUES (?, ?, ?, 1, ?, ?, 1, ?)
    ON CONFLICT(asset_path) DO UPDATE SET
      sha256 = excluded.sha256,
      approved = 1,
      commercial_use = 1
  `);

  SKIN_SEEDS.forEach((s, idx) => {
    const svgRel = `/assets/samples/${s.slug}.svg`;
    const svgAbs = path.join(samplesDir, `${s.slug}.svg`);
    fs.writeFileSync(svgAbs, generateSampleSvg(s), 'utf8');
    upsertGrant.run(
      svgRel,
      'SkinForge Procedural Vector Generator (Original)',
      'First-Party Owned Artwork',
      'SkinForge Studio Internal',
      sha256File(svgAbs),
      now,
    );

    insertSkin.run(
      s.slug,
      s.code,
      s.pattern_family,
      s.pattern_label,
      s.name,
      s.finish,
      s.tagline,
      s.description,
      s.base_price_cents,
      s.swatch_hex,
      s.accent_hex,
      s.pattern_kind,
      s.product_kind,
      s.sheet_category,
      s.grip_score,
      s.sheen_score,
      s.shield_score,
      svgRel,
      null,
      idx + 1,
      now,
      now,
    );
  });

  // Register bundled editorial & protection JPEG assets in asset_grants
  const bundledImages = [
    { rel: '/images/editorial-phone.jpg', attr: 'SkinForge Editorial Shoot (Phone Carbon)' },
    { rel: '/images/editorial-phone-alt.jpg', attr: 'SkinForge Editorial Shoot (Phone Alt)' },
    { rel: '/images/editorial-laptop.jpg', attr: 'SkinForge Editorial Shoot (MacBook Topographic)' },
    { rel: '/images/editorial-accessories.jpg', attr: 'SkinForge Editorial Shoot (Chargers & Carry)' },
    { rel: '/images/editorial-camera.jpg', attr: 'SkinForge Editorial Shoot (Mirrorless Camera)' },
    { rel: '/images/editorial-playstation.jpg', attr: 'SkinForge Editorial Shoot (PS5 & DualSense)' },
    { rel: '/images/protection-scratch-dust.jpg', attr: 'SkinForge Macro Armor Test (Scratch & Dust)' },
    { rel: '/images/protection-clean-peeloff.jpg', attr: 'SkinForge Macro Peel Test (Zero-Residue Resale)' },
  ];

  for (const item of bundledImages) {
    const abs = path.join(ROOT_DIR, 'public', item.rel.replace(/^\//, ''));
    if (fs.existsSync(abs)) {
      upsertGrant.run(
        item.rel,
        'Generated Studio Editorial Asset (Nano Banana)',
        'Original Generated Project Asset — Approved Commercial Preview',
        item.attr,
        sha256File(abs),
        now,
      );
    }
  }

  // Generate variants across all skins x devices (respecting revoked_skus)
  const skinRows = db.prepare('SELECT id, slug, code, base_price_cents FROM skins').all() as {
    id: number;
    slug: string;
    code: string;
    base_price_cents: number;
  }[];
  const deviceRows = db.prepare('SELECT id, slug, coverage_note FROM devices').all() as {
    id: number;
    slug: string;
    coverage_note: string;
  }[];

  const insertVariant = db.prepare(`
    INSERT OR IGNORE INTO variants (sku, skin_id, device_id, coverage, price_cents, stock, active, hold_reason, hold_until, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, NULL, NULL, ?)
  `);

  const feedSnapshot: { sku: string; price_cents: number; stock: number; active: boolean }[] = [];

  for (const sk of skinRows) {
    for (const dev of deviceRows) {
      const seedDev = DEVICE_SEEDS.find((d) => d.slug === dev.slug);
      const priceCents = Math.max(1400, sk.base_price_cents + (seedDev?.price_delta_cents ?? 0));
      const shortDev = dev.slug.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const sku = `${sk.code}-${shortDev}`;
      const stock = 24;
      insertVariant.run(sku, sk.id, dev.id, dev.coverage_note, priceCents, stock, now);
      feedSnapshot.push({ sku, price_cents: priceCents, stock, active: true });
    }
  }

  // Write initial supplier snapshot feed
  fs.writeFileSync(
    path.join(config.feedsDir, 'supplier-snapshot.json'),
    JSON.stringify({ generatedAt: now, items: feedSnapshot }, null, 2),
    'utf8',
  );

  // Seed default homepage editorial scenes if empty
  const sceneCount = (db.prepare('SELECT COUNT(*) AS c FROM scenes').get() as { c: number }).c;
  if (sceneCount === 0) {
    const insertScene = db.prepare(
      'INSERT INTO scenes (title, caption, category_id, media_url, media_type, active, sort_order, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    );
    const defaultScenes = [
      { title: 'Phone Skins · Damascus Topo', caption: 'iPhone 16 Pro wrapped in architectural matte Damascus vinyl', cat: 'phones', url: '/images/editorial-phone.jpg' },
      { title: 'Laptop Skins · Topographic Slate', caption: 'MacBook Pro 14" wrapped in laser-etched topographic matte', cat: 'laptops', url: '/images/editorial-laptop.jpg' },
      { title: 'PS5 Skins · Forged Carbon Armor', caption: 'PS5 Console & DualSense wrapped for heat-safe grip', cat: 'ps5', url: '/images/editorial-playstation.jpg' },
    ];
    defaultScenes.forEach((sc, idx) => {
      insertScene.run(sc.title, sc.caption, sc.cat, sc.url, 'image', idx + 1, now);
    });
  }

  // Ensure owner account exists
  const existingOwner = db
    .prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1")
    .get() as { id: number } | undefined;
  if (!existingOwner) {
    db.prepare(
      'INSERT INTO users (email, name, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    ).run(
      config.defaultOwnerEmail.toLowerCase(),
      'Store Owner',
      hashPassword(config.defaultOwnerPassword),
      'owner',
      now,
    );
  }

  // Seed demo customer, order & claim ONLY when demoFixtures enabled
  if (config.demoFixtures) {
    const demoCust = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get('alex@example.com') as { id: number } | undefined;
    let custId = demoCust?.id;
    if (!custId) {
      const res = db
        .prepare(
          'INSERT INTO users (email, name, password_hash, role, must_change_password, created_at) VALUES (?, ?, ?, ?, 0, ?)',
        )
        .run('alex@example.com', 'Alex Mercer', hashPassword('customer-demo-local'), 'customer', now);
      custId = Number(res.lastInsertRowid);
    }

    const orderExists = db.prepare('SELECT id FROM preview_orders LIMIT 1').get();
    if (!orderExists) {
      const sampleOrderItems = [
        {
          sku: 'SF-CF01-IPHONE16PRO',
          skinName: 'Damascus Orange Grid',
          skinSlug: 'damascus-orange-grid',
          deviceName: 'iPhone 16 Pro',
          coverage: 'Full rear backplate + precision camera plateau ring',
          qty: 1,
          price_cents: 2900,
        },
      ];
      db.prepare(`
        INSERT INTO preview_orders (order_code, user_id, customer_name, customer_email, shipping_address, city, postal_code, items_json, subtotal_cents, shipping_cents, total_cents, status, courier_name, tracking_id, tracking_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Shipped', 'UPS Ground', '1Z999AA10123456784', 'https://www.ups.com/track?tracknum=1Z999AA10123456784', ?, ?)
      `).run(
        'ORD-SF-1001',
        custId,
        'Alex Mercer',
        'alex@example.com',
        '420 Mercer St',
        'New York',
        '10013',
        JSON.stringify(sampleOrderItems),
        2900,
        0,
        2900,
        now,
        now,
      );
    }

    const claimExists = db.prepare('SELECT id FROM claims LIMIT 1').get();
    if (!claimExists) {
      db.prepare(`
        INSERT INTO claims (claim_code, user_id, order_code, sku, customer_name, customer_email, claim_type, message, status, owner_reply, replacement_tracking_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'In Review', ?, ?, ?, ?)
      `).run(
        'CLM-SF-2001',
        custId,
        'ORD-SF-1001',
        'SF-CF01-IPHONE16PRO',
        'Alex Mercer',
        'alex@example.com',
        'Fit Question',
        'Confirming whether the camera ring wrap fits smoothly alongside an ultra-thin magnetic stand.',
        'Yes! Our 0.15mm cast film sits flush inside the plateau tolerance and clears MagSafe rings cleanly.',
        '',
        now,
        now,
      );
    }
  }
}
