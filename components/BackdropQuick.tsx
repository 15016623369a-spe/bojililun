'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { GLASS_COOKIE } from '@/lib/backdrop-preference';
import { shrinkBackdrop } from './BackdropSettings';

const haptic = (ms = 6) => { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } };

/**
 * 预设背景都是浅色（深色图在白天模式下会把页头的字压得看不清），照项目的配色画成一张竖图（1080 × 1920），和自己选的照片走同一个上传接口。
 * swatch 是选项格子里的预览，paint 在画布上画成真正的背景。
 */
type Preset = { key: string; name: string; swatch: string; paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void };

const glow = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
};
const linear = (ctx: CanvasRenderingContext2D, h: number, top: string, bottom: string) => {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ctx.canvas.width, h);
};

const PRESETS: Preset[] = [
  {
    key: 'mist', name: '晨雾',
    swatch: 'radial-gradient(120% 70% at 10% 0%, rgb(145 188 232 / 60%), transparent 70%), linear-gradient(#e3e8ee, #eceeea)',
    paint: (c, w, h) => { linear(c, h, '#e3e8ee', '#eceeea'); glow(c, w * 0.1, 0, h * 0.7, 'rgba(145,188,232,0.55)'); glow(c, w, h, h * 0.5, 'rgba(189,173,240,0.18)'); },
  },
  {
    key: 'wheat', name: '麦色',
    swatch: 'radial-gradient(120% 70% at 0% 100%, rgb(214 190 120 / 55%), transparent 70%), linear-gradient(#ece8dc, #e6e7e3)',
    paint: (c, w, h) => { linear(c, h, '#ece8dc', '#e6e7e3'); glow(c, 0, h, h * 0.75, 'rgba(214,190,120,0.5)'); glow(c, w, 0, h * 0.4, 'rgba(255,255,255,0.5)'); },
  },
  {
    key: 'apricot', name: '杏光',
    swatch: 'radial-gradient(90% 60% at 100% 0%, rgb(240 160 130 / 45%), transparent 70%), radial-gradient(90% 60% at 0% 100%, rgb(189 173 240 / 40%), transparent 70%), #ebe7e6',
    paint: (c, w, h) => { linear(c, h, '#efe8e4', '#e7e5ea'); glow(c, w, 0, h * 0.6, 'rgba(240,160,130,0.42)'); glow(c, 0, h, h * 0.6, 'rgba(189,173,240,0.36)'); },
  },
  {
    key: 'dots', name: '点阵',
    swatch: 'radial-gradient(circle, rgb(21 22 19 / 22%) 0 1px, transparent 1.4px) 0 0 / 7px 7px, linear-gradient(#e7e8e4, #dcddd9)',
    paint: (c, w, h) => {
      linear(c, h, '#e7e8e4', '#dcddd9');
      c.fillStyle = 'rgba(21,22,19,0.11)';
      for (let y = 18; y < h; y += 22) for (let x = 18; x < w; x += 22) { c.beginPath(); c.arc(x, y, 2.1, 0, Math.PI * 2); c.fill(); }
      glow(c, w / 2, h * 0.4, h * 0.6, 'rgba(255,255,255,0.35)');
    },
  },
  {
    key: 'lilac', name: '雾紫',
    swatch: 'radial-gradient(110% 65% at 50% 100%, rgb(189 173 240 / 55%), transparent 72%), radial-gradient(90% 50% at 100% 0%, rgb(145 188 232 / 30%), transparent 70%), linear-gradient(#e9e8ee, #e4e3ea)',
    paint: (c, w, h) => { linear(c, h, '#e9e8ee', '#e4e3ea'); glow(c, w / 2, h, h * 0.68, 'rgba(189,173,240,0.5)'); glow(c, w, 0, h * 0.5, 'rgba(145,188,232,0.28)'); },
  },
];

/** 画成 JPEG：加一层很淡的颗粒，渐变不会出现色带 */
function render(preset: Preset): string {
  const w = 1080, h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  preset.paint(ctx, w, h);
  const grain = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < grain.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 6;
    grain.data[i] += n; grain.data[i + 1] += n; grain.data[i + 2] += n;
  }
  ctx.putImageData(grain, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.9);
}

const PRESET_KEY = 'fc-backdrop-preset';

/**
 * 回顾、记录页右上角的「背景」：点开毛玻璃抽屉，直接换背景——冷银灰、几张预设、相册里的图，
 * 回顾页透明度拖动时页面跟着变。「我的」里的背景设置仍然保留。
 */
