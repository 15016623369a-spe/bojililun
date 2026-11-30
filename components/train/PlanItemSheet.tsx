'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { PlanItem } from '@/lib/types';
import { playStepTick } from '@/lib/rest-alert';

function haptic(ms = 5) { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } }

export type PlanItemPatch = { weight: number; sets: number; reps: number };

/**
 * 轻点计划卡片或读数打开的调整抽屉：毛玻璃底板从下面弹上来，重量、组数、次数三行步进器。
 * 下拉、点背后、Esc 或「取消」收起；「完成」写回今日计划并收起。
 */
export default function PlanItemSheet({
  item,
  thumb,
  doneSets,
  isFocused,
  canRemove,
  initial,
  onSave,
  onFocus,
  onRemove,
  onClose,
}: {
  item: PlanItem;
  thumb?: string;
  doneSets: number;
  isFocused: boolean;
  canRemove: boolean;
  /** 焦点动作带着当前这组的重量和次数进来 */
  initial: PlanItemPatch;
  onSave: (patch: PlanItemPatch) => Promise<void> | void;
  onFocus: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [weight, setWeight] = useState(String(initial.weight));
  const [sets, setSets] = useState(initial.sets);
  const [reps, setReps] = useState(initial.reps);
  const [closing, setClosing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [dy, setDy] = useState(0);
  const drag = useRef<{ y: number; t: number; id: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const minSets = Math.max(1, doneSets);

  useEffect(() => { setMounted(true); }, []);

  function close(after?: () => void) {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => { onClose(); after?.(); }, 260);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const w = Number(weight);
  const valid = weight !== '' && Number.isFinite(w) && w >= 0 && w <= 1000;
  const changed = valid && (w !== initial.weight || sets !== initial.sets || reps !== initial.reps);

  function step(kind: 'weight' | 'sets' | 'reps', delta: number) {
    haptic(4);
    playStepTick();
    if (kind === 'weight') setWeight((cur) => String(Math.max(0, Math.min(500, +((Number(cur) || 0) + delta).toFixed(2)))));
    if (kind === 'sets') setSets((cur) => Math.max(minSets, Math.min(20, cur + delta)));
    if (kind === 'reps') setReps((cur) => Math.max(1, Math.min(100, cur + delta)));
  }

  async function save() {
    if (!valid || saving) return;
    if (!changed) { close(); return; }
    setSaving(true);
    try {
      await onSave({ weight: w, sets, reps });
      haptic(10);
      close();
    } finally {
      setSaving(false);
    }
  }

  function dragStart(event: PointerEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest('button, input')) return;
    drag.current = { y: event.clientY, t: performance.now(), id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function dragMove(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const raw = event.clientY - d.y;
    setDy(raw > 0 ? raw : raw * 0.2);
  }
  function dragEnd(event: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    const raw = event.clientY - d.y;
    const speed = raw / Math.max(1, performance.now() - d.t);
    if (raw > 110 || (raw > 36 && speed > 0.6)) close();
    else setDy(0);
  }

  if (!mounted) return null;
  return createPortal(
    <div className="tq-sheet-mask" data-closing={closing || undefined} onClick={() => close()}>
      <section
        className="tq-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`调整 ${item.name}`}
        data-dragging={drag.current ? '' : undefined}
        style={dy ? { transform: `translateY(${dy}px)`, transition: drag.current ? 'none' : undefined } : undefined}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={dragStart}
        onPointerMove={dragMove}
        onPointerUp={dragEnd}
        onPointerCancel={dragEnd}
      >
        <span className="tq-sheet-grab" aria-hidden="true"><i /></span>
        <header className="tq-sheet-head">
          <span className="tq-sheet-thumb" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {thumb ? <img src={thumb} alt="" /> : null}
          </span>
          <div className="tq-sheet-title">
            <p>{isFocused ? '当前动作' : item.done ? '已练完' : '今日计划'}</p>
            <h2>{item.name}</h2>
          </div>
          <button type="button" className="tq-icon-btn" onClick={() => close()} aria-label="关闭">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>

        <div className="tq-steppers">
          <div className="tq-stepper">
            <span className="tq-stepper-label">重量</span>
            <button type="button" onClick={() => step('weight', -2.5)} aria-label="减 2.5 公斤">−</button>
            <label className="tq-stepper-val">
              <input type="number" inputMode="decimal" step="0.5" min="0" value={weight} aria-label="重量（公斤）"
                onChange={(e) => setWeight(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
              <em>kg</em>
            </label>
            <button type="button" onClick={() => step('weight', 2.5)} aria-label="加 2.5 公斤">+</button>
          </div>
          <div className="tq-stepper">
            <span className="tq-stepper-label">组数</span>
            <button type="button" onClick={() => step('sets', -1)} disabled={sets <= minSets} aria-label="少一组">−</button>
            <span className="tq-stepper-val"><b>{sets}</b><em>组</em></span>
            <button type="button" onClick={() => step('sets', 1)} disabled={sets >= 20} aria-label="多一组">+</button>
          </div>
          <div className="tq-stepper">
            <span className="tq-stepper-label">次数</span>
            <button type="button" onClick={() => step('reps', -1)} disabled={reps <= 1} aria-label="少一次">−</button>
            <span className="tq-stepper-val"><b>{reps}</b><em>次</em></span>
            <button type="button" onClick={() => step('reps', 1)} disabled={reps >= 100} aria-label="多一次">+</button>
          </div>
        </div>
        {doneSets > 0 && <p className="tq-sheet-note">已练 {doneSets} 组，组数不少于 {minSets}</p>}

        <button type="button" className="tq-btn is-ink tq-sheet-save" disabled={!valid || saving} onClick={() => void save()}>
          {saving ? '保存中…' : changed ? '保存' : '完成'}
        </button>

        <div className="tq-sheet-list">
          {!isFocused && !item.done && (
            <button type="button" onClick={() => close(onFocus)}>
              <span>现在练这个</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </button>
          )}
          {canRemove && (confirmRemove ? (
            <div className="tq-sheet-confirm">
              <span>从今日计划移出？</span>
              <button type="button" onClick={() => setConfirmRemove(false)}>保留</button>
              <button type="button" className="is-danger" onClick={() => close(onRemove)}>移出</button>
            </div>
          ) : (
            <button type="button" className="is-danger" onClick={() => { haptic(6); setConfirmRemove(true); }}>
              <span>移出今日计划</span>
            </button>
          ))}
        </div>
      </section>
    </div>,
    document.body,
  );
}
