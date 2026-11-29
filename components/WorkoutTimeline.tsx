'use client';

import Link from 'next/link';
import TrainingExercisePicker from './TrainingExercisePicker';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlanItem, SetRow } from '@/lib/types';
import type { OverloadAdvice } from '@/lib/progressive-overload';
import { buildHorizontalSlots, buildWorkoutTimeline, formatClock, formatHHMM } from '@/lib/timeline';
import { playCheckClick, playChime, playStepTick, unlockChime, useWakeLock } from '@/lib/rest-alert';
import { offlineFetch } from '@/lib/offline-api';
import { readOfflineSnapshot, readOutbox } from '@/lib/offline-store';
import EndTrainingButton from './EndTrainingButton';
import Icon from './ui/Icon';
import { preloadImage } from './ui/HalftoneImage';
import TimelineBlockActive, { type DemoMedia } from './TimelineBlockActive';
import HorizontalTimelineDock from './HorizontalTimelineDock';

function haptic(pattern: number | number[] = 8) {
  try { navigator.vibrate?.(pattern); } catch { /* iOS 网页无振动 */ }
}

const e1rm = (w: number, r: number) => (r <= 0 || r > 15 || w <= 0 ? 0 : r === 1 ? w : w * (1 + r / 30));

export type QuickRow = { key: string; title: string; sub: string; href: string };

