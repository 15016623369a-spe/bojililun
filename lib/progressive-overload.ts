import type { DatabaseSync } from 'node:sqlite';
import { trainingLog, type LoggedMove, type LoggedSet, type LoggedWorkout } from './training-log';

export type OverloadAdvice = {
  kind: 'increase' | 'hold' | 'deload';
  lastDate: string;
  lastWeight: number;
  lastReps: number;
  lastSets: number;
  suggestedWeight: number;
  deltaKg: number;
  badge: string;
  detail: string;
};

type PlanItem = {
  id: number;
  exercise_id: string;
  name: string;
  sets: number;
  reps: number;
  weight: number;
};

const SMALL_UPPER = /哑铃|飞鸟|侧平举|弯举|下压|臂屈伸/;
const COMPOUND = /杠铃|腿举|下拉|划船|深蹲|硬拉|卧推/;

const fmt = (value: number) => String(Math.round(value * 10) / 10);

function matches(move: LoggedMove, item: PlanItem): boolean {
  if (move.key === item.exercise_id || move.name === item.name) return true;
  if (!move.name || !item.name) return false;
  return move.name.includes(item.name) || item.name.includes(move.name);
}

function stepFor(name: string): number {
  if (/侧平举|飞鸟/.test(name)) return 1;
  if (SMALL_UPPER.test(name)) return 2;
  if (COMPOUND.test(name)) return 2.5;
  return 2.5;
}

function recentSessions(workouts: LoggedWorkout[], item: PlanItem, today: string): Array<{ date: string; sets: LoggedSet[] }> {
  const ordered = workouts
    .filter((workout) => workout.date < today)
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));

  const sessions: Array<{ date: string; sets: LoggedSet[] }> = [];
  for (const workout of ordered) {
    const valid: LoggedSet[] = [];
    for (const move of workout.moves) {
      if (!matches(move, item)) continue;
      for (const set of move.sets) if (set.weight > 0 && set.reps > 0) valid.push(set);
    }
    if (!valid.length) continue;
    sessions.push({ date: workout.date, sets: valid });
    if (sessions.length === 2) break;
  }
  return sessions;
}

export function computeOverloadMap(
  db: DatabaseSync,
  today: string,
  items: Array<{ id: number; exercise_id: string; name: string; sets: number; reps: number; weight: number }>,
): Record<number, OverloadAdvice> {
  const result: Record<number, OverloadAdvice> = {};
  const workouts = trainingLog(db, '0000-01-01', today);

  let constraints: string[] = [];
  try {
    const rows = db.prepare("SELECT content FROM memory WHERE status = 'active' AND kind = 'constraint'").all() as { content: string | null }[];
    constraints = rows.map((row) => row.content ?? '');
  } catch {
    // 旧库可能还没有 memory 表
  }
  const shoulderRisk = constraints.some((content) => content.includes('肩') && /过顶|推举|颈后/.test(content));

  for (const item of items) {
    const sessions = recentSessions(workouts, item, today);
    if (!sessions.length) continue;

    const last = sessions[0];
    const validSets = last.sets;
    const lastMaxWeight = Math.max(...validSets.map((set) => set.weight));
    const minReps = Math.min(...validSets.map((set) => set.reps));
    const avgReps = validSets.reduce((sum, set) => sum + set.reps, 0) / validSets.length;
    const base = {
      lastDate: last.date,
      lastWeight: lastMaxWeight,
      lastReps: minReps,
      lastSets: validSets.length,
    };

    if (shoulderRisk && /推举|颈后/.test(item.name)) {
      result[item.id] = {
        ...base,
        kind: 'hold',
        suggestedWeight: lastMaxWeight,
        deltaKg: 0,
        badge: `肩部旧伤 · 维持 ${fmt(lastMaxWeight)}kg`,
        detail: `记录里提到肩部对过顶动作要谨慎，${item.name} 先不加重量，控制轨迹、每组留 1 次余力，不舒服就换成更安全的动作。`,
      };
      continue;
    }

    const hitSets = validSets.length >= Math.max(2, item.sets - 1);
    const hitReps = avgReps >= item.reps;

    if (hitSets && hitReps) {
      const step = stepFor(item.name);
      const suggestedWeight = Math.round((lastMaxWeight + step) * 2) / 2;
      const deltaKg = suggestedWeight - lastMaxWeight;
      result[item.id] = {
        ...base,
        kind: 'increase',
        suggestedWeight,
        deltaKg,
        badge: `上次 ${fmt(lastMaxWeight)}kg×${minReps} 达标 · 建议 ${fmt(suggestedWeight)}kg`,
        detail: `上次（${last.date.slice(5)}）完成 ${validSets.length} 组，建议渐进 + ${fmt(deltaKg)} kg`,
      };
      continue;
    }

    const deficit = item.reps - avgReps;
    if (deficit > 2) {
      const reduced = Math.round(lastMaxWeight * 0.9 * 2) / 2;
      const lower = reduced < lastMaxWeight;
      result[item.id] = {
        ...base,
        kind: lower ? 'deload' : 'hold',
        suggestedWeight: lower ? reduced : lastMaxWeight,
        deltaKg: lower ? reduced - lastMaxWeight : 0,
        badge: `上次 ${fmt(lastMaxWeight)}kg×${minReps} · 次数偏低 · 建议 ${fmt(lower ? reduced : lastMaxWeight)}kg`,
        detail: `上次（${last.date.slice(5)}）${validSets.length} 组平均 ${fmt(avgReps)} 次，低于目标 ${item.reps} 次，先把重量${lower ? `减到 ${fmt(reduced)}kg` : '稳住'}，补齐组数与动作质量，休息够再爬回来。`,
      };
      continue;
    }

    result[item.id] = {
      ...base,
      kind: 'hold',
      suggestedWeight: lastMaxWeight,
      deltaKg: 0,
      badge: `上次 ${fmt(lastMaxWeight)}kg×${minReps} · 巩固 ${item.reps} 次`,
      detail: hitSets
        ? `只差一点，上次（${last.date.slice(5)}）平均 ${fmt(avgReps)} 次，先把每组稳定到 ${item.reps} 次再加重。`
        : `上次（${last.date.slice(5)}）完成 ${validSets.length} 组，目标是 ${Math.max(2, item.sets - 1)} 组以上，先补齐组数再加重量。`,
    };
  }

  return result;
}
