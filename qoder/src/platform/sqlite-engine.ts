import initSqlJs, { type SqlJsStatic } from 'sql.js';
import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import { DatabaseSync } from '@/qoder/src/shims/node-sqlite';
import { hydrateUploadsFromIdb } from './upload-store';
import { seedCompetitionDemo } from './demo-seed';

const IDB_NAME = 'fitcheck-qoder-db';
const STORE = 'sqlite';
const DB_KEY = 'main-v1';
export const DEMO_MODE_KEY = 'fc-demo-mode';

let sqlJsPromise: Promise<SqlJsStatic> | null = null;
let baseBytesCache: Uint8Array | null = null;
let activeDb: DatabaseSync | null = null;
let saveTimer: number | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({ locateFile: () => '/seed/sql-wasm.wasm' });
  }
  return sqlJsPromise;
}

async function getBaseDbBytes(): Promise<Uint8Array> {
  if (baseBytesCache) return baseBytesCache;
  const res = await fetch('/seed/base.db');
  if (!res.ok) throw new Error(`基础动作库加载失败 (${res.status})`);
  baseBytesCache = new Uint8Array(await res.arrayBuffer());
  return baseBytesCache;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readStoredDb(): Promise<Uint8Array | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const idb = await openIdb();
    const val = await new Promise<Uint8Array | null>((resolve) => {
      const tx = idb.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(DB_KEY);
      req.onsuccess = () => resolve(req.result instanceof Uint8Array ? req.result : null);
      req.onerror = () => resolve(null);
    });
    idb.close();
    return val;
  } catch {
    return null;
  }
}

async function persistNow(): Promise<void> {
  if (!activeDb || typeof indexedDB === 'undefined') return;
  try {
    const bytes = activeDb.exportBytes();
    const idb = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(bytes, DB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    idb.close();
  } catch { /* ignore */ }
}

function scheduleSave() {
  if (typeof window === 'undefined') return;
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void persistNow();
  }, 150);
}

export function getActiveBrowserDb(): NodeDatabaseSync {
  if (!activeDb) throw new Error('数据库尚未初始化');
  return activeDb as unknown as NodeDatabaseSync;
}

export async function initBrowserDatabase(): Promise<NodeDatabaseSync> {
  if (activeDb) return activeDb as unknown as NodeDatabaseSync;
  await hydrateUploadsFromIdb();
  const SQL = await getSqlJs();
  const stored = await readStoredDb();
  if (stored) {
    activeDb = new DatabaseSync(new SQL.Database(stored), scheduleSave);
    return activeDb as unknown as NodeDatabaseSync;
  }
  const base = await getBaseDbBytes();
  activeDb = new DatabaseSync(new SQL.Database(base.slice()), scheduleSave);
  const mode = typeof localStorage !== 'undefined' ? localStorage.getItem(DEMO_MODE_KEY) : null;
  if (mode !== 'blank') {
    seedCompetitionDemo(activeDb as unknown as NodeDatabaseSync);
  }
  await persistNow();
  return activeDb as unknown as NodeDatabaseSync;
}

export async function switchDatabaseMode(mode: 'demo' | 'blank'): Promise<void> {
  const SQL = await getSqlJs();
  const base = await getBaseDbBytes();
  if (saveTimer !== null) { window.clearTimeout(saveTimer); saveTimer = null; }
  const prev = activeDb;
  activeDb = new DatabaseSync(new SQL.Database(base.slice()), scheduleSave);
  if (typeof localStorage !== 'undefined') localStorage.setItem(DEMO_MODE_KEY, mode);
  if (mode === 'demo') seedCompetitionDemo(activeDb as unknown as NodeDatabaseSync);
  await persistNow();
  try { prev?.close(); } catch { /* ignore */ }
}

if (typeof window !== "undefined") {
  (window as unknown as { __fcSwitchDbMode?: typeof switchDatabaseMode }).__fcSwitchDbMode = switchDatabaseMode;
}
