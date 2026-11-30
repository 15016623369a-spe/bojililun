'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import ExerciseSheet from './ExerciseSheet';
import SculptureBody, { preloadSculpture, type SculptureAnchor } from './SculptureBody';
import PlanDetail from './PlanDetail';
import PlanModelSwitch from './PlanModelSwitch';
import PlanMusclePicker from './PlanMusclePicker';
import { BODY_MODEL_COOKIE } from '@/lib/body-model-preference';
import type { MuscleId } from '@/lib/muscles';
import { canonicalMuscle, sculptureGroup, type SculptureVariant } from '@/lib/sculpture-groups';
import { PLAN_POSES, planPoseFor } from '@/lib/plan-poses';
import { offlineFetch } from '@/lib/offline-api';

function haptic(ms = 8) {
  try { navigator.vibrate?.(ms); } catch { /* iOS Safari 没有振动接口 */ }
}

export default function PlanBody({ variant = 'male', profileModel, modelChoice = null, todayPlan, activeSession = null, activeMeta, initialMuscle, mode = 'plan' }: {
  /** 个人档案对应的默认模型；「默认」选项用它 */
  profileModel?: SculptureVariant;
  /** 「默认 / 男 / 女」当前的选择，null 表示跟随档案。存在 cookie 里，回顾、统计也用 */
  modelChoice?: SculptureVariant | null;
  /** 进行中那一节的下一项，例如「杠铃卧推 · 剩 4 组」 */
  activeMeta?: string;
  /** extra：加练。挑好的动作作为加练项（火花标记）加入今日计划，再回今日计划开练 */
  mode?: 'plan' | 'extra';
  variant?: SculptureVariant;
  /** items：今日计划里的动作，首屏标题下列成「已选动作」 */
  todayPlan: { date: string; exerciseIds: string[]; allDone?: boolean; items?: { id: number; exerciseId: string; name: string; done: boolean }[] };
  activeSession?: number | null;
  initialMuscle?: MuscleId;
}) {
  const router = useRouter();
  const [side, setSide] = useState<'front' | 'back'>(initialMuscle && sculptureGroup(initialMuscle)?.side === 'back' ? 'back' : 'front');
  const [picked, setPicked] = useState<MuscleId | null>(initialMuscle ?? null);
  const [detail, setDetail] = useState<'open' | 'closing' | null>(initialMuscle ? 'open' : null);
  const [sheet, setSheet] = useState<'all' | 'liked' | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<{ source: string[]; ids: string[] }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState('50% 36%');
  const [hovered, setHovered] = useState<MuscleId | null>(null);
  const [localChoice, setLocalChoice] = useState<SculptureVariant | null | undefined>(undefined);
  const choice = localChoice === undefined ? modelChoice : localChoice;
  const model = localChoice === undefined ? variant : (localChoice ?? profileModel ?? variant);
  const stage = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number>(0);
  const lock = useRef(false);
  const leaving = useRef(false);
  // 姿势详情、动作库各压一条历史记录；depth 记压了几层，选完动作一次退回首屏
  const depth = useRef(0);
  const skipPop = useRef(false);
  const detailRef = useRef(detail);
  detailRef.current = detail;
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  const [notice, setNotice] = useState('');
  const planned = new Set(saved && saved.source === todayPlan.exerciseIds ? saved.ids : todayPlan.exerciseIds);
  // 只列还没练的；练完、或结束训练后，首屏回到干净的点选状态
  const chosen = (todayPlan.items ?? []).filter((item) => !item.done && !removed.has(item.id));

  const close = useCallback(() => {
    setSheet(null);
    setDetail((state) => (state === 'open' ? 'closing' : state));
    // 回到首屏时不留常亮的选中块，人体恢复成纯点阵
    window.setTimeout(() => { setDetail(null); setPicked(null); }, 320);
  }, []);

  // 浏览器返回逐层退出：动作库开着时先收起动作库，再退出姿势详情
  useEffect(() => {
    const onPop = () => {
      // 选完动作一次退回首屏：历史退完后再刷新，免得退回的旧页面盖掉新计划
      if (skipPop.current) { skipPop.current = false; window.setTimeout(() => router.refresh(), 0); return; }
      depth.current = Math.max(0, depth.current - 1);
      if (sheetRef.current) { setSheet(null); return; }
      if (detailRef.current === 'open') close();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [close, router]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // 服务端刷新出新的计划后，乐观移除的记录已经不在里面了
  useEffect(() => { setRemoved(new Set()); }, [todayPlan.items]);

  function changeModel(next: SculptureVariant | null) {
    if (next === choice) return;
    haptic(6);
    document.cookie = `${BODY_MODEL_COOKIE}=${next ?? ''}; Path=/; SameSite=Lax; Max-Age=${next ? 31536000 : 0}`;
    setLocalChoice(next);
  }

  function openLibrary(which: 'all' | 'liked') {
    history.pushState({ planLibrary: which }, '');
    depth.current += 1;
    setSheet(which);
  }

  function closeLibrary() {
    // 刚保存完、正在跳回训练单时，不再后退一层，免得把跳转抵消掉
    if (leaving.current) { setSheet(null); return; }
    if (history.state?.planLibrary) history.back();
    else setSheet(null);
  }

  useEffect(() => () => window.clearTimeout(openTimer.current), []);

  // Preload the opposite body variant in idle time so switching male/female is instantaneous.
  useEffect(() => {
    const other: SculptureVariant = model === 'male' ? 'female' : 'male';
    const timer = window.setTimeout(() => preloadSculpture(other), 800);
    return () => window.clearTimeout(timer);
  }, [model]);

  const preloadedPoses = useRef(new Set<string>());
  const focus = picked ?? hovered;
  useEffect(() => {
    if (!focus) return;
    const poseKey = planPoseFor(focus);
    const src = `/plan-poses/${model === 'female' ? 'female/' : ''}${poseKey}.jpg`;
    if (preloadedPoses.current.has(src)) return;
    preloadedPoses.current.add(src);
    const img = new window.Image();
    img.src = src;
  }, [focus, model]);

  function onPick(id: MuscleId) {
    const muscle = canonicalMuscle(id) ?? id;
    haptic();
    setPicked(muscle);
    setSelected(new Set());
    setError('');
    window.clearTimeout(openTimer.current);
    // Wait 1-2 frames so .sculpture-anchor positions itself for the zoom origin, then open immediately.
    openTimer.current = window.setTimeout(() => {
      const dot = stage.current?.querySelector('.sculpture-anchor');
      const box = stage.current?.getBoundingClientRect();
      if (dot && box) {
        const r = dot.getBoundingClientRect();
        setOrigin(`${((r.left - box.left) / box.width * 100).toFixed(1)}% ${((r.top - box.top) / box.height * 100).toFixed(1)}%`);
      }
      history.pushState({ planDetail: muscle }, '');
      depth.current = 1;
      setDetail('open');
    }, 40);
  }

  async function unplan(id: number) {
    haptic(6);
    setRemoved((current) => new Set(current).add(id));
    try {
      const res = await offlineFetch(`/api/plan?id=${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setRemoved((current) => { const next = new Set(current); next.delete(id); return next; });
      setNotice('没移出，再试一次');
    }
  }

  function dismiss() {
    if (history.state?.planDetail) history.back();
    else close();
  }

  function toggle(exerciseId: string) {
    if (lock.current || planned.has(exerciseId)) return;
    setError('');
    haptic(5);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(exerciseId)) next.delete(exerciseId);
      else next.add(exerciseId);
      return next;
    });
  }

  async function complete() {
    if (lock.current || selected.size === 0) return false;
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await offlineFetch('/api/plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: todayPlan.date, exerciseIds: [...selected], supplemental: mode === 'extra' }),
      });
      const result = await response.json() as { items?: { exercise_id: string }[]; error?: string };
      if (!response.ok || !result.items) throw new Error(result.error || '保存失败，请重试');
      const added = selected.size;
      setSaved({ source: todayPlan.exerciseIds, ids: result.items.map((item) => item.exercise_id) });
      setSelected(new Set());
      haptic(12);
      // 选好后退回点阵首屏，可以接着挑别的肌群；右上角「开始训练」再开练
      leaving.current = true;
      const back = depth.current;
      depth.current = 0;
      close();
      if (back > 0) { skipPop.current = true; history.go(-back); }
      else router.refresh();
      window.setTimeout(() => { leaving.current = false; }, 400);
      setNotice(`已加入 ${added} 个动作`);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  const group = picked ? sculptureGroup(picked) : null;
  const pose = picked ? planPoseFor(picked) : null;
  const anchor: SculptureAnchor = picked && group ? { muscle: picked, label: group.label } : null;
  // 大标题就是读数：空闲时是「点选肌群」，手指压住或鼠标停在哪块肌肉，就换成那块的名字
  const focusGroup = focus ? sculptureGroup(focus) : null;
  const focusRegion = focus ? PLAN_POSES[planPoseFor(focus)].label : null;

  return (
    <div className="plan-root fc">
      <header className="plan-title" data-focus={focus ? (picked ? 'picked' : 'hover') : undefined} aria-live="polite">
        <div className="plan-title-main" key={focusGroup?.label ?? 'idle'}>{focusGroup?.label ?? (mode === 'extra' ? '加练' : '点选肌群')}</div>
        <p>
          <PlanModelSwitch choice={choice} onChange={changeModel} />
          {focusRegion
            ? <span key={focusRegion} className="plan-title-hint">{focusRegion}<em>{picked ? '进入' : <><span className="on-touch">松手进入</span><span className="on-mouse">点击进入</span></>}</em></span>
            : chosen.length > 0
              ? <span className="plan-title-hint plan-chosen" aria-label="已选动作">
                  <span className="plan-chosen-label">已选动作<b>{chosen.length}</b></span>
                  <span className="plan-chosen-list">
                    {chosen.map((item) => (
                      <span key={item.id} className="plan-chosen-chip" data-done={item.done || undefined}>
                        {item.name}
                        {!item.done && <button type="button" onClick={() => void unplan(item.id)} aria-label={`把${item.name}移出今日计划`}>
                          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                        </button>}
                      </span>
                    ))}
                  </span>
                </span>
              : <span className="plan-title-hint"><span className="on-touch">{mode === 'extra' ? '今天的计划练完了，点一块肌肉再挑几个动作' : '按住一块肌肉看名字，松手进入'}</span><span className="on-mouse">{mode === 'extra' ? '今天的计划练完了，点一块肌肉再挑几个动作' : '指向一块肌肉看名字，点击进入'}</span></span>}
        </p>
      </header>
      <div ref={stage} className="plan-stage" data-detail={detail ?? undefined} data-focus={focus ? '' : undefined} style={{ transformOrigin: origin }}>
        <div className="plan-dots" aria-hidden="true" />
        <SculptureBody look="halftone" key={model} variant={model} side={side} selected={picked}
          onPick={onPick} onHover={setHovered} anchor={anchor} />
      </div>
      <div className="plan-under">
        <PlanMusclePicker onPick={(id) => {
          setSide(sculptureGroup(id)?.side === 'back' ? 'back' : 'front');
          onPick(id);
        }} />
        <button type="button" className="plan-rotate" onClick={() => setSide((s) => (s === 'front' ? 'back' : 'front'))}
          aria-label={side === 'front' ? '转到背面' : '转到正面'}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4.5h-4.5" />
          </svg>
          {side === 'front' ? '看背面' : '看正面'}
        </button>
      </div>

      {detail && picked && pose && (
        <PlanDetail
          libraryOpen={sheet !== null}
          closing={detail === 'closing'}
          muscle={picked}
          muscleLabel={group?.label ?? ''}
          region={PLAN_POSES[pose].label}
          pose={pose}
          variant={model}
          planCount={planned.size}
          planDone={mode === 'plan' && Boolean(todayPlan.allDone) && planned.size === todayPlan.exerciseIds.length}
          extra={mode === 'extra'}
          activeSession={activeSession}
          activeMeta={activeMeta}
          onOpenLibrary={openLibrary}
          onClose={dismiss}
        />
      )}

      <ExerciseSheet
        muscle={sheet ? picked : null}
        grouped
        preference={sheet === 'liked' ? 'liked' : undefined}
        onClose={closeLibrary}
        selection={{ planned, selected, toggle, saving, error, complete }}
      />
      {notice && <div className="fc-toast" role="status">{notice}</div>}
    </div>
  );
}
