'use client';

import { useState } from 'react';
import {
  ACTIVITY,
  GOAL,
  calcTargets,
  kcalFromMacros,
  resolveProfileMacros,
  suggestedMacros,
  type ActivityKey,
  type GoalKey,
  type Sex,
} from '@/lib/nutrition';

export interface NutritionProfileSeed {
  name?: string;
  sex?: string;
  age?: number;
  height_cm?: number;
  weight_kg?: number;
  activity?: string;
  goal?: string;
  protein_per_kg?: number;
  target_kcal?: number;
  target_protein?: number;
  target_carb?: number | null;
  target_fat?: number | null;
  custom_macros?: number;
}

const GOALS: GoalKey[] = ['cut', 'maintain', 'bulk'];
const GOAL_DESC: Record<GoalKey, string> = {
  cut: '自动缺口约 400 千卡 · 高蛋白护肌',
  maintain: '热量收支平衡 · 稳态保持',
  bulk: '自动盈余约 250 千卡 · 碳水充足促合成',
};

function computeAuto(sex: Sex, age: number, height: number, weight: number, activity: ActivityKey, goal: GoalKey) {
  const t = calcTargets({
    name: '我',
    sex,
    age: Math.max(12, Math.min(90, Math.round(age) || 23)),
    height_cm: Math.max(120, Math.min(230, height || 175)),
    weight_kg: Math.max(30, Math.min(250, weight || 70)),
    activity,
    goal,
    protein_per_kg: GOAL[goal].protein,
  });
  const m = suggestedMacros(t.target_kcal, t.target_protein);
  return { kcal: t.target_kcal, carb: m.carb, protein: m.protein, fat: m.fat };
}

