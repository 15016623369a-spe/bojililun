#!/usr/bin/env node
/**
 * 把 data/dish-families.json 里的菜品同步进本地营养数据（npm run food:sync）：
 *   1. nutrition-catalog.json 的 families：中文名 → 有出处的条目（识别出的菜按出处每 100 g 计营养）；
 *   2. food-reference.json：本地解析认得这些名字，带默认份量、别名和每个的克数。
 * 只用 catalog 里已有出处的条目；ref 不存在会直接报错，不会写入。fndds: 开头的条目要先用 scripts/import-fndds.py 从 USDA 的压缩包导入。
 * 重新导入原始数据（scripts/import-nutrition.py）时也会读同一个文件，菜品不会丢。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const write = (p, data, compact = false) =>
  writeFileSync(new URL(`../${p}`, import.meta.url), (compact ? JSON.stringify(data) : JSON.stringify(data, null, 2)) + '\n');

const { dishes } = read('data/dish-families.json');
const catalog = read('data/nutrition-catalog.json');
const reference = read('data/food-reference.json');

const problems = [];
const seenNames = new Map();
for (const d of dishes) {
  if (!d.key || !Array.isArray(d.names) || !d.names.length) problems.push(`缺少 key 或 names：${JSON.stringify(d)}`);
  if (!catalog.foods[d.ref]) problems.push(`${d.names?.[0]}：出处 ${d.ref} 不在 nutrition-catalog.json 里${d.ref?.startsWith('fndds:') ? '（先运行 python3 scripts/import-fndds.py <FNDDS 压缩包>）' : ''}`);
  if (!(d.grams > 0)) problems.push(`${d.names?.[0]}：默认份量 grams 必须大于 0`);
  for (const n of d.names ?? []) {
    if (seenNames.has(n)) problems.push(`「${n}」同时出现在 ${seenNames.get(n)} 和 ${d.key}`);
    seenNames.set(n, d.key);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// 1. families：去掉旧的菜品条目再写一遍，原有的食材族（chicken、rice…）不动
for (const key of Object.keys(catalog.families)) if (key.startsWith('dish:')) delete catalog.families[key];
const familyAliases = new Set(Object.entries(catalog.families).flatMap(([, [aliases]]) => aliases));
for (const d of dishes) {
  const clash = d.names.find((n) => familyAliases.has(n));
  if (clash) { console.error(`「${clash}」已在原有食材族里，换个名字或从 dish-families.json 删掉`); process.exit(1); }
  // 第 5 项是近似匹配的说明（「按猪肉豆腐炒菜计」），卡片上和份量假设写在一起
  catalog.families[`dish:${d.key}`] = d.basis ? [d.names, null, d.ref, null, d.basis] : [d.names, null, d.ref, null];
}

// 2. food-reference：同名（含别名）的旧条目换成有出处的版本
const round = (n, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
const dishNames = new Set(dishes.flatMap((d) => d.names));
const kept = reference.filter((f) => !f.source?.startsWith('dish:') && !dishNames.has(f.food_name));
const added = dishes.map((d) => {
  const food = catalog.foods[d.ref];
  const scale = d.grams / 100;
  return {
    food_name: d.names[0],
    ...(d.names.length > 1 ? { aliases: d.names.slice(1) } : {}),
    portion_text: d.portion,
    estimated_grams: d.grams,
    ...(d.piece ? { piece_grams: d.piece } : {}),
    kcal: Math.round(food.kcal * scale),
    protein_g: round(food.protein_g * scale),
    carbs_g: round(food.carbs_g * scale),
    fat_g: round(food.fat_g * scale),
    confidence: 'estimated',
    source: `dish:${d.key}`,
  };
});

write('data/nutrition-catalog.json', catalog, true);
write('data/food-reference.json', [...kept, ...added]);
console.log(`已同步 ${dishes.length} 个菜品（替换 ${reference.length - kept.length} 个旧条目），food-reference 共 ${kept.length + added.length} 条`);
