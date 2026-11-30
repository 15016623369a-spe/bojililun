# 本地营养数据来源

- 台湾卫生福利部食品药物管理署《食品营养成分资料集》，[政府资料开放授权条款第 1 版](https://data.gov.tw/license)。[官方数据页](https://data.gov.tw/dataset/8543)
- 台湾食药署的下载主机在导入环境中无法解析。内置快照使用同一数据集的结构化镜像，固定版本 `da3bd63ee385638c7c490bc7999507ad70572b70`。[镜像与数据来源说明](https://github.com/liao961120/Taiwan-FDA-nutrition/tree/da3bd63ee385638c7c490bc7999507ad70572b70)
- USDA Agricultural Research Service, FoodData Central, SR Legacy, April 2018，CC0。内置含完整四项营养值的条目均保留 FDC ID，高频鸡肉部位另配中文别名。[官方数据下载](https://fdc.nal.usda.gov/download-datasets/)
- USDA Agricultural Research Service, FoodData Central, Survey (FNDDS) 2021-2023，2024-10-31 发布，CC0。只导入 `data/dish-families.json` 引用到的成品菜（键名 `fndds:<FDC ID>`），用 `npm run food:import-fndds <压缩包>` 重新导入。[官方数据下载](https://fdc.nal.usda.gov/download-datasets/)

运行 `python3 scripts/import-nutrition.py item.csv nutrition.csv USDA-SR-Legacy.zip` 重新生成数据。脚本使用 OpenCC `tw2s.json` 转换中文。卡片和导出的引用标明所用数据源。台湾数据里的废弃率来自对应样品，熟重沿用该比例时为近似值；无可用比例的带骨食材暂按 30% 估计，并在卡片标注。

常见菜品与主食（宫保鸡丁、饺子、包子、汉堡等）列在 `data/dish-families.json`：每个菜名指向上面数据源里的成品条目；数据源里没有完全同名的菜时用最接近的成品，卡片上写明「按…计」，营养按出处每 100 g 计算，只有默认份量是假设（卡片上可改克数）。增删菜品后运行 `npm run food:sync`；数据源里没有的菜不编数字，记成「热量待补」。
