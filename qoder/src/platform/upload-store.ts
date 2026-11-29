const IDB_NAME = 'fitcheck-qoder-uploads';
const STORE = 'blobs';

const memUploads = new Map<string, { mime: string; bytes: Uint8Array; dataUrl: string }>();

function openUploadDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function hydrateUploadsFromIdb(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openUploadDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const st = tx.objectStore(STORE);
      const cursorReq = st.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) { resolve(); return; }
        const val = cursor.value as { mime: string; bytes: Uint8Array; dataUrl: string };
        if (val?.bytes) memUploads.set(String(cursor.key), val);
        cursor.continue();
      };
      cursorReq.onerror = () => resolve();
    });
    db.close();
  } catch { /* ignore */ }
}

export function dataUrlToBytes(dataUrl: string): { mime: string; ext: string; bytes: Uint8Array } | null {
  const m = /^data:(image\/(png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ext = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase();
  return { mime: m[1].toLowerCase(), ext, bytes };
}

export function putUpload(name: string, dataUrl: string): { mime: string; bytes: Uint8Array } {
  const parsed = dataUrlToBytes(dataUrl);
  if (!parsed) throw new Error('图片格式不支持（需要 jpeg / png / webp）');
  const entry = { mime: parsed.mime, bytes: parsed.bytes, dataUrl };
  memUploads.set(name, entry);
  if (typeof indexedDB !== 'undefined') {
    void openUploadDb().then((db) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(entry, name);
      tx.oncomplete = () => db.close();
    }).catch(() => {});
  }
  return entry;
}

export function getUpload(name: string) {
  return memUploads.get(name) ?? null;
}

export function hasUpload(name: string): boolean {
  return memUploads.has(name);
}

export function clearBackdropUploads(keep?: string) {
  for (const key of [...memUploads.keys()]) {
    if (/^bg-\d+-[a-f0-9]+\.jpg$/.test(key) && key !== keep) {
      memUploads.delete(key);
      if (typeof indexedDB !== 'undefined') {
        void openUploadDb().then((db) => {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(key);
          tx.oncomplete = () => db.close();
        }).catch(() => {});
      }
    }
  }
}