export default function BackdropQuick({ url, glass: initialGlass, className }: { url: string | null; glass: number; className?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [glass, setGlass] = useState(initialGlass);
  const [current, setCurrent] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => { setMounted(true); }, []);
  // 记住选的是哪张预设，好在格子上打勾；换成相册里的图或恢复默认时清掉
  useEffect(() => {
    if (!url) { setCurrent('none'); return; }
    try {
      const saved = JSON.parse(localStorage.getItem(PRESET_KEY) ?? 'null') as { url: string; key: string } | null;
      setCurrent(saved?.url === url ? saved.key : 'photo');
    } catch { setCurrent('photo'); }
  }, [url, open]);

  // 打开时把选中的那张滚进视野（相册图排在最后，常常在屏幕外）
  useEffect(() => {
    if (open) row.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open, current]);

  function show() { haptic(6); setError(''); setClosing(false); setOpen(true); }
  function hide() { setClosing(true); window.setTimeout(() => { setOpen(false); setClosing(false); }, 260); }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function upload(image: string, key: string) {
    const res = await fetch('/api/backdrop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '没换成功，再试一次');
    if (key === 'photo') localStorage.removeItem(PRESET_KEY); else localStorage.setItem(PRESET_KEY, JSON.stringify({ url: data.url, key }));
    setCurrent(key);
    haptic(10);
    router.refresh();
  }

  async function pick(preset: Preset) {
    if (busy) return;
    setBusy(preset.key);
    setError('');
    try { await upload(render(preset), preset.key); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function fromAlbum(file: File | undefined) {
    if (!file) return;
    setBusy('photo');
    setError('');
    try { await upload(await shrinkBackdrop(file), 'photo'); } catch (e) { setError((e as Error).message); } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
    }
  }

  async function reset() {
    if (busy) return;
    setBusy('none');
    setError('');
    try {
      const res = await fetch('/api/backdrop', { method: 'DELETE' });
      if (!res.ok) throw new Error('没能恢复，再试一次');
      localStorage.removeItem(PRESET_KEY);
      setCurrent('none');
      haptic(8);
      router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  // 透明度：存 cookie，同时直接改页面上的 --glass，拖动时回顾页就跟着变
  function slide(value: number) {
    setGlass(value);
    document.cookie = `${GLASS_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
    document.querySelector<HTMLElement>('.journal-shell')?.style.setProperty('--glass', String(value / 100));
  }

  return <>
    <button type="button" className={className} aria-label="换背景" aria-expanded={open} onClick={show}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="4" />
        <path d="m3.8 16.5 4.6-4.4a1.6 1.6 0 0 1 2.2 0l5.9 5.6M14 14.2l1.6-1.5a1.6 1.6 0 0 1 2.2 0l2.4 2.3" />
        <circle cx="15.6" cy="8.6" r="1.6" />
      </svg>
    </button>

    {mounted && open && createPortal(
      <div className="bq-mask" data-closing={closing || undefined} onClick={hide}>
        <section className="bq-sheet" role="dialog" aria-modal="true" aria-label="换背景" onClick={(e) => e.stopPropagation()}>
          <span className="bq-grab" aria-hidden="true"><i /></span>
          <header className="bq-head">
            <h2>背景</h2>
            <button type="button" className="bq-close" onClick={hide} aria-label="收起">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>

          <div ref={row} className="bq-options" role="radiogroup" aria-label="选一张背景">
            <button type="button" role="radio" aria-checked={current === 'none'} className="bq-opt" onClick={() => void reset()} disabled={Boolean(busy)}>
              <span className="bq-swatch" style={{ background: 'linear-gradient(#e8e9e5, #dcddd9)' }}>{busy === 'none' && <i className="bq-spin" />}</span>
              <small>冷银灰</small>
            </button>
            {PRESETS.map((p) => (
              <button key={p.key} type="button" role="radio" aria-checked={current === p.key} className="bq-opt" onClick={() => void pick(p)} disabled={Boolean(busy)}>
                <span className="bq-swatch" style={{ background: p.swatch } as CSSProperties}>{busy === p.key && <i className="bq-spin" />}</span>
                <small>{p.name}</small>
              </button>
            ))}
            <button type="button" role="radio" aria-checked={current === 'photo'} className="bq-opt is-album" onClick={() => input.current?.click()} disabled={Boolean(busy)}>
              <span className="bq-swatch" style={current === 'photo' && url ? { backgroundImage: `url("${url}")` } : undefined}>
                {busy === 'photo' ? <i className="bq-spin" /> : current !== 'photo' && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>}
              </span>
              <small>{current === 'photo' ? '我的照片' : '从相册选'}</small>
            </button>
          </div>
          <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void fromAlbum(e.target.files?.[0])} />

          <label className="backdrop-slider" data-disabled={url ? undefined : ''}>
            <span className="backdrop-slider-head"><span>回顾页透明度</span><b>{glass}%</b></span>
            <input type="range" min={0} max={100} step={5} value={glass} disabled={!url} onChange={(e) => slide(Number(e.target.value))}
              style={{ '--p': `${glass}%` } as CSSProperties} aria-valuetext={`${glass}%`} />
            <span className="backdrop-slider-ends"><small>更实</small><small>{url ? '更透' : '换了背景后可调'}</small></span>
          </label>
          {error && <p className="bq-error" role="alert">{error}</p>}
        </section>
      </div>,
      document.body,
    )}
  </>;
}
