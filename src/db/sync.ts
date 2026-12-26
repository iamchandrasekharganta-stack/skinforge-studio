import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backup, type DatabaseSync } from 'node:sqlite';
import { openDatabase, logAudit } from './schema.ts';
import { safeFetchWithRedirectGuard } from '../utils/security.ts';

export interface Clock {
  nowMs(): number;
}

export const SystemClock: Clock = {
  nowMs: () => Date.now(),
};

export function formatUtcAndLocal(ms: number, timeZone: string): { utc: string; local: string } {
  const d = new Date(ms);
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(d);
  return { utc: d.toISOString(), local };
}

export interface SupplierFeedItem {
  sku?: unknown;
  price_cents?: unknown;
  stock?: unknown;
  active?: unknown;
}

export interface SyncOptions {
  sourceName?: string;
  feedPath?: string;
  feedUrl?: string;
  items?: SupplierFeedItem[];
  dryRun?: boolean;
  clock?: Clock;
  leaseSeconds?: number;
  maxPages?: number;
  maxBytes?: number;
  maxDurationMs?: number;
  catchUpIntervalMs?: number;
}

export interface SyncResult {
  status: 'complete' | 'quarantined' | 'failed' | 'locked';
  dryRun: boolean;
  itemsSeen: number;
  itemsUpdated: number;
  rejectedItems: number;
  missingPct: number;
  skippedRevokedOrHeld: number;
  catchUpRequired: boolean;
  message: string;
}

