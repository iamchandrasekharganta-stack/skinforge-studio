import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export type AppMode = 'private-noindex' | 'launch-test-harness' | 'production';

export interface AppConfig {
  host: string;
  port: number;
  dbPath: string;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  feedsDir: string;
  appMode: AppMode;
  baseUrl: string;
  sessionSecret: string;
  demoFixtures: boolean;
  allowDebugOrigin: boolean;
  defaultOwnerEmail: string;
  defaultOwnerPassword: string;
  timezone: string;
}

function loadOrCreateSessionSecret(dataDir: string, appMode: AppMode): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;

  if (appMode === 'production') {
    throw new Error('BLOCKED: SESSION_SECRET environment variable must be set (>= 32 chars) in production.');
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.session-secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, fresh, { mode: 0o600 });
  return fresh;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const rawMode = (overrides.appMode || process.env.APP_MODE || 'private-noindex') as AppMode;
  const appMode: AppMode =
    rawMode === 'launch-test-harness' || rawMode === 'production' ? rawMode : 'private-noindex';

  const dataDir = overrides.dataDir || path.resolve(ROOT_DIR, 'data');
  const port = overrides.port ?? Number(process.env.PORT || 4188);
  const host = overrides.host || process.env.HOST || '127.0.0.1';
  const dbPath =
    overrides.dbPath ||
    process.env.DB_PATH ||
    path.join(dataDir, 'store.sqlite');

  const demoFixtures =
    overrides.demoFixtures ??
    (process.env.DEMO_FIXTURES !== undefined
      ? process.env.DEMO_FIXTURES === '1'
      : appMode !== 'production');

  const allowDebugOrigin =
    overrides.allowDebugOrigin ?? (process.env.ALLOW_DEBUG_ORIGIN === '1');

  const sessionSecret = overrides.sessionSecret || loadOrCreateSessionSecret(dataDir, appMode);

  return {
    host,
    port,
    dbPath,
    dataDir,
    uploadsDir: overrides.uploadsDir || path.join(dataDir, 'uploads'),
    backupsDir: overrides.backupsDir || path.join(dataDir, 'backups'),
    feedsDir: overrides.feedsDir || path.join(dataDir, 'feeds'),
    appMode,
    baseUrl: overrides.baseUrl || process.env.BASE_URL || `http://${host}:${port}`,
    sessionSecret,
    demoFixtures,
    allowDebugOrigin,
    defaultOwnerEmail: process.env.ADMIN_EMAIL || process.env.OWNER_EMAIL || 'owner@skinforge.example',
    defaultOwnerPassword:
      process.env.ADMIN_PASSWORD || process.env.OWNER_DEFAULT_PASSWORD || 'skinforge-owner-local',
    timezone: process.env.STORE_TIMEZONE || 'America/New_York',
  };
}

export function assertProductionSafe(config: AppConfig, ownerMustChangePassword: boolean): void {
  const isProd = config.appMode === 'production' || process.env.NODE_ENV === 'production';
  if (!isProd) return;

  const issues: string[] = [];
  if (ownerMustChangePassword) {
    issues.push('Default owner admin password is still active (change password via /admin first).');
  }
  if (config.demoFixtures) {
    issues.push('DEMO_FIXTURES must be disabled (0) in production.');
  }
  if (config.allowDebugOrigin) {
    issues.push('ALLOW_DEBUG_ORIGIN must be disabled in production.');
  }
  if (!config.sessionSecret || config.sessionSecret.length < 32) {
    issues.push('SESSION_SECRET (>= 32 chars) is required in production.');
  }

  if (issues.length > 0) {
    throw new Error(`Production startup blocked:\n- ${issues.join('\n- ')}`);
  }
}
