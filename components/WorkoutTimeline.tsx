'use client';

import Link from 'next/link';
import TrainingExercisePicker from './TrainingExercisePicker';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlanItem, SetRow } from '@/lib/types';
import type { OverloadAdvice } from '@/lib/progressive-overload';
import { buildHorizontalSlots, buildWorkoutTimeline, formatClock, formatHHMM } from '@/lib/timeline';
import { TARGET_LABEL } from '@/lib/exercise-label';
import { playCheckClick, playChime, playStepTick, unlockChime, useWakeLock } from '@/lib/rest-alert';
import { offlineFetch } from '@/lib/offline-api';
import { readOfflineSnapshot, readOutbox } from '@/lib/offline-store';
import EndTrainingButton from './EndTrainingButton';
import Icon from './ui/Icon';
import { preloadImage } from './ui/HalftoneImage';
import type { DemoMedia } from './TimelineBlockActive';
import FocusCard, { type FocusPhase } from './train/FocusCard';
import PlanQueue from './train/PlanQueue';
import PlanItemSheet, { type PlanItemPatch } from './train/PlanItemSheet';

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
  daySummary = { sets: 0, volume: 0, liftSec: 0, durationMin: 0 },
  loggedPlanIds = [],
}: {
  today: string;
  initialPlan: PlanItem[];
  initialSession: { id: number; startedAt: string; date?: string } | null;
  initialSets: SetRow[];
  demonstrations: Record<string, DemoMedia>;
  priorBest?: Record<string, number>;
  overloadMap?: Record<number, OverloadAdvice>;
  quickRows?: QuickRow[];
  /** 今天所有训练（含已结束的）的合计，结算卡用 */
  daySummary?: { sets: number; volume: number; liftSec: number; durationMin: number };
  /** 今天任意一节里练过的计划动作（结束训练时它们算练完，其余移出计划，同服务端） */
  loggedPlanIds?: number[];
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
  const [editId, setEditId] = useState<number | null>(null);
  // 组间休息临时加减的秒数，只对刚完成的那一组有效
  const [restBonus, setRestBonus] = useState<{ setId: number; sec: number } | null>(null);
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

  const restTargetSec = timeline.lastSet
    ? Math.max(15, (timeline.lastSet.rest_sec || 90) + (restBonus?.setId === timeline.lastSet.id ? restBonus.sec : 0))
    : 90;

  // 组间歇到达目标时长轻响一次
  useEffect(() => {
    if (!timeline.lastSet || lifting || nowMs === null) return;
    const target = restTargetSec;
    if (timeline.liveRestSec >= target && timeline.liveRestSec <= target + 3 && restBuzzed.current !== timeline.lastSet.id) {
      restBuzzed.current = timeline.lastSet.id;
      haptic([24, 70, 24]);
      playChime();
    }
  }, [timeline.lastSet, timeline.liveRestSec, lifting, nowMs, restTargetSec]);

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

  /** 结束训练：留在本页看这一节的结算，不跳走。练过的动作算练完，没练的移出当天计划（同服务端） */
  function leaveTraining() {
    try { sessionStorage.removeItem(liftKey); } catch { /* ignore */ }
    setLifting(null);
    setSession(null);
    const logged = new Set([...loggedPlanIds, ...sets.map((s) => s.plan_item_id)]);
    setPlan((cur) => cur.filter((p) => p.done || logged.has(p.id)).map((p) => (logged.has(p.id) ? { ...p, done: 1 } : p)));
    haptic([10, 40, 16]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  function reorderPlan(ids: number[]) {
    const byId = new Map(plan.map((p) => [p.id, p]));
    const arranged = ids.map((id) => byId.get(id)).filter((p): p is PlanItem => Boolean(p));
    if (arranged.length !== plan.length) return;
    setPlan(arranged);
    persistOrder(arranged);
    // 当前动作还没开练：焦点跟着新顺序走到第一个没练完的动作
    const focusStarted = activePlanId != null && (sets.some((s) => s.plan_item_id === activePlanId) || lifting?.planItemId === activePlanId);
    if (!focusStarted) {
      const first = arranged.find((p) => !p.done);
      if (first) setActivePlanId(first.id);
    }
  }

  async function savePlanItem(id: number, patch: PlanItemPatch) {
    const item = plan.find((p) => p.id === id);
    if (!item) return;
    const doneCount = sets.filter((s) => s.plan_item_id === id).length;
    // 只会因为把组数改到已练组数而算练完；已练完的动作（可能是之前那节练的）改数字不会重新打开
    const done = item.done || (doneCount > 0 && doneCount >= patch.sets) ? 1 : 0;
    const prevPlan = plan;
    setPlan((cur) => cur.map((p) => (p.id === id ? { ...p, ...patch, done } : p)));
    // 当前这组也立刻换成新的重量和次数
    setDrafts((cur) => ({ ...cur, [id]: { weight: String(patch.weight), reps: String(patch.reps) } }));
    if (done && activePlanId === id) {
      const next = plan.find((p) => !p.done && p.id !== id);
      if (next) setActivePlanId(next.id);
    }
    setErr('');
    try {
      const res = await offlineFetch('/api/plan', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, ...patch, done }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || '没保存上，再试一次');
    } catch (e) {
      setPlan(prevPlan);
      setErr((e as Error).message);
    }
  }

  function focusItem(id: number) {
    setActivePlanId(id);
    haptic(6);
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const focusedPlan = focusedCard ? plan.find((p) => p.id === focusedCard.planItemId) : undefined;
  const focusedSets = focusedCard
    ? sets.filter((s) => s.plan_item_id === focusedCard.planItemId).sort((a, b) => a.set_index - b.set_index)
    : [];
  const allDone = plan.length > 0 && plan.every((p) => p.done);
  const hasActiveRest = Boolean(timeline.lastSet) && timeline.liveRestSec < 3600;
  const phase: FocusPhase = isLiftingFocused ? 'lifting'
    : focusedPlan?.done ? 'done'
      : !lifting && hasActiveRest ? 'rest'
        : 'ready';
  const doneCounts: Record<number, number> = {};
  for (const s of sets) if (s.plan_item_id != null) doneCounts[s.plan_item_id] = (doneCounts[s.plan_item_id] ?? 0) + 1;
  // 这一节的组数：已练的 + 还没练完的动作剩下的组（之前那节练完的不算）
  const sessionSetsPlanned = timeline.totalSets + plan.filter((p) => !p.done)
    .reduce((n, p) => n + Math.max(0, p.sets - (doneCounts[p.id] ?? 0)), 0);
  const thumbs = Object.fromEntries(Object.entries(demoMap).map(([id, m]) => [id, m.image]));
  const editItem = editId != null ? plan.find((p) => p.id === editId) : undefined;
  const totalSetsPlanned = plan.reduce((sum, p) => sum + p.sets, 0);
  // 预计时长：每组约 45 秒 + 组间休息 + 换项 1 分钟
  const estimateMin = Math.max(1, Math.round(plan.filter((p) => !p.done)
    .reduce((sec, p) => sec + p.sets * 45 + Math.max(0, p.sets - 1) * (p.rest_sec || 90) + 60, 0) / 60));
  const volume = Math.round(sets.reduce((sum, s) => sum + s.weight * s.reps, 0));
  const targetLabel = focusedCard ? (TARGET_LABEL[focusedCard.target] ?? '') : '';

  return (
    <section className="tq-shell" data-phase={allDone ? 'complete' : phase}>
      <header className="tq-title">
        <div className="tq-title-row free-live-strip">
          <h1>今日训练</h1>
          {session && (
            <EndTrainingButton
              sessionId={session.id}
              completedSets={timeline.totalSets}
              pendingCount={plan.filter((p) => !p.done && !loggedPlanIds.includes(p.id) && !sets.some((s) => s.plan_item_id === p.id)).length}
              disabled={busy}
              onEnded={leaveTraining}
            />
          )}
        </div>
        {session ? (
          <div className="tq-stats-wrap">
          <dl className="tq-stats" aria-label="本节训练">
            <div>
              <dt><i className="tq-live-dot" aria-hidden="true" />{startedAtText} 开始</dt>
              <dd className="tq-num"><b>{formatClock(Math.max(0, Math.floor((clockMs - Date.parse(session.startedAt)) / 1000)))}</b></dd>
            </div>
            <div>
              <dt>组数</dt>
              <dd className="tq-num"><b>{timeline.totalSets}</b><small>/ {sessionSetsPlanned}</small></dd>
            </div>
            <div>
              <dt>力训</dt>
              <dd className="tq-num"><b>{formatClock(timeline.totalLiftSec)}</b></dd>
            </div>
          </dl>
            <ol className="tq-ticks" aria-hidden="true">
              {Array.from({ length: Math.min(60, Math.max(sessionSetsPlanned, timeline.totalSets)) }, (_, i) => (
                <li key={i} data-on={i < timeline.totalSets || undefined} />
              ))}
            </ol>
          </div>
        ) : plan.length > 0 && !allDone ? (
          <dl className="tq-stats is-plan" aria-label="今日计划">
            <div><dt>动作</dt><dd className="tq-num"><b>{plan.filter((p) => !p.done).length}</b><small>个</small></dd></div>
            <div><dt>组数</dt><dd className="tq-num"><b>{plan.filter((p) => !p.done).reduce((n, p) => n + p.sets, 0)}</b><small>组</small></dd></div>
            <div><dt>预计</dt><dd className="tq-num"><b>{estimateMin}</b><small>分钟</small></dd></div>
          </dl>
        ) : null}
      </header>

      {err && <p className="tq-err" role="alert">{err}</p>}

      {allDone ? (
        <article className="tq-complete" aria-label="今日训练结算">
          <header className="tq-f-head">
            <div className="tq-f-titles"><p>{session ? '今日计划' : '本次训练已结束'}</p><h2>今天练完了</h2></div>
            <span className="tq-done-check" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </span>
          </header>
          <div className="tq-f-main">
            <span className="tq-label">训练容量</span>
            <span className="tq-num is-hero"><b>{Math.max(volume, daySummary.volume).toLocaleString('zh-CN')}</b><small>kg</small></span>
            <dl className="tq-summary">
              <div><dt>组数</dt><dd className="tq-num"><b>{Math.max(timeline.totalSets, daySummary.sets)}</b><small>组</small></dd></div>
              <div><dt>力训</dt><dd className="tq-num"><b>{formatClock(Math.max(timeline.totalLiftSec, daySummary.liftSec))}</b></dd></div>
              <div><dt>用时</dt><dd className="tq-num"><b>{daySummary.durationMin}</b><small>分钟</small></dd></div>
            </dl>
          </div>
          <footer className="tq-actions">
            <Link className="tq-btn is-quiet" href="/train/extra">加练</Link>
            <Link className="tq-btn is-ink" href="/review">看回顾</Link>
          </footer>
        </article>
      ) : focusedCard ? (
        <FocusCard
          key={`focus-${focusedCard.planItemId}`}
          phase={phase}
          name={focusedCard.name}
          kicker={`动作 ${activeIdx + 1} / ${Math.max(1, plan.length)}`}
          targetLabel={targetLabel}
          media={focusedMedia}
          setNumber={focusedCount + 1}
          plannedSets={focusedPlan?.sets ?? focusedCard.plannedSets}
          doneSets={focusedCount}
          weight={Number(focusedVals.weight) || 0}
          reps={Number(focusedVals.reps) || focusedCard.reps}
          bodyweight={(focusedPlan?.equipment ?? '') === 'body weight'}
          liveLiftSec={timeline.liveLiftSec}
          liveRestSec={timeline.liveRestSec}
          restTargetSec={restTargetSec}
          isSwitching={isSwitching}
          overload={overloadMap[focusedCard.planItemId]}
          busy={busy}
          liftingOtherName={lifting && !isLiftingFocused ? liftingCard?.name ?? '其他动作' : undefined}
          nextName={nextItem?.name}
          sets={focusedSets}
          onStart={() => void handleStartLift(focusedCard.planItemId)}
          onFinish={() => void handleFinishSet(focusedCard.planItemId, focusedCard.weight, focusedCard.reps)}
          onCancel={handleCancelLift}
          onQuickLog={() => void handleFinishSet(focusedCard.planItemId, focusedCard.weight, focusedCard.reps)}
          onEditValues={() => setEditId(focusedCard.planItemId)}
          onAdjustRest={(delta) => {
            const last = timeline.lastSet;
            if (!last) return;
            setRestBonus((cur) => ({ setId: last.id, sec: (cur?.setId === last.id ? cur.sec : 0) + delta }));
          }}
          onApplyOverload={() => {
            const o = overloadMap[focusedCard.planItemId];
            if (o) setDrafts((c) => ({ ...c, [focusedCard.planItemId]: { ...focusedVals, weight: String(o.suggestedWeight) } }));
          }}
          onJumpToLifting={() => { if (lifting) focusItem(lifting.planItemId); }}
          onNext={() => { if (nextItem) focusItem(nextItem.id); }}
          onEditSet={handleEditSet}
          onDeleteSet={handleDeleteSet}
        />
      ) : (
        <div className="tq-empty">
          <b>今天还没有训练动作</b>
          <Link className="tq-btn is-ink" href="/body">去挑动作</Link>
        </div>
      )}

      {plan.length > 0 && (
        <PlanQueue
          plan={plan}
          focusedId={allDone ? null : focusedCard?.planItemId ?? null}
          liftingId={lifting?.planItemId ?? null}
          doneCounts={doneCounts}
          thumbs={thumbs}
          onSelect={(id) => setEditId(id)}
          onReorder={reorderPlan}
          onAdd={() => setAddOpen(true)}
        />
      )}

      {quickRows.length > 0 && (
        <section className="tq-section" aria-label="其他记录">
          <h3 className="tq-sec"><b>语音与文字记录</b></h3>
          <div className="tq-tile tq-rows">
            {quickRows.map((row) => (
              <Link key={row.key} href={row.href} className="tq-row-link">
                <span><b>{row.title}</b><small>{row.sub}</small></span>
                <Icon name="chevron-right" size={16} className="row-chev" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {editItem && (
        <PlanItemSheet
          key={`sheet-${editItem.id}`}
          item={editItem}
          thumb={demoMap[editItem.exercise_id]?.image}
          doneSets={doneCounts[editItem.id] ?? 0}
          isFocused={editItem.id === focusedCard?.planItemId}
          canRemove={!editItem.done && !(doneCounts[editItem.id] ?? 0) && lifting?.planItemId !== editItem.id}
          initial={editItem.id === focusedCard?.planItemId
            ? { weight: Number(focusedVals.weight) || 0, reps: Number(focusedVals.reps) || editItem.reps, sets: editItem.sets }
            : { weight: drafts[editItem.id] ? Number(drafts[editItem.id].weight) || 0 : editItem.weight, reps: drafts[editItem.id] ? Number(drafts[editItem.id].reps) || editItem.reps : editItem.reps, sets: editItem.sets }}
          onSave={(patch) => savePlanItem(editItem.id, patch)}
          onFocus={() => focusItem(editItem.id)}
          onRemove={() => void removePlanItem(editItem.id)}
          onClose={() => setEditId(null)}
        />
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
