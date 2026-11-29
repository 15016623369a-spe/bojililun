import dictionary from '@/data/exercises-seed.json';
import { COACH_TOPICS, type CoachChart, type CoachEvidence, type CoachPlan, type CoachState, type CoachTopic, type CoachTurn } from '@/lib/coach-types';
import {
  COACH_RANGES, coachData, energyReply, goalIn, goalMentioned, macroReply, metabolismReply, rangeIn, trainingFocusIn, trainingReply,
  type CoachData, type CoachRange, type TrainingFocus,
} from '@/lib/coach-data';
import { getDb } from '@/qoder/overrides/db';
import { getExercise } from '@/lib/exercise';
import { exportJournal } from '@/lib/export';
import { FOODS } from '@/lib/foods';
import { transaction } from '@/lib/ledger';
import { getAlwaysOnMemories, searchMemories } from '@/lib/memory';
import { ACTIVITY, GOAL, resolveProfileMacros, tdee, type ActivityKey, type GoalKey, type Sex } from '@/lib/nutrition';
import { getProfileRow } from '@/lib/core/meals';
import { getTrainingProfile } from '@/lib/core/training-profile';
import { addPlanItem, getPlan, todayStr } from '@/lib/core/workout';

type TurnRow = {
  id: string; question: string; topic: CoachTopic; reply: string; evidence: string;
  plan: string | null; charts: string | null; confirmed_at: string | null;
};
type Context = { facts: unknown; reply: string; evidence: CoachEvidence[]; plan: CoachPlan | null; charts: CoachChart[]; todayIntake?: unknown };
type WorkoutSet = CoachEvidence & {
  exerciseName: string; weight: number; reps: number;
};
const LIFT_WORDS = ['卧推', '深蹲', '硬拉'];
const MACHINE_WORDS = /器械|绳索|龙门架|史密斯|下拉|推胸机|腿举|夹胸|坐姿|固定/;

/** expenditure：回顾算好的今天每日总代谢（按最近称重）；没有时按「我的」里的体重算 */
function readNutritionBudget(expenditure?: number | null) {
  const row = getProfileRow();
  if (!row || !row.age || !row.height_cm || !row.weight_kg) return null;
  const sex: Sex = row.sex === 'female' ? 'female' : 'male';
  const activity: ActivityKey = Object.hasOwn(ACTIVITY, row.activity) ? row.activity as ActivityKey : 'light';
  const goal: GoalKey = Object.hasOwn(GOAL, row.goal) ? row.goal as GoalKey : 'maintain';
  const dailyTdee = expenditure ?? tdee({ sex, age: row.age, height_cm: row.height_cm, weight_kg: row.weight_kg, activity });
  const targetKcal = row.target_kcal || dailyTdee;
  const targetProtein = row.target_protein || Math.round(row.weight_kg * GOAL[goal].protein);
  const macros = resolveProfileMacros({ ...row, goal, target_kcal: targetKcal, target_protein: targetProtein });
  const totalMacroKcal = Math.max(1, macros.carb * 4 + macros.protein * 4 + macros.fat * 9);
  return {
    dailyExpenditureKcal: dailyTdee,
    targetKcal: macros.kcal,
    nutritionGoal: GOAL[goal].label,
    targetMacros: { carbs_g: macros.carb, protein_g: macros.protein, fat_g: macros.fat },
    macroRatioPct: {
      carbs: Math.round((macros.carb * 4 / totalMacroKcal) * 100),
      protein: Math.round((macros.protein * 4 / totalMacroKcal) * 100),
      fat: Math.round((macros.fat * 9 / totalMacroKcal) * 100),
    },
  };
}

function mentionsExercise(text: string, name: string) {
  return text.includes(name) || LIFT_WORDS.some(word => name.includes(word) && text.includes(word));
}

function dayOffset(date: string, offset: number) {
  return new Date(Date.parse(date) + offset * 86_400_000).toISOString().slice(0, 10);
}

