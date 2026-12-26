import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  disableForeignKeys?: boolean;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_commercial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS devices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        category_id TEXT NOT NULL CHECK(category_id IN ('phones','macbooks','chargers','cameras','playstation')),
        category_label TEXT NOT NULL,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        mockup_type TEXT NOT NULL CHECK(mockup_type IN ('phone','laptop','charger','camera','playstation')),
        dimensions TEXT NOT NULL,
        coverage_note TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_devices_cat_active ON devices(category_id, active, sort_order);

      CREATE TABLE IF NOT EXISTS skins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        code TEXT NOT NULL,
        pattern_family TEXT NOT NULL,
        pattern_label TEXT NOT NULL,
        name TEXT NOT NULL,
        finish TEXT NOT NULL,
        tagline TEXT NOT NULL,
        description TEXT NOT NULL,
        base_price_cents INTEGER NOT NULL CHECK(base_price_cents > 0),
        swatch_hex TEXT NOT NULL,
        accent_hex TEXT NOT NULL,
        pattern_kind TEXT NOT NULL,
        sample_image_url TEXT NOT NULL,
        design_image_url TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        featured INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_skins_active_sort ON skins(active, sort_order);
      CREATE INDEX IF NOT EXISTS idx_skins_pattern ON skins(pattern_family, active);

      CREATE TABLE IF NOT EXISTS variants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sku TEXT NOT NULL UNIQUE,
        skin_id INTEGER NOT NULL REFERENCES skins(id) ON DELETE CASCADE,
        device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        coverage TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK(price_cents > 0),
        stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
        active INTEGER NOT NULL DEFAULT 1,
        hold_reason TEXT,
        hold_until TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(skin_id, device_id)
      );
      CREATE INDEX IF NOT EXISTS idx_variants_skin ON variants(skin_id, active);
      CREATE INDEX IF NOT EXISTS idx_variants_device ON variants(device_id, active);
      CREATE INDEX IF NOT EXISTS idx_variants_hold ON variants(hold_reason, active);

      CREATE TABLE IF NOT EXISTS scenes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        caption TEXT NOT NULL,
        category_id TEXT NOT NULL,
        media_url TEXT NOT NULL,
        media_type TEXT NOT NULL CHECK(media_type IN ('image','video')),
        active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_scenes_active ON scenes(active, sort_order);

      CREATE TABLE IF NOT EXISTS asset_grants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_path TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL,
        license TEXT NOT NULL,
        commercial_use INTEGER NOT NULL DEFAULT 0,
        attribution TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        approved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('running','complete','quarantined','failed')),
        started_at TEXT NOT NULL,
        attempted_at TEXT NOT NULL,
        completed_at TEXT,
        items_seen INTEGER NOT NULL DEFAULT 0,
        items_updated INTEGER NOT NULL DEFAULT 0,
        missing_pct REAL NOT NULL DEFAULT 0,
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sync_runs_source ON sync_runs(source_name, id DESC);

      CREATE TABLE IF NOT EXISTS sync_locks (
        source_name TEXT PRIMARY KEY,
        locked_until TEXT NOT NULL,
        owner_token TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS revoked_skus (
        sku TEXT PRIMARY KEY,
        reason TEXT NOT NULL,
        revoked_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS store_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('customer','owner')) DEFAULT 'customer',
        must_change_password INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS preview_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_code TEXT NOT NULL UNIQUE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        shipping_address TEXT NOT NULL,
        city TEXT NOT NULL,
        postal_code TEXT NOT NULL,
        items_json TEXT NOT NULL,
        subtotal_cents INTEGER NOT NULL,
        shipping_cents INTEGER NOT NULL,
        total_cents INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('Pending','Packed','Shipped','Delivered','Cancelled')) DEFAULT 'Pending',
        courier_name TEXT DEFAULT '',
        tracking_id TEXT DEFAULT '',
        tracking_url TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_orders_user ON preview_orders(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_orders_email ON preview_orders(customer_email, order_code);

      CREATE TABLE IF NOT EXISTS claims (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        claim_code TEXT NOT NULL UNIQUE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        order_code TEXT DEFAULT '',
        sku TEXT DEFAULT '',
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        claim_type TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('New','In Review','Replacement Sent','Resolved','Closed')) DEFAULT 'New',
        owner_reply TEXT DEFAULT '',
        replacement_tracking_id TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_claims_user ON claims(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

      CREATE TABLE IF NOT EXISTS indexing_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        url TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('URL_UPDATED','URL_DELETED')),
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'admin_cms_extensions_non_destructive',
    sql: `
      ALTER TABLE devices ADD COLUMN brand TEXT NOT NULL DEFAULT '';
      ALTER TABLE skins ADD COLUMN held INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE skins ADD COLUMN hold_reason TEXT DEFAULT '';
      ALTER TABLE skins ADD COLUMN benefits_summary TEXT NOT NULL DEFAULT '0.15mm scratch & dust armor · residue-free peel';
      ALTER TABLE skins ADD COLUMN material_spec TEXT NOT NULL DEFAULT '3M Cast Architectural Vinyl';
      ALTER TABLE preview_orders ADD COLUMN note_redacted TEXT NOT NULL DEFAULT '';
      CREATE INDEX IF NOT EXISTS idx_orders_status ON preview_orders(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status, created_at DESC);
    `,
  },
  {
    version: 3,
    name: 'three_category_rolls_and_sheet_board',
    disableForeignKeys: true,
    sql: `
      CREATE TABLE devices_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        category_id TEXT NOT NULL CHECK(category_id IN ('phones','laptops','ps5','macbooks','chargers','cameras','playstation')),
        category_label TEXT NOT NULL,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        mockup_type TEXT NOT NULL CHECK(mockup_type IN ('phone','laptop','charger','camera','playstation','ps5')),
        dimensions TEXT NOT NULL,
        coverage_note TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        brand TEXT NOT NULL DEFAULT ''
      );
      INSERT INTO devices_new (id, slug, category_id, category_label, name, short_name, mockup_type, dimensions, coverage_note, sort_order, active, brand)
      SELECT id, slug, category_id, category_label, name, short_name, mockup_type, dimensions, coverage_note, sort_order, active, brand FROM devices;
      DROP TABLE devices;
      ALTER TABLE devices_new RENAME TO devices;
      CREATE INDEX IF NOT EXISTS idx_devices_cat_active ON devices(category_id, active, sort_order);

      UPDATE devices SET category_id = 'laptops', category_label = 'Laptops' WHERE category_id = 'macbooks';
      UPDATE devices SET category_id = 'ps5', category_label = 'PS5' WHERE category_id = 'playstation';
      UPDATE devices SET active = 0 WHERE category_id IN ('chargers', 'cameras');

      ALTER TABLE skins ADD COLUMN product_kind TEXT NOT NULL DEFAULT 'vinyl_roll' CHECK(product_kind IN ('vinyl_roll','printed_sheet'));
      ALTER TABLE skins ADD COLUMN sheet_category TEXT NOT NULL DEFAULT '';
      ALTER TABLE skins ADD COLUMN grip_score INTEGER NOT NULL DEFAULT 78;
      ALTER TABLE skins ADD COLUMN sheen_score INTEGER NOT NULL DEFAULT 42;
      ALTER TABLE skins ADD COLUMN shield_score INTEGER NOT NULL DEFAULT 98;
      CREATE INDEX IF NOT EXISTS idx_skins_kind_cat ON skins(product_kind, sheet_category, active, sort_order);
    `,
  },
];

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  runMigrations(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map(
      (r) => r.version,
    ),
  );

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    if (m.disableForeignKeys) {
      db.exec('PRAGMA foreign_keys = OFF;');
    }
    db.exec('BEGIN;');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        new Date().toISOString(),
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      if (m.disableForeignKeys) {
        db.exec('PRAGMA foreign_keys = ON;');
      }
    }
  }
}

export function logAudit(
  db: DatabaseSync,
  actor: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown> = {},
): void {
  db.prepare(
    'INSERT INTO audit_log (actor, action, target_type, target_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(actor, action, targetType, targetId, JSON.stringify(details), new Date().toISOString());
}
