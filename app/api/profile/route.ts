import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { calcTargets, kcalFromMacros, ACTIVITY, GOAL, type ActivityKey, type GoalKey, type Sex } from '@/lib/nutrition';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const row = getDb().prepare('SELECT * FROM profile WHERE id = 1').get();
  return NextResponse.json({ profile: row ?? null });
}

export async function PUT(req: Request) {
  const body = (await req.json()) as Record<string, unknown>;
  const existing = getDb().prepare('SELECT * FROM profile WHERE id = 1').get() as Record<string, unknown> | undefined;

  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };

  const rawSex = body.sex ?? existing?.sex;
  const sex: Sex = rawSex === 'female' ? 'female' : 'male';
  const rawActivity = body.activity ?? existing?.activity;
  const activity = (typeof rawActivity === 'string' && rawActivity in ACTIVITY ? rawActivity : 'moderate') as ActivityKey;
  const rawGoal = body.goal ?? existing?.goal;
  const goal = (typeof rawGoal === 'string' && rawGoal in GOAL ? rawGoal : 'maintain') as GoalKey;

  const defaultPerKg = goal === existing?.goal && existing?.protein_per_kg ? Number(existing.protein_per_kg) : GOAL[goal].protein;
  const input = {
    name: typeof body.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 20)
      : (typeof existing?.name === 'string' && existing.name ? existing.name : '我'),
    sex,
    age: Math.round(num(body.age ?? existing?.age, 12, 90, 23)),
    height_cm: num(body.height_cm ?? existing?.height_cm, 120, 230, 175),
    weight_kg: num(body.weight_kg ?? existing?.weight_kg, 30, 250, 70),
    activity,
    goal,
    protein_per_kg: num(body.protein_per_kg, 1, 3.5, defaultPerKg),
  };

  const targets = calcTargets(input);
  const isCustom = Boolean(body.custom_macros);
  const finalProtein = isCustom ? Math.round(num(body.target_protein, 20, 450, targets.target_protein)) : targets.target_protein;
  const finalCarb = isCustom ? Math.round(num(body.target_carb, 0, 900, 250)) : null;
  const finalFat = isCustom ? Math.round(num(body.target_fat, 10, 260, 65)) : null;
  const finalKcal = isCustom && finalCarb !== null && finalFat !== null
    ? kcalFromMacros(finalCarb, finalProtein, finalFat)
    : targets.target_kcal;

  getDb()
    .prepare(
      `INSERT INTO profile (id, name, sex, age, height_cm, weight_kg, activity, goal, protein_per_kg, target_kcal, target_protein, target_carb, target_fat, custom_macros, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, sex = excluded.sex, age = excluded.age,
         height_cm = excluded.height_cm, weight_kg = excluded.weight_kg,
         activity = excluded.activity, goal = excluded.goal,
         protein_per_kg = excluded.protein_per_kg,
         target_kcal = excluded.target_kcal, target_protein = excluded.target_protein,
         target_carb = excluded.target_carb, target_fat = excluded.target_fat,
         custom_macros = excluded.custom_macros,
         updated_at = excluded.updated_at`,
    )
    .run(
      input.name,
      input.sex,
      input.age,
      input.height_cm,
      input.weight_kg,
      input.activity,
      input.goal,
      input.protein_per_kg,
      finalKcal,
      finalProtein,
      finalCarb,
      finalFat,
      isCustom ? 1 : 0,
      new Date().toISOString(),
    );

  const profile = getDb().prepare('SELECT * FROM profile WHERE id = 1').get();
  return NextResponse.json({ profile, targets: { ...targets, target_kcal: finalKcal, target_protein: finalProtein, target_carb: finalCarb, target_fat: finalFat } });
}
