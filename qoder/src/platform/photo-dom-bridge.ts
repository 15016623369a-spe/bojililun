import { getDb } from '@/lib/db';
import { dayPhotoImage } from '@/lib/core/photos';

function resolveApiPhotoDataUrl(src: string): string | null {
  if (!src) return null;
  let pathname = src;
  try {
    if (src.startsWith('http://') || src.startsWith('https://')) {
      const u = new URL(src);
      if (u.origin !== window.location.origin) return null;
      pathname = u.pathname;
    } else {
      pathname = src.split('?')[0];
    }
  } catch {
    return null;
  }

  if (pathname.startsWith('/api/photos/')) {
    const id = Number(decodeURIComponent(pathname.slice('/api/photos/'.length)));
    if (!Number.isSafeInteger(id) || id < 1) return null;
    return dayPhotoImage(id);
  }
  if (pathname.startsWith('/api/ledger/photo/')) {
    const id = Number(decodeURIComponent(pathname.slice('/api/ledger/photo/'.length)));
    if (!Number.isSafeInteger(id) || id < 1) return null;
    const row = getDb()
      .prepare(`SELECT p.image FROM ledger_photos p JOIN entries e ON e.id = p.entry_id WHERE p.entry_id = ? AND e.user_id = 'local' AND e.is_deleted = 0`)
      .get(id) as { image?: string } | undefined;
    return row?.image ? String(row.image) : null;
  }
  return null;
}

function patchImg(img: HTMLImageElement) {
  const attr = img.getAttribute('src') ?? '';
  if (!attr.startsWith('/api/photos/') && !attr.startsWith('/api/ledger/photo/')) return;
  const dataUrl = resolveApiPhotoDataUrl(attr);
  if (dataUrl && img.src !== dataUrl) {
    img.src = dataUrl;
  }
}

function scanSubtree(root: ParentNode) {
  if (root instanceof HTMLImageElement) patchImg(root);
  root.querySelectorAll?.<HTMLImageElement>('img[src^="/api/photos/"], img[src^="/api/ledger/photo/"]').forEach(patchImg);
}

/** 将浏览器本地 SQLite 中的餐食 / 体态 / 训练照片直接水合到 <img> 标签上 */
export function installLocalPhotoObserver(): void {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  scanSubtree(document.documentElement);
  const obs = new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.type === 'attributes' && rec.target instanceof HTMLImageElement) {
        patchImg(rec.target);
      } else if (rec.type === 'childList') {
        rec.addedNodes.forEach((n) => {
          if (n instanceof Element) scanSubtree(n);
        });
      }
    }
  });
  obs.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src'],
  });
}