function journal(today: string, days: number) {
  return exportJournal(getDb(), 'local', dayOffset(today, 1 - days), today).days;
}

function publicReply(text: string, fallback: string) {
  const reply = text.trim();
  const normalized = reply.normalize('NFKC');
  const protocol = /\b(?:dsml|read_records|tool_calls?)\b|<\s*\/?\s*(?:\||think\b|analysis\b|invoke\b|function_calls?\b|parameter\b)|^\s*(?:\{|\[\s*\{)/i;
  return !reply || protocol.test(normalized) ? fallback : reply;
}

function readTurns(): CoachTurn[] {
  const rows = getDb().prepare('SELECT * FROM coach_turn ORDER BY rowid DESC LIMIT 50').all() as TurnRow[];
  return rows.reverse().map(row => {
    const plan: CoachPlan | null = row.plan ? JSON.parse(row.plan) : null;
    const fallback = plan
      ? row.confirmed_at ? '这份计划已加入训练单。' : '这份训练草案可在下方查看和确认。'
      : '这条回复未能正常生成，请再问一次。';
    return {
      id: row.id, question: row.question, topic: row.topic, reply: publicReply(row.reply, fallback),
      evidence: JSON.parse(row.evidence), plan, charts: row.charts ? JSON.parse(row.charts) : [], confirmed: Boolean(row.confirmed_at),
    };
  });
}

export function getCoachState(): CoachState {
  const today = todayStr();
  const days = journal(today, 7);
  const latest = days.flatMap(day => day.entries).findLast(card => card.entry_type === 'workout');
  const progress = latest && strengthContext(today, '', readEquipmentNotes(), []).facts.comparisons.find(
    ({ before, after }) => after.date >= days[0].date && after.reps > before.reps,
  );
  return {
    turns: readTurns(),
    overview: {
      days: 7,
      trainingDays: days.filter(day => day.entries.some(entry => entry.entry_type === 'workout')).length,
      mealDays: days.filter(day => day.entries.some(entry => entry.entry_type === 'meal')).length,
      latestWorkout: latest ? { date: latest.date, cardId: latest.id, label: latest.summary_title } : null,
      insight: progress ? {
        title: `${progress.after.exerciseName}多做了 ${progress.after.reps - progress.before.reps} 次`,
        detail: `同样是 ${progress.after.weight} kg，从 ${progress.before.reps} 次做到 ${progress.after.reps} 次。`,
        evidence: [progress.before, progress.after].map(({ date, cardId, label }) => ({ date, cardId, label })),
      } : null,
    },
  };
}

const MEAL = /晚[饭餐]|午[饭餐]|早[饭餐]|下一餐|夜宵|外卖|菜单|点餐|吃(?:什么|啥|点啥|点什么)|怎么吃|想吃|不吃|不能吃|能吃吗|饮食/;
const MEAL_TIME = /晚[饭餐]|午[饭餐]|早[饭餐]|夜宵|外卖|点餐|这顿|下一餐/;
const GOAL_WORD = /减脂|减肥|减重|刷脂|瘦身|控制体重|增肌|增重|长肌肉|练大|变壮/;
const DIET_WORD = /吃|饮食|热量|卡路里|千卡|大卡|碳水|脂肪|蛋白|营养/;

/**
 * 按问句选话题。认不出的问题不再沿用上一轮的话题（以前问基础代谢会回一份训练复盘），
 * 只有像「那…」「为什么」这样的追问或很短的一句才接着上一轮聊，其余交给 general：有模型时模型自己选工具。
 */
export function chooseTopic(question: string, hint?: CoachTopic, previous?: CoachTopic): CoachTopic {
  if (hint) return hint;
  if ((/碳水|脂肪|蛋白质?|宏量|三大营养|营养素/.test(question) && /应该|目标|该吃|要吃|需要|建议|配比|比例|分配|怎么吃|吃多少|多少克|几克/.test(question))
    || (GOAL_WORD.test(question) && DIET_WORD.test(question) && !MEAL_TIME.test(question))) return 'macros';
  if (MEAL.test(question)) return 'meal';
  if (/代谢|BMR|TDEE|总消耗|每天消耗|一天消耗|日消耗|消耗了?多少|体重|晨重|称重|掉秤|胖了|瘦了/i.test(question)) return 'metabolism';
  if (/缺口|盈余|摄入|吃(?:得)?(?:多|少|够)了|吃够|热量|卡路里|千卡|大卡/.test(question)) return 'energy';
  if (GOAL_WORD.test(question) || /怎么练|练法|训练(?:建议|方案)|训练.{0,6}(?:怎么做|怎么安排|怎么调整|调整)|分化|(?:一周|每周)练几|练几[次天]|组数|练够|练得够|弱项|薄弱|短板|没练到|练少了|(?:肌群|部位).{0,4}(?:分布|平衡|均衡)/.test(question)) return 'training';
  // 碳水、蛋白、脂肪的比例或精力问题（#33）：带今天的摄入和每日消耗，按下一餐聊
  if (/碳水|蛋白|脂肪|碳蛋|比例|没劲|精力/.test(question)) return 'meal';
  if (/安排|训练计划|下次.{0,6}练/.test(question)) return 'plan';
  if (/卧推|深蹲|硬拉|器械|力量|复盘|进步|练得|练了几(?:天|次)|加不加|加(?:点|多少)?重量|加重吗|加重不|训练.{0,4}(?:怎样|怎么样|咋样)/.test(question)) return 'strength';
  if (/还是|哪个好|可以吗|行吗|怎么样/.test(question)
    && FOODS.some(food => [food.name, ...food.aliases.split(',')].some(name => name && question.includes(name)))) return 'meal';
  if (previous && /^(?:那|还有|然后|再|这|所以|为什么|为啥|如果|要是)|^.{0,6}$/.test(question.replace(/[？?！!。，,\s]/g, ''))) return previous;
  return 'general';
}

const GENERAL_REPLY = '这个问题我暂时答不上来。我能用你的手账回答：基础代谢和每日总代谢、热量缺口、三大营养该吃多少、训练怎么调整、下一餐怎么选、复盘近 30 天的力量、安排下次训练。换个说法试试，比如「我最近的基础代谢是多少」。';

/** 代谢、热量缺口、三大营养、训练建议：数字来自 lib/coach-data.ts，和回顾、训练统计一致 */
function dataContext(topic: CoachTopic, question: string, data: CoachData): Context {
  const charts = (chart: CoachChart | null) => (chart ? [chart] : []);
  const base = { evidence: [], plan: null };
  if (topic === 'metabolism') {
    const { facts, chart } = data.metabolism(rangeIn(question, 'd30'));
    return { ...base, facts, reply: metabolismReply(facts, question), charts: charts(chart) };
  }
  if (topic === 'energy') {
    const { facts, chart } = data.energy(rangeIn(question, 'd7'));
    return { ...base, facts, reply: energyReply(facts), charts: charts(chart) };
  }
  if (topic === 'macros') {
    const { facts, chart } = data.macros(goalIn(question, data.profileGoal()));
    return { ...base, facts, reply: macroReply(facts, goalMentioned(question) !== null), charts: charts(chart) };
  }
  if (topic === 'training') {
    const focus = trainingFocusIn(question, data.trainingGoal());
    const { facts, chart } = data.training(rangeIn(question, 'd30'), focus);
    return { ...base, facts: { ...facts, focus }, reply: trainingReply(facts, focus), charts: charts(chart) };
  }
  const thanks = /^(?:好的?|谢谢|多谢|感谢|嗯+|ok|收到|明白了?|知道了)[!！。～~]*$/i.test(question.trim());
  return { ...base, facts: { profile: data.profile() }, reply: thanks ? '不客气。' : GENERAL_REPLY, charts: [] };
}

function readEquipmentNotes() {
  return (getDb().prepare('SELECT equipment_note AS note FROM coach_turn WHERE equipment_note IS NOT NULL ORDER BY rowid DESC LIMIT 12')
    .all() as { note: string }[]).map(row => row.note);
}

function equipmentChangeDate(note: string, today: string) {
  const match = note.match(/(\d{4}-\d{2}-\d{2})|(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日/);
  if (!match) return null;
  const candidate = match[1] ?? `${match[2] ?? today.slice(0, 4)}-${match[3].padStart(2, '0')}-${match[4].padStart(2, '0')}`;
  const stamp = Date.parse(candidate);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === candidate && candidate <= today ? candidate : null;
}

function strengthContext(today: string, question: string, notes: string[], previousQuestions: string[]) {
  const days = journal(today, 30);
  const sets: WorkoutSet[] = days.flatMap(day => day.entries.flatMap(card => card.exercises.flatMap(exercise =>
    exercise.sets.flatMap(set => set.weight_kg !== null && set.reps !== null && set.reps > 0 ? [{
      date: day.date, cardId: card.id, exerciseName: exercise.exercise_name,
      weight: set.weight_kg, reps: set.reps,
      label: `${exercise.exercise_name} · ${set.weight_kg} kg × ${set.reps} 次`,
    }] : []))));
  const names = [...new Set(sets.map(set => set.exerciseName))];
  const query = [question, ...previousQuestions];
  const focus = query.map(text => names.find(name => text.includes(name))
    ?? names.find(name => mentionsExercise(text, name))).find(Boolean);
  const relevant = focus ? sets.filter(set => set.exerciseName === focus) : sets;
  const changes = notes.map(note => ({
    date: equipmentChangeDate(note, today),
    names: names.filter(name => mentionsExercise(note, name)),
  }));
  const groups = new Map<string, Map<string, WorkoutSet>>();
  for (const set of relevant) {
    const applicable = changes.filter(change => !change.names.length || change.names.includes(set.exerciseName));
    const segment = applicable.some(change => !change.date) ? set.date
      : applicable.filter(change => change.date && change.date <= set.date).length;
    const key = JSON.stringify([set.exerciseName, set.weight, segment]);
    const dates = groups.get(key) ?? new Map<string, WorkoutSet>();
    if ((dates.get(set.date)?.reps ?? 0) < set.reps) dates.set(set.date, set);
    groups.set(key, dates);
  }
  const comparisons = [...groups.values()].filter(dates => dates.size > 1).map(dates => {
    const series = [...dates.values()];
    const before = series[0];
    const after = series[series.length - 1];
    return { before, after };
  }).sort((a, b) => b.after.date.localeCompare(a.after.date)).slice(0, 3);
  const recentSets = relevant.slice(-8);
  const evidence = [...comparisons.flatMap(({ before, after }) => [before, after]), ...recentSets].map(
    ({ date, cardId, label }) => ({ date, cardId, label }),
  );
  const first = comparisons[0];
  const difference = first ? first.after.reps - first.before.reps : 0;
  const trainingDays = days.filter(day => day.entries.some(card => card.entry_type === 'workout')).length;
  const workoutSessions = days.flatMap(day => day.entries).filter(card => card.entry_type === 'workout').length;
  const focusSessions = new Set(relevant.map(set => set.cardId)).size;
  const latestSet = recentSets.at(-1);
  const isMachine = first ? MACHINE_WORDS.test(first.after.exerciseName) : false;
  const lead = focus
    ? `最近一个月你记过 ${focusSessions} 次${first?.after.exerciseName ?? focus}`
    : `最近一个月你记了 ${workoutSessions} 次训练`;
  const reply = first
    ? notes.length
      ? `${lead}，已经按你说的器械变化分开算了。${focus ? '' : `其中${first.after.exerciseName}`}同样 ${first.after.weight} kg，之前一组做 ${first.before.reps} 次，这回能做到 ${first.after.reps} 次了${difference > 0 ? '，在这个重量上的力量和耐力都更扎实了' : ''}。`
      : difference > 0
        ? `${lead}，${focus ? '同样' : `其中${first.after.exerciseName}有明显进步：同样`} ${first.after.weight} kg，之前一组做 ${first.before.reps} 次，这回能做到 ${first.after.reps} 次了，说明你在这个重量上的力量和耐力都扎实了不少。${isMachine ? '只要这两次用的是同一台器械，这就是实打实的进步。' : ''}`
        : `${lead}，${focus ? '' : `其中${first.after.exerciseName}`}同样 ${first.after.weight} kg，之前一组做 ${first.before.reps} 次，最近一次是 ${first.after.reps} 次。`
    : relevant.length && notes.length
      ? '换器械的事我记下了，会把前后的记录分开看。新器械目前记录还不多，再练一两回就能看出变化了。'
      : latestSet
        ? `${lead}，上次${latestSet.exerciseName}做的是 ${latestSet.weight} kg × ${latestSet.reps} 次。因为这个重量目前只记过这一回，等下次再用 ${latestSet.weight} kg 练一次，就能看出次数有没有往上涨了。`
        : '最近一个月还没有带重量和次数的训练记录，先记一次训练，后面就能帮你对比力量变化了。';
  return { evidence, facts: { days: days.length, trainingDays, comparisons, equipmentNotes: notes, recentSets }, reply, plan: null, charts: [] };
}

function mealContext(today: string, question: string) {
  const days = journal(today, 7);
  const current = days[days.length - 1];
  const meals = current.entries.filter(card => card.entry_type === 'meal');
  const evidence = meals.map(card => ({ date: today, cardId: card.id, label: card.summary_title }));
  const options = getDb().prepare('SELECT food_name AS name FROM meal_items JOIN entries ON entry_id = entries.id WHERE user_id = ? AND is_deleted = 0 AND date BETWEEN ? AND ? GROUP BY food_name ORDER BY COUNT(*) DESC LIMIT 8')
    .all('local', dayOffset(today, -6), today);
  const workouts = current.entries.filter(card => card.entry_type === 'workout');
  const budget = readNutritionBudget();
  const intake = current.daily_summary.intake;
  const ate = meals.map(card => card.summary_title.replace(/^(?:早餐|午餐|晚餐|加餐|夜宵)\s*[·・]\s*/, '')).join('、');
  const loggedMacros = [
    intake.carbs_g !== null ? `${Math.round(intake.carbs_g)} 克碳水` : '',
    intake.protein_g !== null ? `${Math.round(intake.protein_g)} 克蛋白质` : '',
    intake.fat_g !== null ? `${Math.round(intake.fat_g)} 克脂肪` : '',
  ].filter(Boolean);
  const targetMacros = budget ? [
    intake.carbs_g !== null ? `${budget.targetMacros.carbs_g} 克碳水` : '',
    intake.protein_g !== null ? `${budget.targetMacros.protein_g} 克蛋白质` : '',
    intake.fat_g !== null ? `${budget.targetMacros.fat_g} 克脂肪` : '',
  ].filter(Boolean) : [];
  const macroLine = loggedMacros.length
    ? `目前大约吃了 ${loggedMacros.join('、')}${targetMacros.length ? `（按你现在的目标，全天大概是 ${targetMacros.join('、')}）` : ''}。`
    : '';
  const reply = meals.length
    ? `看你今天前面吃了${ate}${workouts.length ? '，训练也做完了' : ''}。${macroLine}下一餐的话，优先选瘦肉、鱼虾或者豆制品配点蔬菜，尽量避开高油高盐的油炸菜和浓汤。要是手头有几个备选方案，你直接发过来，我来帮你二选一。`
    : `今天还没有饮食记录${workouts.length ? '，不过训练已经做完了' : ''}。下一餐的话，可以安排主食配一份瘦肉、鱼虾或者豆制品，再加点蔬菜。要是有几个想吃的选项，直接发过来我帮你挑。`;
  return {
    evidence, reply, plan: null, charts: [],
    facts: { meals: meals.map(card => card.items.map(item => item.food_name)),
      training: workouts.map(card => card.summary_title),
      ...(/热量|卡路里|千卡|蛋白(?:质)?(?:多少|够不够)|多少(?:克|蛋白)|摄入量|宏量|碳水|脂肪/.test(question)
        ? { knownIntake: intake } : {}),
      recentFoods: options },
    todayIntake: intake,
  };
}

function planContext(today: string, notes: string[]) {
  const date = dayOffset(today, 1);
  const db = getDb();
  const existing = new Set(getPlan(date).map(item => item.exercise_id));
  const recent = journal(today, 30).flatMap(day => day.entries)
    .findLast(card => card.entry_type === 'workout' && card.exercises.some(exercise => exercise.sets.length));
  const movements = recent?.exercises ?? [];
  const pendingChanges = notes.filter(note => {
    const changed = equipmentChangeDate(note, today);
    return !changed || (recent && recent.date < changed);
  });
  const byName = db.prepare('SELECT id FROM exercise WHERE zh_name = ? OR name = ? LIMIT 2');
  const exercises: CoachPlan['exercises'] = [];
  let variedWeight = false;
  for (const movement of movements) {
    if (pendingChanges.some(note => mentionsExercise(note, movement.exercise_name)
      || !movements.some(other => mentionsExercise(note, other.exercise_name)))) continue;
    const mapped = dictionary.find(entry => entry.id === movement.exercise_id || entry.name_zh === movement.exercise_name);
    const matches = byName.all(movement.exercise_name, movement.exercise_name) as { id: string }[];
    const exercise = getExercise(mapped?.legacy_id ?? (matches.length === 1 ? matches[0].id : ''));
    const sets = movement.sets.flatMap(({ weight_kg, reps }) =>
      weight_kg !== null && weight_kg >= 0 && reps !== null && reps > 0 ? [{ weight: weight_kg, reps }] : []);
    if (!exercise || existing.has(exercise.id) || !sets.length) continue;
    if (new Set(sets.map(set => set.weight)).size > 1) variedWeight = true;
    existing.add(exercise.id);
    exercises.push({
      id: exercise.id, name: movement.exercise_name,
      sets: Math.min(20, sets.length),
      reps: Math.min(100, Math.round(sets.reduce((sum, set) => sum + set.reps, 0) / sets.length)),
      weight: Math.min(500, Math.min(...sets.map(set => set.weight))),
    });
    if (exercises.length === 4) break;
  }
  const plan = exercises.length ? { date, exercises } : null;
  const evidence = recent ? exercises.map(item => ({ date: recent.date, cardId: recent.id, label: item.name })) : [];
  const dayLabel = date === dayOffset(today, 1) ? '明天' : date;
  const reply = plan
    ? `${variedWeight
      ? `先照着你上次练的内容，把${dayLabel}的训练草案排出来了。上次加减过重量的动作，先按较轻的那组填上了，你看看要不要调。`
      : `先照着你上次练的内容，把${dayLabel}的训练草案排出来了，你看看下面的动作和重量要不要调。`}${pendingChanges.length ? '另外你提过换了器械的动作，还没摸准新重量，这次就先没往里放。' : ''}`
    : '暂时还没有能直接复用的训练动作，你可以先记一次训练，或者去训练页按部位挑几个。';
  return { evidence, reply, plan, facts: { plan }, charts: [] };
}

async function coachReply(
  context: Context,
  topic: CoachTopic,
  history: CoachTurn[],
  question: string,
  equipmentNotes: string[],
  data: CoachData,
): Promise<{ reply: string; charts: CoachChart[] }> {
  const local = { reply: context.reply, charts: context.charts };
  const memories = [...new Map(
    [...getAlwaysOnMemories(), ...searchMemories(question, 5)].map(memory => [memory.id, memory]),
  ).values()].slice(0, 12).map(({ kind, content }) => ({ kind, content }));
  const dailyBudget = readNutritionBudget(data.todayTdee());
  try {
    const res = await fetch('/functions/v1/app', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'coach',
        topic,
        topicLabel: COACH_TOPICS[topic],
        question,
        fallbackReply: context.reply,
        records: context.facts,
        dailyBudget,
        todayIntake: context.todayIntake,
        equipmentNotes,
        goal: getTrainingProfile().goal,
        memories,
        history: history.slice(-4).map(({ question: q, reply: r }) => ({ question: q, reply: r })),
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return local;
    const json = await res.json() as { reply?: string };
    const reply = typeof json?.reply === 'string' ? publicReply(json.reply, context.reply) : context.reply;
    return { reply, charts: context.charts };
  } catch {
    return local;
  }
}

export async function askCoach(id: string, question: string, hint?: CoachTopic): Promise<CoachState> {
  const db = getDb();
  if (db.prepare('SELECT 1 FROM coach_turn WHERE id = ?').get(id)) return getCoachState();
  const history = readTurns();
  const topic = chooseTopic(question, hint, history.at(-1)?.topic);
  const today = todayStr();
  const equipmentNote = !/[？?]|为什么|如果/.test(question)
    && /(?:换|改|不同|不是同一).{0,8}(?:器械|机型)|(?:器械|机型).{0,8}(?:换|不同)/.test(question) ? question : null;
  const notes = equipmentNote ? [equipmentNote, ...readEquipmentNotes()] : readEquipmentNotes();
  const data = coachData(db, today);
  const context: Context = topic === 'meal' ? mealContext(today, question)
    : topic === 'plan' ? planContext(today, notes)
    : topic === 'strength' ? strengthContext(today, question, notes, history.filter(turn => turn.topic === 'strength').slice(-6).reverse().map(turn => turn.question))
    : dataContext(topic, question, data);
  const { reply, charts } = topic === 'plan' || (topic === 'strength' && notes.length)
    ? { reply: context.reply, charts: context.charts }
    : await coachReply(context, topic, history, question, notes, data);
  const evidence = [...new Map(context.evidence.map(item => [`${item.cardId}:${item.label}`, item])).values()];
  db.prepare('INSERT OR IGNORE INTO coach_turn (id, question, topic, reply, evidence, equipment_note, plan, charts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, question, topic, reply, JSON.stringify(evidence), equipmentNote, context.plan ? JSON.stringify(context.plan) : null,
      charts.length ? JSON.stringify(charts) : null);
  return getCoachState();
}

export function confirmCoachPlan(id: string): CoachState | null {
  const db = getDb();
  const confirmed = transaction(db, () => {
    const turn = db.prepare('SELECT rowid, plan, confirmed_at FROM coach_turn WHERE id = ?').get(id) as
      (Pick<TurnRow, 'plan' | 'confirmed_at'> & { rowid: number }) | undefined;
    if (!turn?.plan) return false;
    if (turn.confirmed_at) return true;
    const plan = JSON.parse(turn.plan) as CoachPlan;
    if (plan.date < todayStr() || db.prepare('SELECT 1 FROM coach_turn WHERE rowid > ? AND equipment_note IS NOT NULL LIMIT 1').get(turn.rowid)) {
      return false;
    }
    const existing = new Set(getPlan(plan.date).map(item => item.exercise_id));
    for (const item of plan.exercises) {
      if (existing.has(item.id)) continue;
      const exercise = getExercise(item.id);
      if (!exercise) throw new Error('动作已不可用');
      addPlanItem(exercise, { ...item, date: plan.date });
      existing.add(item.id);
    }
    db.prepare('UPDATE coach_turn SET confirmed_at = ? WHERE id = ?').run(new Date().toISOString(), id);
    return true;
  });
  return confirmed ? getCoachState() : null;
}
