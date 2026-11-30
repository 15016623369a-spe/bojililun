#!/usr/bin/env python3
"""
把 USDA FoodData Central「Survey (FNDDS)」里被 data/dish-families.json 引用的菜品写进 nutrition-catalog.json。

    python3 scripts/import-fndds.py FoodData_Central_survey_food_csv_2024-10-31.zip
    npm run food:sync

数据来源：USDA Agricultural Research Service, FoodData Central, Survey (FNDDS) 2021-2023，2024-10-31 发布，公有领域（CC0）。
下载：https://fdc.nal.usda.gov/download-datasets（Survey Foods → CSV）。
只导入 dish-families.json 里写了 ref 为 fndds:<FDC ID> 的条目，每 100 g 的千卡、蛋白、碳水、脂肪原样取自数据集，键名保留 FDC ID。
"""
import csv
import io
import json
import sys
import zipfile
from pathlib import Path

if len(sys.argv) != 2:
    sys.exit('用法：python3 scripts/import-fndds.py FoodData_Central_survey_food_csv_<日期>.zip')

root = Path(__file__).resolve().parent.parent
catalog_path = root / 'data' / 'nutrition-catalog.json'
dishes = json.loads((root / 'data' / 'dish-families.json').read_text(encoding='utf-8'))['dishes']
wanted = {d['ref'].split(':', 1)[1] for d in dishes if d['ref'].startswith('fndds:')}

# FNDDS 的 food_nutrient 用营养素编号：208 能量 kcal、203 蛋白、205 碳水（差减法）、204 总脂肪
FIELDS = {'208': 'kcal', '203': 'protein_g', '205': 'carbs_g', '204': 'fat_g'}

with zipfile.ZipFile(sys.argv[1]) as archive:
    def rows(table):
        path = next(f for f in archive.namelist() if f.endswith('/' + table + '.csv'))
        return csv.DictReader(io.TextIOWrapper(archive.open(path), encoding='utf-8-sig'))

    names = {r['fdc_id']: r['description'] for r in rows('food') if r['fdc_id'] in wanted}
    values = {}
    for r in rows('food_nutrient'):
        if r['fdc_id'] in wanted and r['nutrient_id'] in FIELDS:
            values.setdefault(r['fdc_id'], {})[FIELDS[r['nutrient_id']]] = float(r['amount'])

missing = sorted(i for i in wanted if i not in names or len(values.get(i, {})) != 4)
if missing:
    sys.exit('数据集里找不到这些 FDC ID 或营养不全：' + ', '.join(missing))

catalog = json.loads(catalog_path.read_text(encoding='utf-8'))
for key in [k for k in catalog['foods'] if k.startswith('fndds:')]:
    del catalog['foods'][key]
for fdc_id in sorted(wanted):
    # FNDDS 是「按吃下去的样子」记录的成品，按熟食处理
    catalog['foods']['fndds:' + fdc_id] = dict(name=names[fdc_id], state='cooked', aliases=[], refuse=None, **values[fdc_id])

catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(f'已导入 {len(wanted)} 个 FNDDS 菜品，下一步运行 npm run food:sync')