export default function WorkoutTimeline({
  today,
  initialPlan,
  initialSession,
  initialSets,
  demonstrations,
  priorBest = {},
  overloadMap = {},
  quickRows = [],
}: {
  today: string;
  initialPlan: PlanItem[];
  initialSession: { id: number; startedAt: string; date?: string } | null;
  initialSets: SetRow[];
  demonstrations: Record<string, DemoMedia>;
  priorBest?: Record<string, number>;
  overloadMap?: Record<number, OverloadAdvice>;
  quickRows?: QuickRow[];
}) {
  const router = useRouter();
  const [plan, setPlan] = useState<PlanItem[]>(initialPlan);
  const [session, setSession] = useState(initialSession);
  const [sets, setSets] = useState<SetRow[]>(initialSets);
  const [demoMap, setDemoMap] = useState(demonstrations);
  const [activePlanId, setActivePlanId] = useState<number | null>(() => {
    const lastPid = initialSets.at(-1)?.plan_item_id;
    const last = initialPlan.find(p => p.id === lastPid && !p.done);
    return last?.id ?? initialPlan.find(p => !p.done)?.id ?? null;
  });
  const [lifting, setLifting] = useState<{ planItemId: number; startedAtMs: number } | null>(null);
  const [drafts, setDrafts] = useState<Record<number, { weight: string; reps: string }>>({});
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [addBusyId, setAddBusyId] = useState<string | null>(null);

  const lock = useRef(false);
  const restBuzzed = useRef<number | null>(null);
  const liftKey = `fitcheck-wt-lift:${today}`;

  useEffect(() => { setPlan(initialPlan); }, [initialPlan]);
  useEffect(() => { setSession(initialSession); }, [initialSession]);
  useEffect(() => { setSets(initialSets); }, [initialSets]);
  useEffect(() => { setDemoMap((c) => ({ ...demonstrations, ...c })); }, [demonstrations]);

  // 离线打开或存在未同步的本地记录时，立即用手机本地数据库覆盖缓存页里的旧快照
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [outbox, snap] = await Promise.all([readOutbox(), readOfflineSnapshot()]);
      if (cancelled || !snap) return;
      if (!navigator.onLine || outbox.length > 0) {
        setPlan(snap.plan);
        setSession(snap.activeSession);
        setSets(snap.currentSets);
        setDemoMap((c) => ({ ...c, ...snap.demoMap }));
        setActivePlanId((cur) => {
          if (snap.plan.some(p => p.id === cur && !p.done)) return cur;
          return snap.plan.find(p => !p.done)?.id ?? null;
        });
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    try {
      const raw = sessionStorage.getItem(liftKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { planItemId?: number; startedAtMs?: number };
        if (parsed.planItemId && parsed.startedAtMs) {
          setLifting({ planItemId: parsed.planItemId, startedAtMs: parsed.startedAtMs });
          setActivePlanId(parsed.planItemId);
        }
      }
    } catch { /* ignore */ }
    const onVis = () => {
      if (!document.hidden) setNowMs(Date.now());
    };
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [liftKey]);

  useWakeLock(Boolean(session || lifting));

  const clockMs = nowMs ?? Date.parse(`${today}T12:00:00`);
  const timeline = useMemo(() => buildWorkoutTimeline({
    plan,
    sets,
    activePlanItemId: activePlanId,
    liftingState: lifting,
    nowMs: clockMs,
  }), [plan, sets, activePlanId, lifting, clockMs]);

  // 组间歇到达目标时长轻响一次
  useEffect(() => {
    if (!timeline.lastSet || lifting || nowMs === null) return;
    const target = Math.max(15, timeline.lastSet.rest_sec || 90);
    if (timeline.liveRestSec >= target && timeline.liveRestSec <= target + 3 && restBuzzed.current !== timeline.lastSet.id) {
      restBuzzed.current = timeline.lastSet.id;
      haptic([24, 70, 24]);
      playChime();
    }
  }, [timeline.lastSet, timeline.liveRestSec, lifting, nowMs]);

  async function ensureSession(firstPlanItemId: number): Promise<{ id: number; startedAt: string; date?: string }> {
    if (session) return session;
    const res = await offlineFetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ guided: true, firstPlanItemId }),
    });
    const data = (await res.json()) as { session?: { id: number; started_at: string; date?: string }; error?: string };
    if (!res.ok || !data.session) throw new Error(data.error ?? '开始训练失败');
    const created = { id: data.session.id, startedAt: data.session.started_at, date: data.session.date };
    setSession(created);
    return created;
  }

  function leaveTraining() {
    try { sessionStorage.removeItem(liftKey); } catch { /* ignore */ }
    setLifting(null);
    router.replace('/body');
    router.refresh();
  }

  async function handleStartLift(planItemId: number) {
    if (busy || lifting) return;
    unlockChime();
    setErr('');
    try {
      await ensureSession(planItemId);
      const next = { planItemId, startedAtMs: Date.now() };
      setLifting(next);
      setActivePlanId(planItemId);
      setNowMs(next.startedAtMs);
      playStepTick();
      haptic(12);
      try { sessionStorage.setItem(liftKey, JSON.stringify(next)); } catch { /* ignore */ }
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  function handleCancelLift() {
    setLifting(null);
    try { sessionStorage.removeItem(liftKey); } catch { /* ignore */ }
    haptic(6);
  }

  function valuesFor(planItemId: number, fallbackWeight: number, fallbackReps: number) {
    const d = drafts[planItemId];
    return {
      weight: d?.weight ?? String(fallbackWeight),
      reps: d?.reps ?? String(fallbackReps),
    };
  }

  async function handleFinishSet(planItemId: number, fallbackWeight: number, fallbackReps: number) {
    if (lock.current) return;
    const p = plan.find((entry) => entry.id === planItemId);
    if (!p) return;
    const { weight, reps } = valuesFor(planItemId, fallbackWeight, fallbackReps);
    const wVal = Number(weight);
    const rVal = Number(reps);
    if (weight === '' || !Number.isFinite(wVal) || wVal < 0 || wVal > 1000 || !Number.isInteger(rVal) || rVal < 1 || rVal > 1000) {
      setErr('请输入有效的重量和次数');
      return;
    }
    lock.current = true;
    setBusy(true);
    setErr('');
    unlockChime();
    const prior = priorBest[p.exercise_id] ?? 0;
    const isPr = prior > 0 && e1rm(wVal, rVal) > prior + 0.05;
    playCheckClick(isPr);
    haptic(isPr ? [16, 45, 26] : 14);
    const prevSets = sets;
    const prevLifting = lifting;
    try {
      const active = await ensureSession(planItemId);
      const now = Date.now();
      const prev = timeline.lastSet;
      const prevEndMs = prev ? Date.parse(prev.created_at) : Date.parse(active.startedAt);
      const isThisLift = prevLifting?.planItemId === planItemId;
      const liftStart = isThisLift ? prevLifting.startedAtMs : null;
      const actualRest = prev ? Math.max(0, Math.round(((liftStart ?? now) - prevEndMs) / 1000)) : undefined;
      const durationSec = liftStart ? Math.max(1, Math.round((now - liftStart) / 1000)) : 0;
      const setIndex = prevSets.filter((s) => s.plan_item_id === planItemId).length + 1;

      // 完组瞬间乐观落组并立刻切入组间休息，零等待延迟
      const optimistic: SetRow = {
        id: -now,
        session_id: active.id,
        plan_item_id: p.id,
        exercise_id: p.exercise_id,
        exercise_name: p.name,
        body_part: p.body_part,
        target: p.target,
        set_index: setIndex,
        weight: wVal,
        reps: rVal,
        duration_sec: durationSec,
        rest_sec: p.rest_sec,
        actual_rest_sec: null,
        created_at: new Date(now).toISOString(),
      };
      const nextOptimisticSets = prev && actualRest != null
        ? [...prevSets.map((s) => (s.id === prev.id ? { ...s, actual_rest_sec: actualRest } : s)), optimistic]
        : [...prevSets, optimistic];
      setSets(nextOptimisticSets);
      setLifting(null);
      try { sessionStorage.removeItem(liftKey); } catch { /* ignore */ }
      setNowMs(now);

      const res = await offlineFetch('/api/session/set', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: active.id,
          chooseExercise: true,
          freeMode: false,
          planItemId: p.id,
          setIndex,
          exerciseId: p.exercise_id,
          exerciseName: p.name,
          bodyPart: p.body_part,
          target: p.target,
          weight: wVal,
          reps: rVal,
          durationSec,
          restSec: p.rest_sec,
          previousSetId: prev?.id,
          previousRestSec: actualRest,
        }),
      });
      const result = (await res.json()) as { sets?: SetRow[]; ended?: boolean; completedPlanIds: number[]; error?: string };
      if (!res.ok || !result.sets) throw new Error(result.error || '保存失败，请重试');
      setSets(result.sets);
      setNowMs(Date.now());
      const completed = new Set(result.completedPlanIds);
      setPlan(cur => cur.map(item => completed.has(item.id) ? { ...item, done: 1 } : item));
      if (result.ended) leaveTraining();
      else if (completed.has(p.id)) {
        const next = plan.find(item => !item.done && !completed.has(item.id));
        if (next) setActivePlanId(next.id);
      }
    } catch (e) {
      setSets(prevSets);
      setLifting(prevLifting);
      if (prevLifting) {
        try { sessionStorage.setItem(liftKey, JSON.stringify(prevLifting)); } catch { /* ignore */ }
      }
      setErr((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function handleEditSet(id: number, weight: number, reps: number) {
    const res = await offlineFetch('/api/session/set', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, weight, reps }),
    });
    const data = (await res.json()) as { set?: SetRow; error?: string };
    if (!res.ok || !data.set) { setErr(data.error || '修改失败'); return; }
    setSets((cur) => cur.map((s) => (s.id === data.set!.id ? data.set! : s)));
    haptic(8);
  }

  async function handleDeleteSet(id: number) {
    const res = await offlineFetch(`/api/session/set?id=${id}&live=1`, { method: 'DELETE' });
    const data = (await res.json()) as { allSets?: SetRow[]; error?: string };
    if (!res.ok) { setErr(data.error || '删除失败'); return; }
    setSets(data.allSets ?? sets.filter((s) => s.id !== id));
    haptic(8);
  }

  async function removePlanItem(id: number) {
    haptic(6);
    if (activePlanId === id) {
      const idx = slots.findIndex((s) => s.cards[0]?.planItemId === id);
      const neighbor = slots[idx - 1]?.cards[0]?.planItemId ?? slots[idx + 1]?.cards[0]?.planItemId ?? null;
      setActivePlanId(neighbor);
    }
    setPlan((cur) => cur.filter((p) => p.id !== id));
    await offlineFetch(`/api/plan?id=${id}`, { method: 'DELETE' });
    if (navigator.onLine) router.refresh();
  }

  async function addExercise(exerciseId: string) {
    if (addBusyId) return;
    setAddBusyId(exerciseId);
    setErr('');
    try {
      const planDate = session?.date ?? plan[0]?.date ?? today;
      const res = await offlineFetch('/api/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ exerciseId, date: planDate }),
      });
      const data = (await res.json()) as { item?: PlanItem; demonstration?: DemoMedia; error?: string };
      if (!res.ok || !data.item) throw new Error(data.error || '添加失败');
      setPlan((cur) => (cur.some((p) => p.id === data.item!.id) ? cur : [...cur, data.item!]));
      if (data.demonstration) setDemoMap((cur) => ({ ...cur, [data.item!.exercise_id]: data.demonstration! }));
      setAddOpen(false);
      setActivePlanId(data.item.id);
      haptic(8);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setAddBusyId(null);
    }
  }

  function persistOrder(next: PlanItem[]) {
    void offlineFetch('/api/plan', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reorder: next.map((p) => p.id), date: session?.date ?? next[0]?.date ?? today }),
    }).catch(() => {});
  }

  const { slots } = useMemo(
    () => buildHorizontalSlots(timeline, null, clockMs),
    [timeline, clockMs],
  );

  // 空闲时预热当前卡左右相邻动作的雕塑示意图，切卡瞬间零延迟出图
  useEffect(() => {
    const idx = slots.findIndex((s) => s.cards[0]?.planItemId === activePlanId);
    const center = idx >= 0 ? idx : 0;
    const neighbors = [slots[center - 1], slots[center + 1], slots[center + 2]]
      .map((s) => s?.cards[0]?.exerciseId)
      .filter((id): id is string => Boolean(id));
    if (neighbors.length === 0) return;
    const run = () => {
      for (const exId of neighbors) preloadImage(demoMap[exId]?.image);
    };
    const win = window as Partial<Window>;
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(run, { timeout: 500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 150);
    return () => window.clearTimeout(t);
  }, [slots, activePlanId, demoMap]);

  function handleReorderCard(draggedId: number, targetIdx: number) {
    const firstFutureIdx = slots.findIndex((s) => s.isProjected && s.cards[0]?.planItemId !== lifting?.planItemId);
    if (firstFutureIdx < 0) return;
    const ids = slots.map((s) => s.cards[0]?.planItemId).filter((id): id is number => id != null);
    const fromIdx = ids.indexOf(draggedId);
    // 已练过的历史动作锁定在真实时间轴上，仅允许调整当前时间点之后的待练动作顺序
    if (fromIdx < firstFutureIdx) return;
    const clampedTarget = Math.max(firstFutureIdx, Math.min(ids.length - 1, targetIdx));
    if (clampedTarget === fromIdx) return;
    const nextIds = [...ids];
    if (!slots[fromIdx].isProjected || draggedId === lifting?.planItemId) return;
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(clampedTarget, 0, moved);
    const byId = new Map(plan.map((p) => [p.id, p]));
    const reordered = nextIds.map((id) => byId.get(id)).filter((p): p is PlanItem => Boolean(p));
    if (reordered.length > 0) {
      const arranged = [...plan.filter(item => !nextIds.includes(item.id)), ...reordered];
      setPlan(arranged);
      persistOrder(arranged);
      setActivePlanId(draggedId);
    }
    haptic(10);
  }

  const allCards = slots.flatMap((s) => s.cards);
  const focusedCard = allCards.find((c) => c.planItemId === activePlanId) ?? allCards[0] ?? null;
  const activeIdx = Math.max(0, plan.findIndex((p) => p.id === focusedCard?.planItemId));
  const nextItem = focusedCard
    ? plan.slice(activeIdx + 1).find((p) => !p.done)
      ?? plan.find((p) => !p.done && p.id !== focusedCard.planItemId)
      ?? null
    : plan.find((p) => !p.done) ?? null;
  const nextMedia = nextItem ? demoMap[nextItem.exercise_id] : undefined;
  const focusedVals = focusedCard ? valuesFor(focusedCard.planItemId, focusedCard.weight, focusedCard.reps) : { weight: '0', reps: '10' };
  const focusedMedia = focusedCard ? demoMap[focusedCard.exerciseId] : undefined;
  const focusedCount = focusedCard ? sets.filter((s) => s.plan_item_id === focusedCard.planItemId).length : 0;
  const isLiftingFocused = Boolean(focusedCard && lifting?.planItemId === focusedCard.planItemId);
  const liftingCard = lifting ? allCards.find((c) => c.planItemId === lifting.planItemId) : undefined;
  const isSwitching = Boolean(focusedCard && timeline.lastSet && timeline.lastSet.exercise_id !== focusedCard.exerciseId);
  const startedAtText = session ? formatHHMM(Date.parse(session.startedAt)) : '';
  const totalLiftText = timeline.totalLiftSec > 0 ? ` · 力训 ${formatClock(timeline.totalLiftSec)}` : '';

  return (
    <section className={focusedCard ? 'wt-shell is-focus' : 'wt-shell'}>
      {err && <p className="start-err" role="alert">{err}</p>}

      {session ? (
        <div className="free-live-strip">
          <div className="free-live-info">
            <i aria-hidden="true" />
            <span>{startedAtText} 开始 · {timeline.totalSets} 组{totalLiftText}</span>
          </div>
          <EndTrainingButton
            sessionId={session.id}
            completedSets={timeline.totalSets}
            disabled={busy}
            onEnded={leaveTraining}
          />
        </div>
      ) : null}

      {focusedCard ? (
        <>
          <div className="tn-head">
            <span className="tn-count">动作 <b>{activeIdx + 1}</b> / {Math.max(1, plan.length)}</span>
            <button type="button" className="tn-plan-btn" onClick={() => { setPlanOpen(true); haptic(4); }}>计划</button>
          </div>
          <div className="tn-segs" aria-label="动作进度">
            {plan.map((p) => (
              <button
                key={p.id}
                type="button"
                className="tn-seg"
                data-state={p.done ? 'done' : p.id === focusedCard.planItemId ? 'now' : 'next'}
                aria-label={`${p.name}${p.done ? ' 已完成' : ''}`}
                onClick={() => { setActivePlanId(p.id); haptic(4); }}
              />
            ))}
          </div>

          <div className="wt-stage-box tn-stage">
            <div className="wt-stage-head is-centered">
              <h2>{focusedCard.name}</h2>
            </div>
            <TimelineBlockActive
              key={focusedCard.planItemId}
              block={focusedCard}
              media={focusedMedia}
              overload={overloadMap[focusedCard.planItemId]}
              weight={focusedVals.weight}
              reps={focusedVals.reps}
              completed={Boolean(plan.find(p => p.id === focusedCard.planItemId)?.done)}
              nextSetNumber={focusedCount + 1}
              isLiftingThis={isLiftingFocused}
              isLiftingOther={Boolean(lifting && !isLiftingFocused)}
              liftingExerciseName={liftingCard?.name}
              hasPriorSet={Boolean(timeline.lastSet)}
              isSwitching={isSwitching}
              liveRestSec={timeline.liveRestSec}
              liveLiftSec={timeline.liveLiftSec}
              busy={busy}
              onWeightChange={(w) => setDrafts((c) => ({ ...c, [focusedCard.planItemId]: { ...focusedVals, weight: w } }))}
              onRepsChange={(r) => setDrafts((c) => ({ ...c, [focusedCard.planItemId]: { ...focusedVals, reps: r } }))}
              onStartLift={() => void handleStartLift(focusedCard.planItemId)}
              onCancelLift={handleCancelLift}
              onFinishSet={() => void handleFinishSet(focusedCard.planItemId, focusedCard.weight, focusedCard.reps)}
              onJumpToLifting={() => { if (lifting) setActivePlanId(lifting.planItemId); }}
              onEditSet={handleEditSet}
              onDeleteSet={handleDeleteSet}
            />
          </div>

          {nextItem && (
            <button type="button" className="tn-next" onClick={() => { setActivePlanId(nextItem.id); haptic(4); }}>
              <span className="tn-next-thumb">
                {nextMedia?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={nextMedia.image} alt="" />
                ) : null}
              </span>
              <span className="tn-next-txt">
                <small>下一个</small>
                <b>{nextItem.name}</b>
              </span>
              <span className="tn-next-meta">
                {nextItem.sets} × {nextItem.reps}{nextItem.weight > 0 ? ` · ${nextItem.weight} kg` : ''}
              </span>
              <Icon name="chevron-right" size={16} className="tn-next-chev" />
            </button>
          )}
        </>
      ) : (
        <div className="empty-plan">
          <b>{plan.some(p => p.done) ? '今日计划已完成' : '今天还没有训练动作'}</b>
          <button type="button" className="ghost-pill" onClick={() => setAddOpen(true)}>{plan.some(p => p.done) ? '加练' : '从动作库选动作'}</button>
        </div>
      )}

      {quickRows.length > 0 && (
        <section className="done-section" aria-label="其他记录">
          <h2 className="v-section-title"><span>语音与文字记录</span></h2>
          <div className="v-rows">
            {quickRows.map((row) => (
              <Link key={row.key} href={row.href} className="v-row">
                <span><b>{row.title}</b><small>{row.sub}</small></span>
                <Icon name="chevron-right" size={18} className="row-chev" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {planOpen && (
        <div className="demo-sheet tn-plan-sheet" role="dialog" aria-modal="true" aria-label="今日计划" onClick={() => setPlanOpen(false)}>
          <div className="demo-card" onClick={(e) => e.stopPropagation()}>
            <div className="demo-card-head">
              <b>今日计划</b>
              <span className="tn-plan-actions">
                <button type="button" className="chip" onClick={() => { setPlanOpen(false); setAddOpen(true); }}>+ 加动作</button>
                <button type="button" className="chip" onClick={() => setPlanOpen(false)}>关闭</button>
              </span>
            </div>
            <p className="tn-plan-hint">点动作或卡片切换 · 长按拖动排序 · × 移出</p>
            <div className="tn-plan-chips" aria-label="切换动作">
              {plan.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  data-active={p.id === focusedCard?.planItemId || undefined}
                  onClick={() => { setActivePlanId(p.id); setPlanOpen(false); haptic(4); }}
                >
                  {i + 1} {p.name}
                </button>
              ))}
            </div>
            <HorizontalTimelineDock
              slots={slots}
              activePlanId={focusedCard?.planItemId ?? null}
              liftingPlanId={lifting?.planItemId ?? null}
              liveLiftSec={timeline.liveLiftSec}
              demoMap={demoMap}
              nowReady={nowMs !== null}
              onSelect={(id) => { setActivePlanId(id); setPlanOpen(false); haptic(5); }}
              onReorder={handleReorderCard}
              onRemove={(id) => void removePlanItem(id)}
              onOpenAdd={() => { setPlanOpen(false); setAddOpen(true); }}
            />
          </div>
        </div>
      )}

      {addOpen && <TrainingExercisePicker busyId={addBusyId} onClose={() => setAddOpen(false)}
        actionLabel={id => plan.some(p => p.exercise_id === id && !p.done) ? '已在计划' : '加入'}
        onChoose={id => {
          const existing = plan.find(p => p.exercise_id === id && !p.done);
          if (!existing) { void addExercise(id); return; }
          setActivePlanId(existing.id);
          setAddOpen(false);
        }} error={err} />}
    </section>
  );
}
