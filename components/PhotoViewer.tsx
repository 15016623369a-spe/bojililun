'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';

export type ViewerPhoto = {
  key: string;
  src: string;
  /** 体态 / 训练 / 饮食 */
  label: string;
  tone: 'body' | 'training' | 'meal';
  time: string;
  date?: string;
  title?: string;
  note?: string;
  weight?: number | null;
  /** 体态、训练照片可以在这里移除；饮食照片跟着饮食卡，从卡片的「编辑」里改 */
  photoId?: number;
  compare?: { src: string; date: string; weight: number | null; days: number } | null;
};

const haptic = (ms = 6) => { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } };
const short = (date: string) => `${Number(date.slice(5, 7))}.${Number(date.slice(8))}`;

/**
 * 看照片：整屏压暗，照片居中，上下两条毛玻璃。左右滑或点两边的箭头看这一天的其他照片。
 * 体态照片有上一张时可以「对比上一次」：左右并排，写上日期和体重变化。
 * 返回键、Esc、点 × 都能收起。
 */
export default function PhotoViewer({ photos, start, onClose, onDeleted }: {
  photos: ViewerPhoto[];
  start: number;
  onClose: () => void;
  /** 移除成功：传回这张照片的 key。看图收起之后才调用，免得浏览器后退把旧页面盖回来 */
  onDeleted: (key: string) => void;
}) {
  const [index, setIndex] = useState(start);
  const [compare, setCompare] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const [dx, setDx] = useState(0);
  const drag = useRef<{ x: number; id: number } | null>(null);
  const deleted = useRef<string | null>(null);
  const photo = photos[Math.min(index, photos.length - 1)];

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      onClose();
      // 后退已经完成（旧页面已还原），这时再去要新的数据
      if (deleted.current) onDeleted(deleted.current);
    }, 220);
  }, [closing, onClose, onDeleted]);

  // 打开时压一条历史记录：返回键先收起看图
  useEffect(() => {
    history.pushState({ photoViewer: true }, '');
    const onPop = () => close();
    window.addEventListener('popstate', onPop);
    document.documentElement.classList.add('rw-lock');
    return () => {
      window.removeEventListener('popstate', onPop);
      document.documentElement.classList.remove('rw-lock');
    };
    // 只在打开时压一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const dismiss = useCallback(() => {
    if (history.state?.photoViewer) history.back();
    else close();
  }, [close]);

  const go = useCallback((step: number) => {
    setIndex((i) => {
      const next = Math.max(0, Math.min(photos.length - 1, i + step));
      if (next !== i) haptic(5);
      return next;
    });
    setCompare(false);
    setConfirming(false);
    setError('');
  }, [photos.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismiss, go]);

  function down(e: PointerEvent<HTMLDivElement>) { drag.current = { x: e.clientX, id: e.pointerId }; }
  function move(e: PointerEvent<HTMLDivElement>) { if (drag.current?.id === e.pointerId) setDx(e.clientX - drag.current.x); }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    const d = e.clientX - drag.current.x;
    drag.current = null;
    setDx(0);
    if (Math.abs(d) > 56) go(d < 0 ? 1 : -1);
  }

  async function remove() {
    if (!photo.photoId || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/photos?id=${photo.photoId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || '没移除成功，再试一次');
      haptic(10);
      deleted.current = photo.key;
      dismiss();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!photo) return null;
  const c = photo.compare;
  const delta = c && c.weight != null && photo.weight != null ? Math.round((photo.weight - c.weight) * 10) / 10 : null;

  return createPortal(
    <div className="pv" data-closing={closing || undefined} role="dialog" aria-modal="true" aria-label={`${photo.label}照片`}>
      <div className="pv-scrim" onClick={dismiss} />

      <header className="pv-bar pv-top">
        <span className="pv-kind" data-tone={photo.tone}><i aria-hidden="true" />{photo.label}</span>
        <span className="pv-when">{photo.date ? `${short(photo.date)} ` : ''}{photo.time}</span>
        {photos.length > 1 && <span className="pv-count">{index + 1} / {photos.length}</span>}
        <button type="button" className="pv-close" onClick={dismiss} aria-label="收起">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>

      <div className="pv-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {compare && c ? (
          <div className="pv-compare" key={`cmp-${photo.key}`}>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.src} alt="上一张体态照片" draggable={false} />
              <figcaption><b>{short(c.date)}</b>{c.weight != null && <span>{c.weight} kg</span>}</figcaption>
            </figure>
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.src} alt="这张体态照片" draggable={false} />
              <figcaption><b>{photo.date ? short(photo.date) : '这一张'}</b>{photo.weight != null && <span>{photo.weight} kg</span>}</figcaption>
            </figure>
            <span className="pv-delta">
              {c.days > 0 ? `${c.days} 天` : '同一天'}
              {delta != null && <b data-sign={delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}>{delta > 0 ? '+' : delta < 0 ? '−' : '±'}{Math.abs(delta)} kg</b>}
            </span>
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={photo.key} className="pv-img" src={photo.src} alt={photo.title ?? photo.label} draggable={false}
            style={dx ? { translate: `${dx}px 0`, transition: 'none' } : undefined} />
        )}
        {photos.length > 1 && !compare && <>
          {index > 0 && <button type="button" className="pv-nav is-prev" onClick={() => go(-1)} aria-label="上一张">‹</button>}
          {index < photos.length - 1 && <button type="button" className="pv-nav is-next" onClick={() => go(1)} aria-label="下一张">›</button>}
        </>}
      </div>

      <footer className="pv-bar pv-bottom">
        {(photo.title || photo.note) && <div className="pv-text">
          {photo.title && photo.tone === 'meal' && <b>{photo.title}</b>}
          {photo.note && <p>{photo.note}</p>}
        </div>}
        {error && <p className="pv-error" role="alert">{error}</p>}
        {confirming ? (
          <div className="pv-actions">
            <span>移除这张照片？</span>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy}>保留</button>
            <button type="button" className="is-danger" onClick={() => void remove()} disabled={busy}>{busy ? '移除中…' : '移除'}</button>
          </div>
        ) : (
          <div className="pv-actions">
            {c && <button type="button" className={compare ? 'is-on' : undefined} onClick={() => { haptic(6); setCompare((v) => !v); }}>
              {compare ? '看这一张' : '对比上一次'}
            </button>}
            {photo.photoId && <button type="button" className="is-quiet" onClick={() => setConfirming(true)}>移除</button>}
          </div>
        )}
      </footer>
    </div>,
    document.body,
  );
}
