import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT_DIR } from '../src/config.ts';
import { runBrowserAudit } from './browser-audit.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-verify-'));
try {
  console.log('=== 1/3 Running M1, M2, M4, M5 & M6 Unit/Integration Tests ===');
  execFileSync(process.execPath, ['--test', path.join(ROOT_DIR, 'tests', 'store.test.ts')], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });

  console.log('\n=== 2/3 Running Isolated CLI Lifecycle Checks (seed -> sync:dry -> sync -> hold -> health) ===');
  const env = {
    ...process.env,
    DB_PATH: path.join(tmp, 'cli-store.sqlite'),
    APP_MODE: 'private-noindex',
  };
  const runCli = (args: string[]) =>
    execFileSync(process.execPath, [path.join(ROOT_DIR, 'src', 'cli.ts'), ...args], {
      cwd: ROOT_DIR,
      env,
      stdio: 'inherit',
    });

  runCli(['seed']);
  runCli(['sync', '--dry-run']);
  runCli(['sync']);
  runCli(['hold', '--sku', 'SF-CF01-IPHONE16PRO', '--reason', 'Isolated QA hold']);
  runCli(['health']);

  console.log('\n=== 3/3 Running M3 Real Headless Chrome Audit ===');
  await runBrowserAudit();
  console.log('\nALL MILESTONE VERIFICATIONS (M1-M6) PASSED CLEANLY.');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
