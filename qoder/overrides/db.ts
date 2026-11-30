import type { DatabaseSync } from 'node:sqlite';
import { flushLegacy, installBridge } from '@/lib/ledger-legacy';
import { initLedger } from '@/lib/ledger';
import { getActiveBrowserDb } from '@/qoder/src/platform/sqlite-engine';

export const UPLOAD_DIR = '/uploads';
export const DB_PATH = 'memory://fitcheck.db';

const initializedDbs = new WeakSet<DatabaseSync>();

function ensureProfileMacroColumns(db: DatabaseSync) {
  const cols = db.prepare('PRAGMA table_info(profile)').all() as Array<{ name: string }>;
  const has = (name: string) => cols.some((c) => c.name === name);
  if (!has('target_carb')) db.exec('ALTER TABLE profile ADD COLUMN target_carb INTEGER');
  if (!has('target_fat')) db.exec('ALTER TABLE profile ADD COLUMN target_fat INTEGER');
  if (!has('custom_macros')) db.exec('ALTER TABLE profile ADD COLUMN custom_macros INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS day_photos(
    id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, logged_at TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('body','training')), image TEXT NOT NULL, note TEXT,
    request_key TEXT NOT NULL, UNIQUE(user_id, request_key));
    CREATE INDEX IF NOT EXISTS day_photos_date ON day_photos(user_id, date, logged_at);`);
}

export function ensureInitializedDb(db: DatabaseSync): DatabaseSync {
  if (!initializedDbs.has(db)) {
    ensureProfileMacroColumns(db);
    initLedger(db);
    installBridge(db);
    initializedDbs.add(db);
  }
  flushLegacy(db);
  return db;
}

export function getDb(): DatabaseSync {
  return ensureInitializedDb(getActiveBrowserDb());
}