export async function runCatalogSync(db: DatabaseSync, options: SyncOptions = {}): Promise<SyncResult> {
  const clock = options.clock ?? SystemClock;
  const sourceName = options.sourceName || 'supplier-snapshot';
  const leaseSec = options.leaseSeconds ?? 120;
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const maxDurationMs = options.maxDurationMs ?? 15000;
  const dryRun = Boolean(options.dryRun);
  const nowMs = clock.nowMs();
  const nowIso = new Date(nowMs).toISOString();

  // Check if downtime exceeded interval (catch-up flag)
  const lastCompleteRow = db
    .prepare(
      "SELECT completed_at FROM sync_runs WHERE source_name = ? AND status = 'complete' ORDER BY id DESC LIMIT 1",
    )
    .get(sourceName) as { completed_at: string | null } | undefined;
  const catchUpInterval = options.catchUpIntervalMs ?? 6 * 3600 * 1000;
  const catchUpRequired = Boolean(
    lastCompleteRow?.completed_at && nowMs - Date.parse(lastCompleteRow.completed_at) > catchUpInterval,
  );

  // Acquire per-source lease lock
  const lockToken = crypto.randomBytes(8).toString('hex');
  const existingLock = db
    .prepare('SELECT locked_until FROM sync_locks WHERE source_name = ?')
    .get(sourceName) as { locked_until: string } | undefined;

  if (existingLock && Date.parse(existingLock.locked_until) > nowMs) {
    return {
      status: 'locked',
      dryRun,
      itemsSeen: 0,
      itemsUpdated: 0,
      rejectedItems: 0,
      missingPct: 0,
      skippedRevokedOrHeld: 0,
      catchUpRequired,
      message: `Sync locked for ${sourceName} until ${existingLock.locked_until}`,
    };
  }

  const leaseUntil = new Date(nowMs + leaseSec * 1000).toISOString();
  db.prepare(
    'INSERT INTO sync_locks (source_name, locked_until, owner_token) VALUES (?, ?, ?) ON CONFLICT(source_name) DO UPDATE SET locked_until = excluded.locked_until, owner_token = excluded.owner_token',
  ).run(sourceName, leaseUntil, lockToken);

  const runInsert = db
    .prepare(
      "INSERT INTO sync_runs (source_name, status, started_at, attempted_at, items_seen, items_updated, missing_pct) VALUES (?, 'running', ?, ?, 0, 0, 0)",
    )
    .run(sourceName, nowIso, nowIso);
  const runId = Number(runInsert.lastInsertRowid);

  try {
    let rawItems: SupplierFeedItem[] = [];

    if (options.items) {
      rawItems = options.items;
    } else if (options.feedUrl) {
      let attempt = 0;
      let respBody: Buffer | null = null;
      while (attempt < 3) {
        if (clock.nowMs() - nowMs > maxDurationMs) {
          throw new Error('Sync exceeded max duration budget');
        }
        const res = await safeFetchWithRedirectGuard(options.feedUrl, {
          maxBytes,
          timeoutMs: 5000,
          requireHttps: true,
        });
        if (res.status === 429 || res.status === 503) {
          attempt += 1;
          if (attempt >= 3) {
            throw new Error(`Feed returned HTTP ${res.status} after max retries`);
          }
          const retryAfter = Number(res.headers.get('retry-after') || '1');
          const waitMs = Math.min(2000, Math.max(50, (Number.isFinite(retryAfter) ? retryAfter : 1) * 100));
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`Feed HTTP status ${res.status}`);
        }
        respBody = res.body;
        break;
      }
      const parsed = JSON.parse((respBody || Buffer.from('{}')).toString('utf8')) as {
        items?: SupplierFeedItem[];
      };
      rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    } else if (options.feedPath) {
      const stat = fs.statSync(options.feedPath);
      if (stat.size > maxBytes) {
        throw new Error(`Feed file exceeds ${maxBytes} bytes`);
      }
      const parsed = JSON.parse(fs.readFileSync(options.feedPath, 'utf8')) as {
        items?: SupplierFeedItem[];
      };
      rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    } else {
      throw new Error('No feed source provided');
    }

    // Previously active SKUs (non-held, non-revoked)
    const prevActiveRows = db
      .prepare(
        `SELECT v.sku FROM variants v
         WHERE v.active = 1 AND v.hold_reason IS NULL
         AND NOT EXISTS (SELECT 1 FROM revoked_skus r WHERE r.sku = v.sku)`,
      )
      .all() as { sku: string }[];
    const prevActiveSet = new Set(prevActiveRows.map((r) => r.sku));

    // Quarantine empty snapshot if we previously had active SKUs
    if (rawItems.length === 0 && prevActiveSet.size > 0) {
      const msg = 'Quarantined empty supplier snapshot (0 items vs previously active catalog)';
      db.prepare(
        "UPDATE sync_runs SET status = 'quarantined', attempted_at = ?, items_seen = 0, missing_pct = 100, error_message = ? WHERE id = ?",
      ).run(new Date(clock.nowMs()).toISOString(), msg, runId);
      logAudit(db, 'sync-worker', 'sync_quarantine', 'sync_run', String(runId), { reason: 'empty_snapshot' });
      return {
        status: 'quarantined',
        dryRun,
        itemsSeen: 0,
        itemsUpdated: 0,
        rejectedItems: 0,
        missingPct: 100,
        skippedRevokedOrHeld: 0,
        catchUpRequired,
        message: msg,
      };
    }

    // Validate items: reject <= 0 prices or missing required keys
    const validItems: { sku: string; price_cents: number; stock: number; active: boolean }[] = [];
    let rejectedItems = 0;

    for (const item of rawItems) {
      const sku = typeof item.sku === 'string' ? item.sku.trim() : '';
      const priceCents = Number(item.price_cents);
      const stock = item.stock === undefined ? 0 : Number(item.stock);
      const active = item.active === undefined ? true : Boolean(item.active);

      if (!sku || !Number.isFinite(priceCents) || priceCents <= 0 || !Number.isFinite(stock) || stock < 0) {
        rejectedItems += 1;
        continue;
      }
      validItems.push({ sku, price_cents: Math.round(priceCents), stock: Math.round(stock), active });
    }

    const incomingSkuSet = new Set(validItems.map((i) => i.sku));
    let missingFromPrev = 0;
    for (const prevSku of prevActiveSet) {
      if (!incomingSkuSet.has(prevSku)) missingFromPrev += 1;
    }

    const missingRatio = prevActiveSet.size > 0 ? missingFromPrev / prevActiveSet.size : 0;
    const missingPct = Number((missingRatio * 100).toFixed(2));

    // Strict > 30% missing-SKU quarantine (new SKUs in feed cannot offset missing ones)
    if (prevActiveSet.size > 0 && missingRatio > 0.3) {
      const msg = `Quarantined supplier snapshot: ${missingFromPrev}/${prevActiveSet.size} (${missingPct}%) previously active SKUs missing (>30% threshold)`;
      db.prepare(
        "UPDATE sync_runs SET status = 'quarantined', attempted_at = ?, items_seen = ?, missing_pct = ?, error_message = ? WHERE id = ?",
      ).run(new Date(clock.nowMs()).toISOString(), rawItems.length, missingPct, msg, runId);
      logAudit(db, 'sync-worker', 'sync_quarantine', 'sync_run', String(runId), {
        missingPct,
        missingFromPrev,
        prevActiveCount: prevActiveSet.size,
      });
      return {
        status: 'quarantined',
        dryRun,
        itemsSeen: rawItems.length,
        itemsUpdated: 0,
        rejectedItems,
        missingPct,
        skippedRevokedOrHeld: 0,
        catchUpRequired,
        message: msg,
      };
    }

    let itemsUpdated = 0;
    let skippedRevokedOrHeld = 0;

    if (!dryRun) {
      const revokedSet = new Set(
        (db.prepare('SELECT sku FROM revoked_skus').all() as { sku: string }[]).map((r) => r.sku),
      );
      const heldSet = new Set(
        (db.prepare('SELECT sku FROM variants WHERE hold_reason IS NOT NULL').all() as { sku: string }[]).map(
          (r) => r.sku,
        ),
      );

      const updateStmt = db.prepare(
        'UPDATE variants SET price_cents = ?, stock = ?, active = ?, updated_at = ? WHERE sku = ?',
      );
      const deactivateStmt = db.prepare(
        'UPDATE variants SET active = 0, updated_at = ? WHERE sku = ? AND hold_reason IS NULL',
      );

      const finishedIso = new Date(clock.nowMs()).toISOString();
      db.exec('BEGIN;');
      try {
        for (const item of validItems) {
          if (revokedSet.has(item.sku) || heldSet.has(item.sku)) {
            skippedRevokedOrHeld += 1;
            continue;
          }
          const info = updateStmt.run(item.price_cents, item.stock, item.active ? 1 : 0, finishedIso, item.sku);
          if (info.changes > 0) itemsUpdated += 1;
        }

        // Deactivate missing SKUs only when snapshot passed quarantine
        for (const prevSku of prevActiveSet) {
          if (!incomingSkuSet.has(prevSku) && !revokedSet.has(prevSku) && !heldSet.has(prevSku)) {
            deactivateStmt.run(finishedIso, prevSku);
          }
        }
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }

    const doneIso = new Date(clock.nowMs()).toISOString();
    db.prepare(
      "UPDATE sync_runs SET status = 'complete', attempted_at = ?, completed_at = ?, items_seen = ?, items_updated = ?, missing_pct = ?, error_message = ? WHERE id = ?",
    ).run(
      doneIso,
      dryRun ? null : doneIso,
      rawItems.length,
      itemsUpdated,
      missingPct,
      rejectedItems > 0 ? `Rejected ${rejectedItems} invalid item(s)` : null,
      runId,
    );

    return {
      status: 'complete',
      dryRun,
      itemsSeen: rawItems.length,
      itemsUpdated,
      rejectedItems,
      missingPct,
      skippedRevokedOrHeld,
      catchUpRequired,
      message: dryRun
        ? `Dry-run passed: ${validItems.length} valid, ${rejectedItems} rejected, ${missingPct}% missing`
        : `Sync complete: ${itemsUpdated} updated, ${rejectedItems} rejected, ${skippedRevokedOrHeld} held/revoked protected`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sync failed';
    db.prepare(
      "UPDATE sync_runs SET status = 'failed', attempted_at = ?, error_message = ? WHERE id = ?",
    ).run(new Date(clock.nowMs()).toISOString(), msg, runId);
    return {
      status: 'failed',
      dryRun,
      itemsSeen: 0,
      itemsUpdated: 0,
      rejectedItems: 0,
      missingPct: 0,
      skippedRevokedOrHeld: 0,
      catchUpRequired,
      message: msg,
    };
  } finally {
    db.prepare('DELETE FROM sync_locks WHERE source_name = ? AND owner_token = ?').run(sourceName, lockToken);
  }
}

export function holdSku(
  db: DatabaseSync,
  sku: string,
  reason: string,
  options: { revoke?: boolean; actor?: string } = {},
): void {
  const now = new Date().toISOString();
  db.prepare('UPDATE variants SET hold_reason = ?, active = 0, updated_at = ? WHERE sku = ?').run(
    reason,
    now,
    sku,
  );
  if (options.revoke) {
    db.prepare('INSERT OR REPLACE INTO revoked_skus (sku, reason, revoked_at) VALUES (?, ?, ?)').run(
      sku,
      reason,
      now,
    );
  }
  logAudit(db, options.actor || 'cli', options.revoke ? 'revoke_sku' : 'hold_sku', 'sku', sku, { reason });
}

export function releaseSku(db: DatabaseSync, sku: string, actor = 'cli'): boolean {
  const isRevoked = db.prepare('SELECT sku FROM revoked_skus WHERE sku = ?').get(sku);
  if (isRevoked) {
    return false;
  }
  const res = db
    .prepare('UPDATE variants SET hold_reason = NULL, active = 1, updated_at = ? WHERE sku = ?')
    .run(new Date().toISOString(), sku);
  logAudit(db, actor, 'release_sku', 'sku', sku);
  return res.changes > 0;
}

export async function createSqliteBackup(db: DatabaseSync, backupsDir: string, prefix = 'store'): Promise<string> {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupsDir, `${prefix}-${stamp}.sqlite`);
  await backup(db, dest);
  return dest;
}

