import { estimateNutrition } from './ledger-nutrition';
import { parseSchema, validateParse } from './ledger-contract';
import foodReference from '../data/food-reference.json';
import dictionary from '../data/exercises-seed.json';
import { detectIntent } from './intent';
import { mentionedMuscles } from './journal';
import type { Draft, Parsed, Source } from './ledger';
import type { Item, Movement } from './calculations';

type Hit<T> = { start: number; end: number; value: T };

/** 一句话里所有名字出现的位置：长名优先、互不重叠，所以「哑铃卧推」不会再拆出「卧推」 */
function findNames<T>(text: string, entries: { names: string[]; value: T }[]): Hit<T>[] {
  const hits: Hit<T>[] = [];
  for (const { names, value } of entries)
    for (const name of names)
      for (let i = name ? text.indexOf(name) : -1; i >= 0; i = text.indexOf(name, i + 1))
        hits.push({ start: i, end: i + name.length, value });
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const taken: Hit<T>[] = [];
  for (const h of hits) if (!taken.some((t) => h.start < t.end && t.start < h.end)) taken.push(h);
  return taken.sort((a, b) => a.start - b.start);
}

const HAN = /\p{Script=Han}/u;
/** 动作名到这里就断开：连接词、虚词、动词、数字、单位和量词 */
const NAME_STOP = /[和跟与及或、还没再又就也然后先是在了着过吃喝记做练各每共都到用一二两三四五六七八九十百千半几公斤组次个]/;
/** 动作名前后常带的说法，不算进动作名 */
const LEAD_FILLER = /^(?:今天|今早|今晚|昨天|昨晚|刚才|刚刚|早上|早晨|上午|中午|下午|晚上|然后|接着|之后|最后|还有|还|再|又|先|也|就|我|去|在|了)+/;
const TAIL_FILLER = /(?:了|完|一下)+$/;

/**
 * 把命中的词典名往两边扩到整个词。词典名前后还连着别的字（「哈克深蹲」里的「深蹲」、「哑铃划船」里的「划船」），
 * 说明用户说的是词典外的另一个动作：按原话记下名字，不套用词典里的动作。
 */
function spokenName(part: string, hit: { start: number; end: number }, from: number, to: number) {
  let l = hit.start, r = hit.end;
  while (l > from && HAN.test(part[l - 1]) && !NAME_STOP.test(part[l - 1])) l--;
  while (r < to && HAN.test(part[r]) && !NAME_STOP.test(part[r])) r++;
  const before = part.slice(l, hit.start).replace(LEAD_FILLER, '');
  const after = part.slice(hit.end, r).replace(TAIL_FILLER, '');
  return before || after ? before + part.slice(hit.start, hit.end) + after : null;
}

type SeedExercise = (typeof dictionary)[number];

/**
 * 一句话里提到的动作，按出现顺序：命中词典的给出词典条目；词典名前后连着别的字时 dict 为 null，name 是原话。
 * 记录解析和「再加一个飞鸟」排计划都用它。
 */
export function mentionedExercises(part: string): { dict: SeedExercise | null; name: string }[] {
  const hits = findNames(part, dictionary.map((e) => ({ names: [e.name_zh, ...e.aliases], value: e })));
  const out: { dict: SeedExercise | null; name: string }[] = [];
  hits.forEach((hit, i) => {
    const said = spokenName(part, hit, hits[i - 1]?.end ?? 0, hits[i + 1]?.start ?? part.length);
    const found = said ? { dict: null, name: said } : { dict: hit.value, name: hit.value.name_zh };
    if (!out.some((m) => m.name === found.name)) out.push(found);
  });
  return out;
}

/** 词典外的动作：名字照原话，肌群按名字里提到的部位 */
const unlisted = (name: string): Movement & { exercise_id: null } => ({
  exercise_id: null,
  exercise_name: name,
  primary_muscles: mentionedMuscles(name).slice(0, 1),
  secondary_muscles: [],
  sets: [],
});

const AMOUNT = /(\d+(?:\.\d+)?|[一二两三四五六七八九十半])\s*(克|g|杯|碗|份|盘|笼|个|只|颗|块|张|根|片|勺)/gi;
/** 按个数数的量词：食物有「每个多少克」时按个数折算，没有时和「一份」一样 */
const PIECE_UNIT = /个|只|颗|块|张|根|片/;

