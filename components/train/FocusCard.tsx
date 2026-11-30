'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { SetRow } from '@/lib/types';
import type { OverloadAdvice } from '@/lib/progressive-overload';
import { formatClock } from '@/lib/timeline';
import type { DemoMedia } from '../TimelineBlockActive';

export type FocusPhase = 'ready' | 'lifting' | 'rest' | 'done';

function haptic(ms = 6) { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } }

/**
 * 训练中的焦点块，照回顾页的数据块做：冷银灰块、粗体读数、组数像回顾的周柱一格一格排开。
 * 准备 → 力训（整块翻成墨色，和回顾的选中态一样）→ 组间休息（条形码柱随时间走完）→ 准备下一组。
 */
export default function FocusCard({
  phase,
  name,
  kicker,
  targetLabel,
  media,
  setNumber,
  plannedSets,
  doneSets,
  weight,
  reps,
  bodyweight,
  liveLiftSec,
  liveRestSec,
  restTargetSec,
  isSwitching,
  overload,
  busy,
  liftingOtherName,
  nextName,
  sets,
  onStart,
  onFinish,
  onCancel,
  onQuickLog,
  onEditValues,
  onAdjustRest,
  onApplyOverload,
  onJumpToLifting,
  onNext,
  onEditSet,
  onDeleteSet,
}: {
  phase: FocusPhase;
  name: string;
  kicker: string;
  targetLabel?: string;
  media?: DemoMedia;
  setNumber: number;
  plannedSets: number;
  doneSets: number;
  weight: number;
  reps: number;
  /** 自重动作：重量为 0 时写「自重」，否则写「待定」 */
  bodyweight: boolean;
  liveLiftSec: number;
  liveRestSec: number;
  restTargetSec: number;
  isSwitching: boolean;
  overload?: OverloadAdvice;
  busy: boolean;
  liftingOtherName?: string;
  nextName?: string;
  sets: SetRow[];
  onStart: () => void;
  onFinish: () => void;
  onCancel: () => void;
  onQuickLog: () => void;
  onEditValues: () => void;
  onAdjustRest: (deltaSec: number) => void;
  onApplyOverload: () => void;
  onJumpToLifting: () => void;
  onNext: () => void;
  onEditSet: (id: number, weight: number, reps: number) => Promise<void>;
  onDeleteSet: (id: number) => Promise<void>;
}) {
  const remain = restTargetSec - liveRestSec;
  const over = remain < 0;
  const restLeftPct = Math.max(0, Math.min(100, (remain / Math.max(1, restTargetSec)) * 100));
  const weightText = weight > 0 ? String(weight) : bodyweight ? '自重' : '待定';
  const blocks = Math.max(plannedSets, doneSets + (phase === 'done' ? 0 : 1));

  // 倒计时走完那一刻轻震一下（提示音由外层负责）
  const buzzed = useRef(false);
  useEffect(() => {
    if (phase !== 'rest') { buzzed.current = false; return; }
    if (over && !buzzed.current) { buzzed.current = true; haptic(12); }
  }, [phase, over]);

  const [editing, setEditing] = useState<{ id: number; weight: string; reps: string } | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  async function saveEdit() {
    if (!editing || editBusy) return;
    const w = Number(editing.weight);
    const r = Number(editing.reps);
    if (!Number.isFinite(w) || w < 0 || w > 1000 || !Number.isInteger(r) || r < 1 || r > 1000) return;
    setEditBusy(true);
    try { await onEditSet(editing.id, w, r); setEditing(null); } finally { setEditBusy(false); }
  }
  async function removeSet(id: number) {
    if (editBusy) return;
    setEditBusy(true);
    try { await onDeleteSet(id); setEditing(null); } finally { setEditBusy(false); }
  }

  const statusPill = phase === 'lifting'
    ? <span className="tq-pill is-live"><i className="tq-live-dot" aria-hidden="true" />力训中</span>
    : phase === 'rest'
      ? (over ? <span className="tq-pill is-lemon">可以开始了</span> : <span className="tq-pill is-mist">{isSwitching ? '换项休息' : '组间休息'}</span>)
      : phase === 'done'
        ? <span className="tq-pill">已练完</span>
        : targetLabel ? <span className="tq-pill">{targetLabel}</span> : null;

  // 读数：重量 × 次数，点按打开调整抽屉
  const readout = (size: 'big' | 'small') => (
    <button type="button" className={`tq-readout is-${size}`} onClick={() => { haptic(4); onEditValues(); }}
      aria-label={`第 ${setNumber} 组 ${weightText}${weight > 0 ? ' 公斤' : ''} ${reps} 次，点按调整`}>
      <span className="tq-num" data-empty={weight > 0 || bodyweight ? undefined : ''}><b>{weightText}</b>{weight > 0 && <small>kg</small>}</span>
      <span className="tq-times" aria-hidden="true">×</span>
      <span className="tq-num"><b>{reps}</b><small>次</small></span>
      <svg className="tq-edit-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
    </button>
  );

  return (
    <>
      <div className="tq-focus-wrap" data-phase={phase}>
      {/* 力训时卡片背后的珊瑚色光团，随呼吸明暗；卡片是半透明毛玻璃，透出这团光 */}
      <div className="tq-aura" aria-hidden="true" />
      <article className="tq-focus" data-phase={phase} aria-live="polite">
        <header className="tq-f-head">
          <div className="tq-f-titles">
            <p><span>{kicker}</span>{statusPill}</p>
            <h2>{name}</h2>
          </div>
          {media?.image && (
            <span className="tq-photo" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={media.image} alt="" draggable={false} />
            </span>
          )}
        </header>

        {/* 每次换态，读数区整体换一遍；块的底色同时过渡 */}
        <div className="tq-f-main" key={phase}>
          {phase === 'lifting' ? (
            <>
              <span className="tq-label">第 {setNumber} 组</span>
              <b className="tq-clock" role="timer">{formatClock(liveLiftSec)}</b>
              {readout('small')}
            </>
          ) : phase === 'rest' ? (
            <>
              <span className="tq-label">{over ? '已多休息' : '还要休息'}</span>
              <div className="tq-rest-row">
                <b className="tq-clock" role="timer">{over ? `+${formatClock(-remain)}` : formatClock(remain)}</b>
                <span className="tq-rest-adj">
                  <button type="button" onClick={() => { haptic(5); onAdjustRest(-15); }} aria-label="少休息 15 秒">−15</button>
                  <button type="button" onClick={() => { haptic(5); onAdjustRest(15); }} aria-label="多休息 15 秒">+15</button>
                </span>
              </div>
              <div className="tq-rest-bar" data-over={over || undefined} aria-hidden="true">
                <span style={{ width: `${over ? 100 : restLeftPct}%` }} />
              </div>
              <div className="tq-next-line">
                <span className="tq-label">下一组</span>
                {readout('small')}
              </div>
            </>
          ) : phase === 'done' ? (
            <div className="tq-done">
              <span className="tq-done-check" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              </span>
              <span className="tq-num"><b>{doneSets}</b><small>组练完</small></span>
            </div>
          ) : (
            <div className="tq-ready">
              <div className="tq-ready-text">
                <span className="tq-label">第 {setNumber} 组</span>
                {readout('big')}
                {overload && (
                  <button type="button" className="tq-overload" data-kind={overload.kind}
                    data-applied={Math.abs(weight - overload.suggestedWeight) < 0.01 || undefined}
                    title={overload.detail} onClick={() => { haptic(); onApplyOverload(); }}>
                    {Math.abs(weight - overload.suggestedWeight) < 0.01 && overload.kind === 'increase'
                      ? `已采纳 ${overload.suggestedWeight} kg`
                      : overload.badge}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 组数格：像回顾的周柱，练完的是条形码，当前这组柠檬黄 */}
        <ol className="tq-blocks" style={{ '--n': blocks } as CSSProperties} aria-label={`已完成 ${doneSets} / ${plannedSets} 组`}>
          {Array.from({ length: blocks }, (_, i) => (
            <li key={i} data-state={i < doneSets ? 'done' : i === doneSets && phase !== 'done' ? 'now' : undefined}>
              <i />
              <span>{i + 1}</span>
            </li>
          ))}
        </ol>

        <footer className="tq-actions">
          {phase === 'lifting' ? (
            <>
              <button type="button" className="tq-btn is-quiet" onClick={onCancel}>取消</button>
              <button type="button" className="tq-btn is-lemon" disabled={busy} onClick={onFinish}>
                {busy ? <span className="tq-spin" aria-hidden="true" /> : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                )}
                完成第 {setNumber} 组
              </button>
            </>
          ) : liftingOtherName ? (
            <button type="button" className="tq-btn is-ink" onClick={onJumpToLifting}>
              <i className="tq-live-dot" aria-hidden="true" />回到 {liftingOtherName} {formatClock(liveLiftSec)}
            </button>
          ) : phase === 'done' ? (
            nextName ? (
              <button type="button" className="tq-btn is-ink" onClick={onNext}>下一个：{nextName}</button>
            ) : null
          ) : (
            <>
              <button type="button" className="tq-btn is-quiet" disabled={busy} onClick={onQuickLog}>直接记</button>
              <button type="button" className="tq-btn is-ink" disabled={busy} onClick={onStart}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.8v14.4L19.5 12 7 4.8Z" /></svg>
                开始第 {setNumber} 组
              </button>
            </>
          )}
        </footer>
      </article>
      </div>

      {sets.length > 0 && (
        <section className="tq-section" aria-label="这个动作的记录">
          <h3 className="tq-sec"><b>本次记录</b><span>{sets.length} 组 · 点一组可改</span></h3>
          <ol className="tq-tile tq-sets">
            {sets.map((s) => (
              <li key={s.id} data-open={editing?.id === s.id || undefined}>
                <button type="button" className="tq-set-row" disabled={s.id < 0}
                  onClick={() => setEditing((cur) => (cur?.id === s.id ? null : { id: s.id, weight: String(s.weight), reps: String(s.reps) }))}>
                  <span className="tq-set-idx">{s.set_index}</span>
                  <span className="tq-num">
                    {s.weight > 0 ? <><b>{s.weight}</b><small>kg</small></> : <b className="is-mute">{bodyweight ? '自重' : '—'}</b>}
                    <span className="tq-times">×</span><b>{s.reps}</b><small>次</small>
                  </span>
                  <small className="tq-set-dur">{s.duration_sec > 0 ? formatClock(s.duration_sec) : ''}</small>
                </button>
                {editing?.id === s.id && (
                  <div className="tq-set-edit">
                    <label><input type="number" inputMode="decimal" step="0.5" min="0" aria-label="重量" value={editing.weight}
                      onChange={(e) => setEditing({ ...editing, weight: e.target.value })} /><em>kg</em></label>
                    <label><input type="number" inputMode="numeric" step="1" min="1" aria-label="次数" value={editing.reps}
                      onChange={(e) => setEditing({ ...editing, reps: e.target.value })} /><em>次</em></label>
                    <button type="button" className="is-del" disabled={editBusy} onClick={() => void removeSet(s.id)}>删除</button>
                    <button type="button" className="is-save" disabled={editBusy} onClick={() => void saveEdit()}>保存</button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
