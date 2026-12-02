# V3_1_1 数据更新记录

- 更新时间：2026-12-02
- 数据来源：`Kengxxiao/ArknightsGameData` commit `9a71210`
  - Client `2.8.01`，Data `26-11-27-15-06-12-14016618`
  - `V3_1_1` 于 2026-12-02 07:00（北京时间）起，类型 `EXPAND`
- 更新前快照：`source/snapshots/2026-12-02_V3_1/`（含 `SNAPSHOT.md` 清单与 SHA-256）
- Git 标签：`data-2026-12-02-v3_1`

## 已更新

| 项目 | 变化 |
| --- | --- |
| `卫戍协议数据表.xlsx` 干员表 | 143 → 144；移除矩、乌有；新增诗怀雅、截云、镜匠；54 条干员记录按身份更新 |
| 盟约表 | 26 条不变；11 条成员名单更新；谢拉格/叙拉古/卡西米尔 6 人效果文本更新 |
| 策略表 / 指令阶段 | 4 条策略更新；出航时刻由 2 段合并为 1 段主动段（阶段 74 → 73） |
| 领袖血量 | `data/bosses.json` 10 名领袖按解包 `bossInfoDict` 的 16 个条目（含隐藏）替换 |
| 特殊敌人 | `卫戍协议-特殊敌人数据表.xlsx` 更新 6 条配置（权重/随从/上下半场） |
| 悬赏 | 重新生成 `data/bounties.json` / `web/data/bounties.js`，仍 114 条 / 109 名敌人 |
| 道具 | 70 件中「定期存折」效果由获得 0 资金改为获得 1 资金（解包 `skill_table`）；其余 69 件与旧版一致 |
| 地图 | 解包新增 `m07` / `m08` 关卡文件（各 3 场地），但 `stageDatasDict` 与 PRTS 战场图库仍未收录；地图页仍标 #07/#08 未开放 |
| 头像 | 新增镜匠、截云、诗怀雅；`data/avatars.json` 210 名 |
| 技能/模组 | 3 名新干员补齐（2 技能 / 1 模组）；技能图标 557/557 |
| 干员规则/范围/站位 | 移除矩、乌有；新增 3 名；镜匠/截云/诗怀雅的规则暂以 `special` 占位 |
| 构建脚本 | `V3_1` / `26-11-06` 硬编码改为 `V3_1_1` / `26-11-27`；行数断言 143→144、74→73 |
| 前端文案 | `web/js/ui.js` 两处赛季节文案改为 V3_1_1 |

详细逐行差异见 `build/v3_1_1_import_report.md`。

## 验证结果

- `python tools/build_web_data.py`：**0 错误 / 0 警告**（144 干员、70 道具、61 策略、26 盟约、73 阶段）
- `python tools/build_dist.py`：自检通过；首屏 gzip **151.3 / 152 KB**
- `node tools/test_calc.mjs`：29/29
- `node tools/test_code.mjs`：9/9
- `node tools/test_bounty.mjs`：7/7
- `node tools/test_operator_skills.mjs`：13/13
- `node tools/test_special.mjs`：10/10
- `node tools/test_sandbox.mjs`：75 项通过、9 项失败（见下方缺口）
- `node tools/audit_sandbox_rules.mjs`：0 个错误（2 个已知运行时修正、8 个仍为 special 的规则）

## 已知缺口（下一轮处理）

1. **沙盒规则未随 V3_1_1 重生成**：`web/data/operator_rules.js` 仍为 V3_1 口径；9 个失败项主要是旧 `GSPS1` 反馈码夹具（干员下标变化）和黑键/霍尔海雅的上限断言（8→14、12→8）。这是本次刻意留下的部分。
2. **3 条盟约数值公式**：谢拉格/叙拉古/卡西米尔在 V3_1_1 重做了 6 人效果，PRTS 盟约记录页尚未更新公式；`data/covenant_values.json` 暂用新主表的定性描述，不再显示旧公式。
3. **特殊敌人工作簿的统计页**：只更新了“特殊敌人配置”与“数据说明”，`类型统计` / `随从关联` 仍是旧数据；网页只读配置/档案/数值，不受影响。
4. **版本号/发布**：`VERSION` 已改为 1.2.0，`CHANGELOG.md` 已并入 1.2.0；未生成新 `release/`，也未提交/推送；`dist/` 已重建，可作为测试包。
5. **文档**：README / 开发说明只更新了关键计数与版本行，旧发布目录与部分历史描述未逐条改。

## 回滚

1. 用 `source/snapshots/2026-12-02_V3_1/` 覆盖根目录对应文件（或 `git checkout data-2026-12-02-v3_1 -- <file>`）；
2. 重跑 `python tools/build_web_data.py`、`build_dist.py`；
3. 若只回滚某类数据，优先覆盖 `卫戍协议数据表.xlsx` 与 `web/data/data.js`。