/** 本地食物表（data/food-reference.json）：菜品带别名和每个的克数，见 data/dish-families.json */
type FoodRef = {
  food_name: string;
  aliases?: string[];
  portion_text: string;
  estimated_grams: number;
  piece_grams?: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  confidence: string;
};
const foods = foodReference as FoodRef[];

/** 食物名到这里就断开：连接词、动词、数字、量词和「的、约」 */
const FOOD_STOP = /[和跟与及或、还没再又就也然后先是在了着过吃喝加配一二两三四五六七八九十百千半几个只颗块张根片碗份杯盘笼勺克的约点些\d\s]/;
/** 食物名前常带的时间、餐次说法 */
const FOOD_LEAD = /^(?:今天|今早|今晚|昨天|昨晚|刚才|刚刚|早上|早晨|上午|中午|下午|晚上|早饭|午饭|晚饭|早餐|午餐|晚餐|夜宵|宵夜|加餐|我)+/;

/**
 * 食物表里的名字前后还连着别的字（「番茄炒蛋」里的「炒蛋」、「鸡蛋饼」里的「鸡蛋」），
 * 说的是表外的另一道菜：返回整道菜的名字和位置，不套用表里的营养。
 */
function spokenFood(part: string, hit: { start: number; end: number }, from: number, to: number) {
  let l = hit.start, r = hit.end;
  while (l > from && HAN.test(part[l - 1]) && !FOOD_STOP.test(part[l - 1])) l--;
  while (r < to && HAN.test(part[r]) && !FOOD_STOP.test(part[r])) r++;
  const before = part.slice(l, hit.start).replace(FOOD_LEAD, '');
  const after = part.slice(hit.end, r);
  if (!before && !after) return null;
  return { start: hit.start - before.length, end: r, name: before + part.slice(hit.start, hit.end) + after };
}

/** 一段话里没认出的菜：去掉时间、动词、份量后剩下的一个中文词（2–10 个字） */
function leftoverFood(segment: string): string | null {
  const name = segment
    .replace(/^.*?(?:吃了|喝了|吃|喝)/, '')
    .replace(new RegExp(AMOUNT.source, 'gi'), '')
    .replace(FOOD_LEAD, '')
    .replace(/^(?:了|点|些|一点|一些)+|(?:了|吧|呢)+$/g, '')
    .trim();
  return /^\p{Script=Han}{2,10}$/u.test(name) && !/练|组|次|公斤|体重|称/.test(name) ? name : null;
}

function explicitScaleWeight(text: string): number | null {
  // Only apply to single-item records and explicit statements about how the weight was measured.
  if (!/下锅前|烹调前|带骨重量|帶骨重量|生重|熟重|净重|淨重/.test(text)) return null;
  const grams = new Set(
    Array.from(
      text.matchAll(/(\d+(?:\.\d+)?)\s*(千克|公斤|kg|克|g|斤)(?![a-z])/gi),
      ([, value, unit]) => Number(value) * (/kg|千克|公斤/i.test(unit) ? 1000 : unit === '斤' ? 500 : 1),
    ),
  );
  return grams.size === 1 ? [...grams][0] : null;
}

