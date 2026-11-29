import type { DatabaseSync } from 'node:sqlite';
import { ensureInitializedDb } from '@/lib/db';
import { setExercisePreference } from '@/lib/core/exercise-preferences';
import { saveTrainingProfile } from '@/lib/core/training-profile';
import { addPlanItem, todayStr } from '@/lib/core/workout';
import { getExercise } from '@/lib/exercise';
import { saveBatch } from '@/lib/ledger';
import { calcTargets } from '@/lib/nutrition';

export function seedCompetitionDemo(db: DatabaseSync): void {
  ensureInitializedDb(db);
  const today = todayStr();
  const day = (offset: number) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
  const at = (offset: number, time: string) => `${day(offset)}T${time}+08:00`;
  const base = (offset: number, time: string) => ({
    confidence: 'exact' as const,
    raw_text: null,
    note: null,
    feeling_tags: [] as string[],
    logged_at: at(offset, time),
  });

  saveTrainingProfile({
    setup: true,
    name: '陈同学',
    sex: 'male',
    goal: 'muscle',
    restriction: '左肩有旧伤，避免过顶推举',
  });
  const profile = { name: '陈同学', sex: 'male' as const, age: 23, height_cm: 178, weight_kg: 72.5, activity: 'moderate' as const, goal: 'bulk' as const, protein_per_kg: 1.8 };
  const targets = calcTargets(profile);
  db.prepare(`INSERT OR REPLACE INTO profile (id, name, sex, age, height_cm, weight_kg, activity, goal, protein_per_kg, target_kcal, target_protein, updated_at)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    profile.name, profile.sex, profile.age, profile.height_cm, profile.weight_kg, profile.activity,
    profile.goal, profile.protein_per_kg, targets.target_kcal, targets.target_protein, `${day(-30)}T00:00:00Z`,
  );

  const weights = [];
  for (let offset = -29; offset <= 0; offset += 2) {
    const kg = Math.round((72.1 + ((offset + 29) / 29) * 0.9 + (offset % 4 === 0 ? 0.12 : -0.08)) * 10) / 10;
    weights.push({ ...base(offset, '07:20:00'), entry_type: 'body_metrics' as const, summary_title: '晨重', weight_kg: kg, body_fat_pct: null });
    db.prepare('INSERT OR REPLACE INTO weight_entry (date, weight) VALUES (?, ?)').run(day(offset), kg);
  }
  saveBatch(db, 'local', 'qoder-demo/weights', 'scale', weights);

  const meal = (offset: number, time: string, title: string, kcal: number, protein: number, carbs: number, fat: number) => ({
    ...base(offset, time),
    confidence: 'estimated' as const,
    entry_type: 'meal' as const,
    summary_title: title,
    items: [{ food_name: title, portion_text: '一份', estimated_grams: null, kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, confidence: 'estimated' as const }],
  });
  for (let offset = -29; offset <= 0; offset++) {
    if ([-27, -22, -17, -12, -8, -3].includes(offset)) continue;
    const wobble = ((offset * 37) % 7) - 3;
    saveBatch(db, 'local', `qoder-demo/meals/${offset}`, 'manual', [
      meal(offset, '08:15:00', '燕麦牛奶和鸡蛋', 520 + wobble * 10, 28, 62, 16),
      meal(offset, '12:25:00', '香煎鸡胸肉配杂粮饭', 780 + wobble * 20, 44, 92, 21),
      ...(offset === 0 ? [] : [meal(offset, '18:50:00', '清汤牛肉面加青菜', 740 + wobble * 18, 36, 90, 22)]),
    ]);
  }

  const move = (name: string, weight: number, reps: number, sets: number) => ({
    exercise_name: name,
    sets: Array.from({ length: sets }, () => ({ weight_kg: weight, reps, duration_sec: null })),
  });
  const sessions: Array<[number, string, ReturnType<typeof move>[]]> = [
    [-28, '胸和三头', [move('杠铃卧推', 60, 8, 4), move('上斜哑铃卧推', 20, 10, 3), move('绳索下压', 25, 12, 3)]],
    [-26, '背和二头', [move('高位下拉', 50, 10, 4), move('坐姿划船', 45, 12, 3), move('杠铃弯举', 25, 12, 3)]],
    [-23, '下肢力量', [move('腿举', 120, 10, 4), move('罗马尼亚硬拉', 70, 8, 3)]],
    [-21, '胸和三头', [move('杠铃卧推', 62.5, 8, 4), move('上斜哑铃卧推', 20, 10, 3), move('绳索下压', 25, 12, 3)]],
    [-19, '背和二头', [move('高位下拉', 52.5, 10, 4), move('坐姿划船', 47.5, 12, 3), move('杠铃弯举', 25, 12, 3)]],
    [-14, '胸和三头', [move('杠铃卧推', 65, 8, 4), move('上斜哑铃卧推', 22, 10, 3), move('绳索下压', 27.5, 12, 3)]],
    [-12, '背和二头', [move('高位下拉', 55, 10, 4), move('坐姿划船', 50, 12, 3), move('杠铃弯举', 27.5, 10, 3)]],
    [-9, '肩袖与中后束', [move('哑铃侧平举', 8, 15, 4), move('俯身哑铃反向飞鸟', 8, 15, 3)]],
    [-7, '胸和三头', [move('杠铃卧推', 65, 9, 4), move('哑铃飞鸟', 12, 12, 3), move('绳索下压', 27.5, 12, 3)]],
    [-5, '背和二头', [move('高位下拉', 57.5, 10, 4), move('杠铃划船', 52.5, 10, 3), move('杠铃弯举', 27.5, 12, 3)]],
    [-3, '下肢力量', [move('腿举', 130, 10, 4), move('罗马尼亚硬拉', 75, 8, 3)]],
    [-1, '胸和三头突破', [move('杠铃卧推', 67.5, 8, 4), move('上斜哑铃卧推', 22, 10, 3), move('绳索单臂三头下压', 18, 13, 3)]],
  ];
  for (const [offset, title, exercises] of sessions) {
    saveBatch(db, 'local', `qoder-demo/workout/${offset}`, 'manual', [
      { ...base(offset, '18:30:00'), entry_type: 'workout' as const, summary_title: title, exercises: exercises as never },
    ]);
  }

  const pickByZh = (kw: string) =>
    db.prepare('SELECT id FROM exercise WHERE zh_name = ? OR zh_name LIKE ? ORDER BY length(zh_name) ASC LIMIT 1')
      .get(kw, `%${kw}%`) as { id?: string } | undefined;
  for (const [kw, pref] of [['杠铃卧推', 'liked'], ['上斜哑铃卧推', 'liked'], ['高位下拉', 'liked'], ['杠铃深蹲', 'disliked']] as const) {
    const id = pickByZh(kw)?.id;
    if (id) setExercisePreference(id, pref);
  }

  for (const [kw, sets, reps, weight] of [['杠铃卧推', 4, 8, 67.5], ['上斜哑铃卧推', 3, 10, 22], ['哑铃飞鸟', 3, 12, 12]] as const) {
    const id = pickByZh(kw)?.id;
    const ex = id ? getExercise(id) : null;
    if (ex) addPlanItem(ex, { date: today, sets, reps, weight, restSec: 90 });
  }
}