export default function NutritionTargetEditor({
  initial,
  fallbackSex,
  fallbackWeight,
  onSaved,
  onCancel,
}: {
  initial?: NutritionProfileSeed | null;
  fallbackSex?: Sex;
  fallbackWeight?: number;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const initSex: Sex = initial?.sex === 'female' ? 'female' : initial?.sex === 'male' ? 'male' : (fallbackSex ?? 'male');
  const initAge = initial?.age && initial.age > 0 ? initial.age : 23;
  const initHeight = initial?.height_cm && initial.height_cm > 0 ? initial.height_cm : (initSex === 'female' ? 165 : 176);
  const initWeight = initial?.weight_kg && initial.weight_kg > 0 ? initial.weight_kg : (fallbackWeight && fallbackWeight > 0 ? fallbackWeight : (initSex === 'female' ? 56 : 72));
  const initActivity: ActivityKey = initial?.activity && initial.activity in ACTIVITY ? (initial.activity as ActivityKey) : 'moderate';
  const initGoal: GoalKey = initial?.goal && initial.goal in GOAL ? (initial.goal as GoalKey) : 'maintain';

  const seedResolved = initial?.target_kcal && initial?.target_protein
    ? resolveProfileMacros({
        goal: initGoal,
        target_kcal: initial.target_kcal,
        target_protein: initial.target_protein,
        target_carb: initial.target_carb,
        target_fat: initial.target_fat,
        custom_macros: initial.custom_macros,
      })
    : null;
  const firstAuto = computeAuto(initSex, initAge, initHeight, initWeight, initActivity, initGoal);

  const [sex, setSex] = useState<Sex>(initSex);
  const [age, setAge] = useState<number>(initAge);
  const [height, setHeight] = useState<number>(initHeight);
  const [weight, setWeight] = useState<number>(initWeight);
  const [activity, setActivity] = useState<ActivityKey>(initActivity);
  const [goal, setGoal] = useState<GoalKey>(initGoal);
  const [custom, setCustom] = useState<boolean>(seedResolved?.custom ?? false);
  const [carb, setCarb] = useState<number>(seedResolved?.carb ?? firstAuto.carb);
  const [protein, setProtein] = useState<number>(seedResolved?.protein ?? firstAuto.protein);
  const [fat, setFat] = useState<number>(seedResolved?.fat ?? firstAuto.fat);
  const [showBody, setShowBody] = useState<boolean>(!initial?.target_kcal);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const auto = computeAuto(sex, age, height, weight, activity, goal);
  const displayKcal = custom ? kcalFromMacros(carb, protein, fat) : auto.kcal;

  function applyAuto(nextSex: Sex, nextAge: number, nextH: number, nextW: number, nextAct: ActivityKey, nextGoal: GoalKey) {
    const rec = computeAuto(nextSex, nextAge, nextH, nextW, nextAct, nextGoal);
    setCustom(false);
    setCarb(rec.carb);
    setProtein(rec.protein);
    setFat(rec.fat);
  }

  function pickGoal(g: GoalKey) {
    setGoal(g);
    applyAuto(sex, age, height, weight, activity, g);
  }

  function updateBody(patch: Partial<{ sex: Sex; age: number; height: number; weight: number; activity: ActivityKey }>) {
    const ns = patch.sex ?? sex;
    const na = patch.age ?? age;
    const nh = patch.height ?? height;
    const nw = patch.weight ?? weight;
    const nact = patch.activity ?? activity;
    if (patch.sex !== undefined) setSex(ns);
    if (patch.age !== undefined) setAge(na);
    if (patch.height !== undefined) setHeight(nh);
    if (patch.weight !== undefined) setWeight(nw);
    if (patch.activity !== undefined) setActivity(nact);
    if (!custom) applyAuto(ns, na, nh, nw, nact, goal);
  }

  function tune(kind: 'carb' | 'protein' | 'fat', raw: number) {
    const v = Math.max(0, Math.round(Number.isFinite(raw) ? raw : 0));
    setCustom(true);
    if (kind === 'carb') setCarb(Math.min(800, v));
    if (kind === 'protein') setProtein(Math.max(20, Math.min(400, v)));
    if (kind === 'fat') setFat(Math.max(10, Math.min(250, v)));
  }

  async function submit() {
    if (saving) return;
    setSaving(true);
    setErr('');
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: initial?.name ?? '我',
          sex,
          age,
          height_cm: height,
          weight_kg: weight,
          activity,
          goal,
          custom_macros: custom,
          target_carb: carb,
          target_protein: protein,
          target_fat: fat,
        }),
      });
      if (!res.ok) throw new Error('保存失败，请稍后重试');
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const macroRows = [
    { key: 'carb' as const, label: '碳水', val: carb, min: 0, max: 550, step: 5, kcalPerG: 4, dot: 'carb' },
    { key: 'protein' as const, label: '蛋白质', val: protein, min: 30, max: 300, step: 5, kcalPerG: 4, dot: 'protein' },
    { key: 'fat' as const, label: '脂肪', val: fat, min: 15, max: 160, step: 5, kcalPerG: 9, dot: 'fat' },
  ];

  return (
    <div className="macro-editor">
      <div className="macro-goal-seg" role="group" aria-label="阶段选择">
        {GOALS.map((g) => (
          <button key={g} type="button" className={!custom && goal === g ? 'on' : goal === g ? 'active-sub' : ''} onClick={() => pickGoal(g)}>
            <b>{GOAL[g].label}期</b>
          </button>
        ))}
      </div>
      <div className="macro-kcal-head">
        <div>
          <span className="macro-kcal-num">{displayKcal.toLocaleString('zh-CN')}<small>千卡 / 天</small></span>
          <p className="macro-kcal-sub">{custom ? '当前为手动自定义碳蛋脂配比' : GOAL_DESC[goal]}</p>
        </div>
        {custom && (
          <button type="button" className="macro-reset-btn" onClick={() => applyAuto(sex, age, height, weight, activity, goal)}>
            恢复{GOAL[goal].label}推荐
          </button>
        )}
      </div>

      <div className="macro-tune-list">
        {macroRows.map((r) => (
          <div key={r.key} className="macro-tune-row">
            <div className="macro-tune-top">
              <span className="macro-tune-name"><i className={`macro-dot ${r.dot}`} />{r.label}<small>{r.val * r.kcalPerG} 千卡</small></span>
              <div className="macro-stepper">
                <button type="button" aria-label={`减少${r.label}`} onClick={() => tune(r.key, r.val - r.step)}>−</button>
                <label className="macro-num-wrap">
                  <input type="number" min={r.min} max={800} value={r.val} onChange={(e) => tune(r.key, Number(e.target.value))} />
                  <span>g</span>
                </label>
                <button type="button" aria-label={`增加${r.label}`} onClick={() => tune(r.key, r.val + r.step)}>+</button>
              </div>
            </div>
            <input type="range" className={`macro-slider ${r.dot}`} min={r.min} max={r.max} step={1} value={Math.min(r.max, r.val)}
              aria-label={`${r.label}克数滑块`} onChange={(e) => tune(r.key, Number(e.target.value))} />
          </div>
        ))}
      </div>
      <div className="macro-body-panel">
        <button type="button" className="macro-body-toggle" aria-expanded={showBody} onClick={() => setShowBody((s) => !s)}>
          <span>身体与活动参数 · {sex === 'female' ? '女' : '男'} · {height}cm · {weight}kg · {ACTIVITY[activity].label}</span>
          <em>{showBody ? '收起' : '展开修改'}</em>
        </button>
        {showBody && (
          <div className="macro-body-fields">
            <div className="macro-body-row">
              <div className="macro-field">
                <label>性别</label>
                <div className="macro-mini-seg">
                  <button type="button" className={sex === 'male' ? 'on' : ''} onClick={() => updateBody({ sex: 'male' })}>男</button>
                  <button type="button" className={sex === 'female' ? 'on' : ''} onClick={() => updateBody({ sex: 'female' })}>女</button>
                </div>
              </div>
              <div className="macro-field">
                <label>年龄</label>
                <input type="number" min={12} max={90} value={age} onChange={(e) => updateBody({ age: Number(e.target.value) })} />
              </div>
            </div>
            <div className="macro-body-row">
              <div className="macro-field">
                <label>身高 (cm)</label>
                <input type="number" min={120} max={230} value={height} onChange={(e) => updateBody({ height: Number(e.target.value) })} />
              </div>
              <div className="macro-field">
                <label>体重 (kg)</label>
                <input type="number" min={30} max={250} step={0.5} value={weight} onChange={(e) => updateBody({ weight: Number(e.target.value) })} />
              </div>
            </div>
            <div className="macro-field">
              <label>日常活动量</label>
              <select value={activity} onChange={(e) => updateBody({ activity: e.target.value as ActivityKey })}>
                {(Object.keys(ACTIVITY) as ActivityKey[]).map((k) => (
                  <option key={k} value={k}>{ACTIVITY[k].label} · {ACTIVITY[k].desc}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {err && <p className="macro-err" role="alert">{err}</p>}
      <div className="macro-editor-actions">
        {onCancel && <button type="button" className="macro-cancel-btn" onClick={onCancel} disabled={saving}>取消</button>}
        <button type="button" className="macro-save-btn" onMouseDown={(e) => e.preventDefault()} onClick={submit} disabled={saving}>
          {saving ? '正在保存…' : '保存营养目标'}
        </button>
      </div>
    </div>
  );
}