export async function parseInput(text: string, photo: string | undefined, source: Source): Promise<Parsed> {
  const note = text.match(/(?:备注[：:]?)([^，,。；;]+)/)?.[1]?.trim() ?? null;
  const base = {
    logged_at: new Date().toISOString(),
    confidence: 'estimated' as const,
    raw_text: text || null,
    note,
    feeling_tags: ['有点力竭', '轻松', '疲劳'].filter((tag) => text.includes(tag)),
  };
  const compatible =
    process.env.AI_API_KEY && ['openai', 'compatible'].includes(process.env.AI_PROVIDER ?? '');
  const deepseek = !compatible && !photo && process.env.DEEPSEEK_API_KEY;
  if (compatible || deepseek) {
    try {
      const url = deepseek
        ? 'https://api.deepseek.com'
        : process.env.AI_BASE_URL || 'https://api.openai.com/v1';
      const key = deepseek || process.env.AI_API_KEY;
      const model = deepseek
        ? process.env.DEEPSEEK_MODEL || 'deepseek-chat'
        : process.env.AI_MODEL || 'gpt-4o-mini';
      const content: unknown[] = [{ type: 'text', text: text || '记录图中的食物或训练' }];
      if (photo) content.push({ type: 'image_url', image_url: { url: photo } });
      const res = await fetch(url.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: `输出 JSON，提问返回 {route:"qa",question}，陈述返回 {route:"record",records:[...]}，混合吃练称重要拆多条。每条含 entry_type(meal/workout/body_metrics/plan_draft),summary_title,note,feeling_tags,confidence(exact/estimated)。饮食 items 含 food_name（净食材名，例如鸡腿肉）、food_state(raw/cooked/unknown，以所报重量称量时状态为准)、weight_basis(bone_in/edible/unknown)、portion_text、estimated_grams（用户报的原始重量，不提前扣骨）、kcal整数,protein_g,carbs_g,fat_g,confidence。估算只限单项，未知用null。训练 exercises:[{exercise_name,sets:[{weight_kg,reps,duration_sec}]}]，未报组数 sets:[]，勿猜测。体征 weight_kg,body_fat_pct。note 由用户维护，返回 null。做法和估算依据只写对应食物的 portion_text，不为“没吃别的”建食物项。区分做饭用料与实际吃下的重量：例如用500克鸡肉煲汤、撇去浮油，应记鸡肉汤一份，把原料重量和撇油写入对应食物的 portion_text；食物可辨认时，请你根据用户原话、做法和常见食用份量，对每一项实际摄入的克数、蛋白、碳水、脂肪、千卡给出最合理的单点估计。未说明份量时在portion_text写明“暂按…”的假设，整项标estimated。只提到喝汤时按喝下的汤估算，不把整锅肉算进去；提到也吃了肉才计入肉。用户提供包装标注或实测数据时优先保留。只有无法辨认食物或无法合理假设时留null。不要把用户觉得脂肪少写成确切脂肪数。纯照片将描述放raw_text。结构必须符合：${JSON.stringify(parseSchema)}。可选 quick_pick：每张只问一个明确的高影响歧义，用户已经说明时不要追问。默认假设填写到 items，记录先保存。饮食选项必须有2-4个具体标签，使用 kind=meal，edits 仅改已有 item_index（从0开始）的 measured_grams、food_state、weight_basis，可传 [] 表示该项就是默认；服务端会加跳过。若歧义涉及混合餐总重，先拆为可计算食材（鸡肉、牛肉、米饭等），给每种解释对应的各食材克数，别把同一个500克分配给每种食材。例如“500克鸡肉做的鸡肉牛肉饭”，问“500克指鸡肉还是整份饭？”，给“500克指鸡肉”和“500克是整份饭”两项，整份饭解释里各食材的克数合计500。饮品糖度或是否喝汤可把糖或汤作为独立明细，用克数（0=没吃）表达。训练只在缺少组数时给 kind=workout，exercise_index 对应动作，提供2-4个具体组数，不擅自补入默认训练组。不要在选项写热量或营养值。参考份量：${JSON.stringify(foods)}`,
            },
            { role: 'user', content },
          ],
        }),
      });
      if (!res.ok) throw Error('解析服务暂时不可用');
      const out = JSON.parse((await res.json()).choices[0].message.content);
      // Optional suggestions are independently validated so malformed AI patches cannot drop a record.
      if (out.route === 'record' && Array.isArray(out.records)) {
        for (const record of out.records) {
          if (record && typeof record === 'object' && record.quick_pick !== undefined) {
            try {
              validateParse({ route: 'record', records: [record] });
            } catch {
              delete record.quick_pick;
            }
          }
        }
      }
      validateParse(out);
      if (out.route === 'qa' && typeof out.question === 'string') return out;
      if (out.route !== 'record' || !Array.isArray(out.records)) throw Error('解析格式异常');
      return {
        route: 'record',
        records: out.records.map((r: Draft) => ({
          ...base,
          ...r,
          note,
          ...(r.entry_type === 'meal'
            ? {
                items: r.items?.map((i) =>
                  estimateNutrition(
                    i,
                    true,
                    out.records.length === 1 && r.items?.length === 1 && i.weight_basis === 'bone_in'
                      ? explicitScaleWeight(text)
                      : null,
                  ),
                ),
              }
            : {}),
          logged_at: base.logged_at,
          raw_text: text || r.raw_text || null,
          confidence: source === 'photo' ? 'estimated' : r.confidence,
        })),
      };
    } catch (error) {
      if (photo || !text.trim()) throw error;
      // Text can still be recorded with the local parser if the provider is unavailable.
    }
  }
  if (photo) {
    // 没有识别服务：照片照样记成这一餐。补了一句（「半碗饭」）就按本地食物表解析，没写或认不出就记「这一餐」，热量待补，不编数字
    const meal: Draft = { ...base, entry_type: 'meal', summary_title: '这一餐', items: [{ food_name: '这一餐', confidence: 'estimated' } as Item] };
    if (text.trim()) {
      try {
        const local = await parseInput(text, undefined, source);
        if (local.route === 'record' && local.records.some((r) => r.entry_type === 'meal')) return local;
      } catch { /* 认不出就按待补记 */ }
    }
    return { route: 'record', records: [meal] };
  }
  if (detectIntent(text).intent === 'question') return { route: 'qa', question: text };
  const records: Draft[] = [];
  const number = (v: string) =>
    Number(
      (
        { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 } as Record<
          string,
          number
        >
      )[v] ?? v,
    );
  for (const part of text.split(/[，,。；;\n]/).filter(Boolean)) {
    if (/^(?:我|然后|就|我就)*(?:没|没有|没再)(?:吃|喝)/.test(part.trim())) continue;
    // 「负重 20 公斤」「加重 5 公斤」说的是训练重量，不是体重
    const weight = part.match(/(?:体重|称了?|(?<![负加])重)\s*(\d+(?:\.\d+)?)\s*(kg|公斤|千克|斤)?/i);
    if (weight)
      records.push({
        ...base,
        entry_type: 'body_metrics',
        summary_title: '体重',
        weight_kg: Number(weight[1]) / (weight[2] === '斤' ? 2 : 1),
        confidence: 'exact',
      });
    const count = part.match(/(\d+|[一二两三四五六七八九十])\s*组/);
    const moves: Movement[] = mentionedExercises(part).map(({ dict, name }) =>
      dict ? { ...dict, exercise_id: dict.id, exercise_name: dict.name_zh, sets: [] } : unlisted(name),
    );
    // 词典里一个动作都没有、但说了组数：按句首的动作名照原话记下（「器械推胸 40 公斤 12 次 3 组」）
    if (!moves.length && count) {
      const name = (part.slice(0, part.search(/[\d\s]/) < 0 ? part.length : part.search(/[\d\s]/)).match(/\p{Script=Han}+/u)?.[0] ?? '')
        .replace(LEAD_FILLER, '')
        .replace(TAIL_FILLER, '');
      if (name && !foods.some((f) => name.includes(f.food_name))) moves.push(unlisted(name));
    }
    if (moves.length) {
      const kg = part.match(/(\d+(?:\.\d+)?)\s*(kg|公斤)/i),
        reps = part.match(/(\d+)\s*次/);
      if (count && number(count[1]) > 300) throw Error('组数过多');
      records.push({
        ...base,
        entry_type: /想练|计划/.test(part) ? 'plan_draft' : 'workout',
        summary_title: moves.map((m) => m.exercise_name).join('、'),
        exercises: moves.map((m) => ({
          ...m,
          sets: Array.from({ length: count ? number(count[1]) : 0 }, () => ({
            weight_kg: kg ? Number(kg[1]) : null,
            reps: reps ? Number(reps[1]) : null,
            duration_sec: null,
          })),
        })),
      });
    }
    // 份量跟着食物走：句子先说份量（「200 克米饭」）就归后面的食物，先说食物（「米饭 200 克」）就归前面的食物
    const allHits = findNames(part, foods.map((f) => ({ names: [f.food_name, ...(f.aliases ?? [])], value: f })));
    // 表里的名字是更长的词的一部分（「番茄炒蛋」里的「炒蛋」）：是表外的菜，记成待补，不套用表里的营养
    const unknown: { start: number; end: number; name: string }[] = [];
    const known: typeof allHits = [];
    allHits.forEach((hit, i) => {
      const said = spokenFood(part, hit, allHits[i - 1]?.end ?? 0, allHits[i + 1]?.start ?? part.length);
      if (!said) known.push(hit);
      else if (!unknown.some((u) => u.name === said.name)) unknown.push(said);
    });
    const foodHits = known.filter((h, i, all) => all.findIndex((o) => o.value === h.value) === i);
    // 用「和、还有、配」连起来的几样里，一个名字都没认出的那段也是一道菜：同样记成待补，不悄悄丢掉
    if (foodHits.length || unknown.length) {
      let offset = 0;
      for (const segment of part.split(/(和|跟|与|及|以及|还有|加上|配|、)/)) {
        const start = offset;
        offset += segment.length;
        const end = offset;
        if (/^(?:和|跟|与|及|以及|还有|加上|配|、)$/.test(segment)) continue;
        if ([...foodHits, ...unknown].some((h) => h.start < end && start < h.end)) continue;
        const name = leftoverFood(segment);
        if (name && !unknown.some((u) => u.name === name)) unknown.push({ start, end, name });
      }
    }
    const amounts = [...part.matchAll(AMOUNT)].filter(
      (a) => !foodHits.some((h) => a.index! < h.end && h.start < a.index! + a[0].length),
    );
    const leading = amounts.length > 0 && foodHits.length > 0 && amounts[0].index! < foodHits[0].start;
    // 份量要紧挨着食物，中间只能有空格或「的、约」之类，不跨过别的词（「500 克鸡肉做的牛肉饭」里的 500 克不归牛肉）
    const adjacent = (gap: string) => /^[\s的约大概左右:：]*$/.test(gap);
    const items = foodHits
      .map((hit) => {
        const f = hit.value;
        const amount = leading
          ? amounts.filter((a) => a.index! + a[0].length <= hit.start && adjacent(part.slice(a.index! + a[0].length, hit.start))).at(-1)
          : amounts.find((a) => a.index! >= hit.end && adjacent(part.slice(hit.end, a.index!)));
        const quantity = amount ? (amount[1] === '半' ? 0.5 : number(amount[1])) : 1;
        // 「200 克」按克数；「十个饺子」有每个的克数时按个数折算；其余按份
        const factor = amount && /克|g/i.test(amount[2])
          ? quantity / f.estimated_grams
          : amount && PIECE_UNIT.test(amount[2]) && f.piece_grams
            ? (quantity * f.piece_grams) / f.estimated_grams
            : quantity;
        const scaled = (n: number) => Math.round(n * factor * 1000) / 1000;
        return {
          ...f,
          portion_text: amount ? amount[0].trim() : f.portion_text,
          estimated_grams: scaled(f.estimated_grams),
          kcal: Math.round(f.kcal * factor),
          protein_g: scaled(f.protein_g),
          carbs_g: scaled(f.carbs_g),
          fat_g: scaled(f.fat_g),
          confidence: 'estimated' as const,
        };
      });
    // 表外的菜：名字照原话，份量照原话，热量留空待补（不编数字）
    const pending = unknown.sort((a, b) => a.start - b.start).map((u) => ({
      food_name: u.name,
      portion_text: [...part.slice(Math.max(0, u.start - 6), u.end + 6).matchAll(AMOUNT)][0]?.[0].trim() ?? null,
      estimated_grams: null,
      kcal: null,
      protein_g: null,
      carbs_g: null,
      fat_g: null,
      confidence: 'estimated' as const,
    }));
    if (items.length || pending.length || /吃|喝|加餐/.test(part)) {
      const ordered = [
        ...items.map((i) => ({ at: foodHits.find((h) => h.value.food_name === i.food_name)?.start ?? 0, item: estimateNutrition(i as unknown as Item, false) })),
        ...pending.map((p, i) => ({ at: unknown[i].start, item: p as unknown as Item })),
      ].sort((a, b) => a.at - b.at).map((x) => x.item);
      records.push({
        ...base,
        entry_type: 'meal',
        summary_title: ordered.map((i) => i.food_name).join('、') || part,
        items: ordered.length ? ordered : [{ food_name: part, confidence: 'estimated' } as Item],
      });
    }
  }
  if (!records.length) throw Error('请补充食物名、动作名或体重');
  return { route: 'record', records };
}
