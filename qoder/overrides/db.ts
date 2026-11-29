import type { DatabaseSync } from 'node:sqlite';
import { flushLegacy, installBridge } from '@/lib/ledger-legacy';
import { initLedger } from '@/lib/ledger';
import { getActiveBrowserDb } from '@/qoder/src/platform/sqlite-engine';

export const UPLOAD_DIR = '/uploads';
export const DB_PATH = 'memory://fitcheck.db';

const initializedDbs = new WeakSet<DatabaseSync>();

export function ensureInitializedDb(db: DatabaseSync): DatabaseSync {
  if (!initializedDbs.has(db)) {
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
