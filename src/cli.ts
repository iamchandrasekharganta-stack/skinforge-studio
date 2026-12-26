import path from 'node:path';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/schema.ts';
import { seedDatabase } from './db/seed.ts';
import {
  createSqliteBackup,
  holdSku,
  releaseSku,
  restoreSqliteBackup,
  runCatalogSync,
} from './db/sync.ts';
import { BROWSE_VARIANT_WHERE } from './db/visibility.ts';

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'health';
  const config = loadConfig();

  if (cmd === 'restore') {
    const fileIdx = args.indexOf('--file');
    const targetFile = fileIdx >= 0 ? args[fileIdx + 1] : args[1];
    if (!targetFile) {
      console.error('Usage: node src/cli.ts restore --file <backup.sqlite>');
      process.exit(1);
    }
    const res = restoreSqliteBackup(config.dbPath, path.resolve(targetFile));
    console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    return;
  }

  const db = openDatabase(config.dbPath);
  try {
    if (cmd === 'seed') {
      const reset = args.includes('--reset');
      seedDatabase(db, config, { reset });
      console.log(`Seed complete (reset=${reset}) at ${config.dbPath}`);
      return;
    }

    if (cmd === 'sync') {
      const dryRun = args.includes('--dry-run');
      const feedPath = path.join(config.feedsDir, 'supplier-snapshot.json');
      const result = await runCatalogSync(db, { feedPath, dryRun });
      console.log(JSON.stringify(result, null, 2));
      if (result.status === 'failed') process.exit(1);
      return;
    }

    if (cmd === 'hold') {
      const skuIdx = args.indexOf('--sku');
      const reasonIdx = args.indexOf('--reason');
      const sku = skuIdx >= 0 ? args[skuIdx + 1] : args[1];
      const reason = reasonIdx >= 0 ? args[reasonIdx + 1] : 'Manual IP/QA hold';
      const revoke = args.includes('--revoke');
      if (!sku) {
        console.error('Usage: node src/cli.ts hold --sku <SKU> --reason "<text>" [--revoke]');
        process.exit(1);
      }
      holdSku(db, sku, reason, { revoke, actor: 'cli' });
      console.log(`Held SKU ${sku} (revoked=${revoke}): ${reason}`);
      return;
    }

    if (cmd === 'release') {
      const skuIdx = args.indexOf('--sku');
      const sku = skuIdx >= 0 ? args[skuIdx + 1] : args[1];
      if (!sku) {
        console.error('Usage: node src/cli.ts release --sku <SKU>');
        process.exit(1);
      }
      const released = releaseSku(db, sku, 'cli');
      if (!released) {
        console.error(`Cannot release ${sku}: either unknown or permanently revoked.`);
        process.exit(1);
      }
      console.log(`Released hold for SKU ${sku}`);
      return;
    }

    if (cmd === 'backup') {
      const dest = await createSqliteBackup(db, config.backupsDir);
      console.log(`Backup created: ${dest}`);
      return;
    }

    if (cmd === 'health') {
      const skinsCount = (db.prepare('SELECT COUNT(*) AS c FROM skins WHERE active = 1').get() as { c: number }).c;
      const devicesCount = (db.prepare('SELECT COUNT(*) AS c FROM devices WHERE active = 1').get() as { c: number }).c;
      const visibleVariants = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM variants v
             JOIN skins s ON s.id = v.skin_id
             JOIN devices d ON d.id = v.device_id
             WHERE ${BROWSE_VARIANT_WHERE}`,
          )
          .get() as { c: number }
      ).c;
      const revokedCount = (db.prepare('SELECT COUNT(*) AS c FROM revoked_skus').get() as { c: number }).c;
      const lastSync = db.prepare('SELECT status, attempted_at, completed_at FROM sync_runs ORDER BY id DESC LIMIT 1').get();
      console.log(
        JSON.stringify(
          {
            ok: true,
            mode: config.appMode,
            dbPath: config.dbPath,
            skinsCount,
            devicesCount,
            visibleVariants,
            revokedCount,
            lastSync: lastSync ?? null,
          },
          null,
          2,
        ),
      );
      return;
    }

    console.error(`Unknown command: ${cmd}`);
    process.exit(1);
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