export function restoreSqliteBackup(
  liveDbPath: string,
  backupFilePath: string,
): { restoredPath: string; reappliedRevocations: number; reappliedHolds: number } {
  if (!fs.existsSync(backupFilePath)) {
    throw new Error(`Backup file not found: ${backupFilePath}`);
  }

  // Capture current revoked_skus and active holds from live DB before overwriting
  let revoked: { sku: string; reason: string; revoked_at: string }[] = [];
  let holds: { sku: string; hold_reason: string; hold_until: string | null }[] = [];

  if (fs.existsSync(liveDbPath)) {
    const liveDb = openDatabase(liveDbPath);
    try {
      revoked = liveDb.prepare('SELECT sku, reason, revoked_at FROM revoked_skus').all() as typeof revoked;
      holds = liveDb
        .prepare('SELECT sku, hold_reason, hold_until FROM variants WHERE hold_reason IS NOT NULL')
        .all() as typeof holds;
    } finally {
      liveDb.close();
    }
  }

  fs.mkdirSync(path.dirname(liveDbPath), { recursive: true });
  fs.copyFileSync(backupFilePath, liveDbPath);
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(`${liveDbPath}${suffix}`)) {
      fs.unlinkSync(`${liveDbPath}${suffix}`);
    }
  }

  const restoredDb = openDatabase(liveDbPath);
  try {
    const now = new Date().toISOString();
    const upsertRev = restoredDb.prepare(
      'INSERT OR REPLACE INTO revoked_skus (sku, reason, revoked_at) VALUES (?, ?, ?)',
    );
    const suppressVar = restoredDb.prepare(
      'UPDATE variants SET active = 0, hold_reason = COALESCE(hold_reason, ?), updated_at = ? WHERE sku = ?',
    );
    for (const r of revoked) {
      upsertRev.run(r.sku, r.reason, r.revoked_at);
      suppressVar.run(r.reason, now, r.sku);
    }

    const holdVar = restoredDb.prepare(
      'UPDATE variants SET active = 0, hold_reason = ?, hold_until = ?, updated_at = ? WHERE sku = ?',
    );
    for (const h of holds) {
      holdVar.run(h.hold_reason, h.hold_until, now, h.sku);
    }

    logAudit(restoredDb, 'cli', 'restore_backup', 'database', path.basename(backupFilePath), {
      reappliedRevocations: revoked.length,
      reappliedHolds: holds.length,
    });
  } finally {
    restoredDb.close();
  }

  return {
    restoredPath: liveDbPath,
    reappliedRevocations: revoked.length,
    reappliedHolds: holds.length,
  };
}
