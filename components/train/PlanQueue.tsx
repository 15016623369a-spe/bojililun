'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { PlanItem } from '@/lib/types';

function haptic(ms: number | number[] = 6) { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } }

const HOLD_MS = 320;
const SLOP = 8;

type Drag = { id: number; from: number; to: number; dy: number; rowH: number; pointer: number; startY: number };

/**
 * 今日计划：列出全部动作。长按一张卡片把它拎起来，上下拖动换训练顺序，松手落位；轻点打开调整抽屉。
 * 已练完的和正在力训的动作不能拖，但仍可点开调整。
 */
export default function PlanQueue({
  plan,
  focusedId,
  liftingId,
  doneCounts,
  thumbs,
  onSelect,
  onReorder,
  onAdd,
}: {
  plan: PlanItem[];
  focusedId: number | null;
  liftingId: number | null;
  doneCounts: Record<number, number>;
  thumbs: Record<string, string | undefined>;
  onSelect: (id: number, el: HTMLElement) => void;
  onReorder: (ids: number[]) => void;
  onAdd: () => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [settling, setSettling] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const press = useRef<{ id: number; idx: number; x: number; y: number; pointer: number; timer: number; el: HTMLElement } | null>(null);
  const swallowClick = useRef(false);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  // 拖动时禁止页面跟着滚（iOS 需要非被动的 touchmove 才能拦住）
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const block = (event: TouchEvent) => { if (dragRef.current) event.preventDefault(); };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, []);

  useEffect(() => () => { if (press.current) window.clearTimeout(press.current.timer); }, []);

  const draggable = (item: PlanItem) => !item.done && item.id !== liftingId;

  function down(event: ReactPointerEvent<HTMLElement>, item: PlanItem, idx: number) {
    if (event.button !== 0 || !draggable(item) || plan.length < 2) return;
    const el = event.currentTarget;
    const pointer = event.pointerId;
    const startY = event.clientY;
    const timer = window.setTimeout(() => {
      const rows = list.current?.querySelectorAll<HTMLElement>(':scope > li.tq-q-row');
      const a = rows?.[0]?.getBoundingClientRect();
      const b = rows?.[1]?.getBoundingClientRect();
      const rowH = a && b ? b.top - a.top : el.getBoundingClientRect().height + 8;
      try { el.setPointerCapture(pointer); } catch { /* 指针已抬起 */ }
      haptic(14);
      swallowClick.current = true;
      setDrag({ id: item.id, from: idx, to: idx, dy: 0, rowH, pointer, startY });
    }, HOLD_MS);
    press.current = { id: item.id, idx, x: event.clientX, y: startY, pointer, timer, el };
  }

  function move(event: ReactPointerEvent<HTMLElement>) {
    const p = press.current;
    const d = dragRef.current;
    if (d && d.pointer === event.pointerId) {
      const dy = event.clientY - d.startY;
      const to = Math.max(0, Math.min(plan.length - 1, d.from + Math.round(dy / d.rowH)));
      if (to !== d.to) haptic(4);
      setDrag({ ...d, dy, to });
      return;
    }
    if (p && p.pointer === event.pointerId && (Math.abs(event.clientX - p.x) > SLOP || Math.abs(event.clientY - p.y) > SLOP)) {
      window.clearTimeout(p.timer);
      press.current = null;
    }
  }

  function up(event: ReactPointerEvent<HTMLElement>) {
    const p = press.current;
    if (p && p.pointer === event.pointerId) { window.clearTimeout(p.timer); press.current = null; }
    const d = dragRef.current;
    if (!d || d.pointer !== event.pointerId) return;
    setDrag(null);
    setSettling(d.id);
    window.setTimeout(() => setSettling(null), 380);
    if (d.to !== d.from) {
      const ids = plan.map((item) => item.id);
      const [moved] = ids.splice(d.from, 1);
      ids.splice(d.to, 0, moved);
      haptic([8, 30, 8]);
      onReorder(ids);
    }
  }

  function shiftOf(idx: number) {
    if (!drag || idx === drag.from) return 0;
    if (drag.from < drag.to && idx > drag.from && idx <= drag.to) return -drag.rowH;
    if (drag.from > drag.to && idx < drag.from && idx >= drag.to) return drag.rowH;
    return 0;
  }

  const total = plan.reduce((sum, item) => sum + item.sets, 0);
  const left = plan.filter((item) => !item.done).length;

  return (
    <section className="tq-section tq-queue" aria-label="今日计划">
      <h3 className="tq-sec">
        <i aria-hidden="true" />
        <b>今日计划</b>
        <span>{left > 0 ? `还剩 ${left} 个，共 ${total} 组` : `${plan.length} 个动作都练完了`}</span>
      </h3>
      <ol ref={list} className="tq-q-list" data-dragging={drag ? '' : undefined}>
        {plan.map((item, idx) => {
          const done = doneCounts[item.id] ?? 0;
          const isDrag = drag?.id === item.id;
          const state = item.done ? 'done' : item.id === liftingId ? 'lifting' : item.id === focusedId ? 'now' : 'next';
          const thumb = thumbs[item.exercise_id];
          return (
            <li
              key={item.id}
              className="tq-q-row"
              data-state={state}
              data-drag={isDrag || undefined}
              data-settling={settling === item.id || undefined}
              style={{ transform: isDrag ? `translateY(${drag!.dy}px) scale(1.035)` : `translateY(${shiftOf(idx)}px)` }}
            >
              <button
                type="button"
                className="tq-q-card"
                aria-label={`${idx + 1}. ${item.name}，${item.sets} 组 × ${item.reps} 次${item.weight > 0 ? `，${item.weight} 公斤` : ''}。轻点调整${draggable(item) ? '，长按拖动排序' : ''}`}
                onPointerDown={(e) => down(e, item, idx)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                  if (swallowClick.current) { swallowClick.current = false; return; }
                  haptic(4);
                  onSelect(item.id, e.currentTarget);
                }}
              >
                <span className="tq-q-idx" aria-hidden="true">
                  {item.done
                    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                    : idx + 1}
                </span>
                <span className="tq-q-thumb" aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {thumb ? <img src={thumb} alt="" draggable={false} /> : null}
                </span>
                <span className="tq-q-text">
                  <b>{item.name}{item.supplemental ? <i className="tq-q-extra">加练</i> : null}</b>
                  <span className="tq-q-nums">
                    <span className="tq-num"><b>{item.sets}</b><small>组</small></span>
                    <span className="tq-times">×</span>
                    <span className="tq-num"><b>{item.reps}</b><small>次</small></span>
                    {item.weight > 0
                      ? <span className="tq-num"><b>{item.weight}</b><small>kg</small></span>
                      : <span className="tq-q-wt">{item.equipment === 'body weight' ? '自重' : '重量待定'}</span>}
                  </span>
                </span>
                <span className="tq-q-meta">
                  {state === 'lifting' ? <span className="tq-pill is-coral"><i className="tq-live-dot" aria-hidden="true" />力训中</span>
                    : state === 'now' ? <span className="tq-pill is-lemon">{done > 0 ? `${done}/${item.sets}` : '当前'}</span>
                      : done > 0 && !item.done ? <span className="tq-pill">{done}/{item.sets}</span>
                        : null}
                  {draggable(item) && plan.length > 1 && (
                    <span className="tq-q-grip" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
        <li className="tq-q-add">
          <button type="button" onClick={onAdd}>
            <span aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
            加动作
          </button>
        </li>
      </ol>
      {plan.length > 1 && <p className="tq-hint">长按拖动可以换顺序</p>}
    </section>
  );
}
