# -*- coding: utf-8 -*-
"""
卫戍协议数据表.xlsx  ->  web/data/data.json + data.js + 校验/变更报告

用法：
    python tools/build_web_data.py

原则：
    1. 唯一可编辑源是「卫戍协议数据表.xlsx」，本脚本只读不写。
    2. 先校验，后导出；有 ERROR 时不产出数据文件（避免把坏数据发上线）。
    3. 所有规则性字段（盟约激活方式/阈值/强化条件）都写进 JSON，前端不写死。
"""
import sys, io, os, re, json, time, hashlib, collections
import urllib.parse
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')

try:
    from openpyxl import load_workbook
except ImportError:
    print("缺少 openpyxl。请先 pip install openpyxl，或用带该依赖的 Python 运行：")
    print("    python tools/build_web_data.py")
    sys.exit(1)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "卫戍协议数据表.xlsx")
OUT_DIR = os.path.join(ROOT, "web", "data")
BUILD_DIR = os.path.join(ROOT, "build")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(BUILD_DIR, exist_ok=True)

TIERS = ["I", "II", "III", "IV", "V", "VI"]
LAYER_CV = {"迅捷", "灵巧", "远见", "奇迹", "投资人", "突袭"}
SPECIAL_CV = {"调和", "独行", "协防干员"}
ELITE_CV = {"绝技"}

# 盟约分类是编辑口径，不写死在代码里：data/covenant_meta.json 维护
#   rank:    core（核心盟约/主） | additional（附加盟约/副）
#   family:  faction（阵营） | combat（战斗） | growth（成长） | special（特殊）
#   functions: output/survival/sustain/stack/economy/summon/rule
COV_RANK = {"core", "additional"}
COV_FAMILY = {"faction", "combat", "growth", "special"}
COV_FUNC = {"output", "survival", "sustain", "stack", "economy", "summon", "rule"}
COV_RANK_LABEL = {"core": "核心（主）", "additional": "附加（副）"}
COV_FAMILY_LABEL = {"faction": "阵营", "combat": "战斗", "growth": "成长", "special": "特殊"}
COV_FUNC_LABEL = {
    "output": "输出", "survival": "生存", "sustain": "续航", "stack": "叠层",
    "economy": "经济", "summon": "召唤", "rule": "规则",
}
COV_META_PATH = os.path.join(ROOT, "data", "covenant_meta.json")
SPECIAL_PATH = os.path.join(ROOT, "data", "special_operators.json")
# 卫戍协议干员技能：只保留初始 Rank 4 / 精锐 Rank 7 两档（由 fetch_operator_skills.py 生成）。
SKILL_PATH = os.path.join(ROOT, "data", "operator_skills.json")
SKILL_ICON_PATH = os.path.join(ROOT, "data", "skill_icons.json")
# 技能/模组明细单独成包：首屏不加载，打开干员详情时按需取。
KIT_JS_PATH = os.path.join(OUT_DIR, "operator_kit.js")
KIT_JSON_PATH = os.path.join(OUT_DIR, "operator_kit.json")
VERSION_PATH = os.path.join(ROOT, "VERSION")
# 解包阵营快照：自选干员的 mainPower / subPower（character_table）与 power 层级（handbook_team_table），
# 用于构建期复核「自选干员」的核心盟约；快照缺失时跳过（只告警）。
PICK_FACTIONS_PATH = os.path.join(ROOT, "source", "unpacked", "pick_factions.json")

errors, warnings = [], []


def err(msg):
    errors.append(msg)


def warn(msg):
    warnings.append(msg)


def txt(v):
    if v is None:
        return ""
    return str(v).strip()


def rows(ws):
    out = []
    for r in range(2, ws.max_row + 1):
        vals = [ws.cell(row=r, column=c).value for c in range(1, ws.max_column + 1)]
        if all(v in (None, "") for v in vals):
            continue
        out.append([txt(v) for v in vals])
    return out


def header(ws):
    return [txt(ws.cell(row=1, column=c).value) for c in range(1, ws.max_column + 1)]


def need_header(ws, expect):
    got = header(ws)
    if got[:len(expect)] != expect:
        err("表「%s」表头不符：期望 %s，实际 %s" % (ws.title, expect, got))
        return False
    return True


def int_or(v):
    try:
        return int(float(v))
    except Exception:
        return None


# 自选干员的核心盟约推导口径（2026-11-14 复核）：
#   mainPower 取最具体阵营（team > group > nation）+ 全部 subPower（隐藏阵营），
#   与核心盟约 powerIdList 求交，空 -> 协防干员。
# 数据来自 source/unpacked/pick_factions.json（解包 character_table / handbook_team_table / activity_table）。
PICK_CORE_ORDER = ["炎", "萨尔贡", "维多利亚", "谢拉格", "阿戈尔", "叙拉古", "卡西米尔", "乌萨斯", "伊比利亚", "莱塔尼亚"]


def derive_pick_tags(char_id, snap):
    rec = (snap.get("picks") or {}).get(char_id)
    if not rec:
        return None
    powers = snap.get("powers") or {}
    lv = lambda pid: (powers.get(pid) or {}).get("level", 0)  # noqa: E731
    main = list(rec.get("mainPower") or [])
    chosen = ([max(main, key=lv)] if main else [])
    for pid in rec.get("subPower") or []:
        if pid not in chosen:
            chosen.append(pid)
    cores = snap.get("cores") or {}
    hit = [c for c in PICK_CORE_ORDER if set(cores.get(c, [])) & set(chosen)]
    return hit if hit else ["协防干员"]


# ---------------------------------------------------------------- 读表
wb = load_workbook(SRC, data_only=True)

need_header(wb["干员表"], ["干员名称", "阶数", "特性", "特殊说明（普通）", "特殊说明（精锐）",
                          "售价", "盟约一", "盟约二", "盟约三", "条目类型", "隐藏",
                          "触发时机（普通）", "触发时机（精锐）"])
need_header(wb["道具表"], ["道具名称", "普通效果", "精锐效果", "普通售价", "精锐售价",
                          "阶数", "类型", "合成进阶所需件数"])
need_header(wb["策略表"], ["角色", "策略", "类别", "策略描述", "生命值", "解锁条件", "禁用模式", "策略ID"])
need_header(wb["盟约表"], ["盟约名称", "盟约描述", "激活计数", "条件原值", "成员名单", "成员数", "盟约ID"])
need_header(wb["合成配方"], ["材料一", "材料一阶数", "材料二", "材料二阶数", "合成成品", "成品效果"])
need_header(wb["指令阶段"], ["角色", "策略", "阶段序号", "状态", "配置费用", "使用次数规则",
                          "阶段效果", "升级条件类型", "条件参数", "下一阶段ID", "当前阶段ID"])
need_header(wb["补给增益"], ["名称", "效果", "效果ID"])

# 自选干员（可选）：6★ 甄选池，单独一张表；不并入 144 条干员表，
# 也不写入盟约的固定成员 members（盟约仍保持 10 人）。
PICK_SHEET = "自选干员"
PICK_HEADERS = ["干员名称", "稀有度", "职业", "分支", "所属国家", "游戏阵营",
                "隐藏阵营", "核心盟约", "盟约来源", "PRTS ID", "备注"]
if PICK_SHEET in wb.sheetnames:
    need_header(wb[PICK_SHEET], PICK_HEADERS)
else:
    warn("缺少「%s」工作表：自选干员功能将关闭" % PICK_SHEET)

if errors:
    print("\n".join(errors))
    sys.exit(1)

OP = rows(wb["干员表"])
ITEM = rows(wb["道具表"])
STRAT = rows(wb["策略表"])
COV = rows(wb["盟约表"])
FUSE = rows(wb["合成配方"])
STAGE = rows(wb["指令阶段"])
BUFF = rows(wb["补给增益"])
PICK_ROWS = rows(wb[PICK_SHEET]) if PICK_SHEET in wb.sheetnames else []

expect = {"干员表": (OP, 144), "道具表": (ITEM, 70), "策略表": (STRAT, 61), "盟约表": (COV, 26),
          "合成配方": (FUSE, 5), "指令阶段": (STAGE, 73), "补给增益": (BUFF, 31)}
for name, (data, n) in expect.items():
    if len(data) != n:
        err("%s 行数为 %d，期望 %d（表结构可能变了）" % (name, len(data), n))

COV_NAMES = {r[0] for r in COV}
OP_NAMES = {r[0] for r in OP}
ITEM_NAMES = {r[0] for r in ITEM}

# 盟约分类元数据：缺文件/缺条目直接报错，避免前端拿到半套分类。
COV_META = {}
if not os.path.exists(COV_META_PATH):
    err("缺少盟约分类文件 data/covenant_meta.json")
else:
    try:
        with open(COV_META_PATH, encoding="utf-8") as f:
            _meta = json.load(f)
        if not isinstance(_meta, dict):
            err("data/covenant_meta.json 顶层必须是对象")
        else:
            COV_META = _meta
    except Exception as e:
        err("data/covenant_meta.json 读取失败：%s" % e)

for _name in sorted(set(COV_META) - COV_NAMES):
    warn("盟约分类文件里的「%s」不在盟约表（跨期残留？）" % _name)
for _name in sorted(COV_NAMES - set(COV_META)):
    err("盟约「%s」缺少分类（data/covenant_meta.json）" % _name)

# 头像清单（可选）：data/avatars.json = {"幽灵鲨": {"list": "assets/avatars/youlingxia-96.webp",
#                                                   "full": "assets/avatars/youlingxia-256.webp",
#                                                   "source": "prts", "license": "official-art"}}
# 没有清单时 avatar 为 null，前端自动回退到「色块 + 首字」。
AVATAR_MANIFEST = os.path.join(ROOT, "data", "avatars.json")
AVATARS = {}
if os.path.exists(AVATAR_MANIFEST):
    try:
        with open(AVATAR_MANIFEST, encoding="utf-8") as f:
            AVATARS = json.load(f)
    except Exception as e:
        warn("头像清单读取失败：%s" % e)
    for name, meta in AVATARS.items():
        if name not in OP_NAMES and name not in {r[0] for r in PICK_ROWS if r}:
            warn("头像清单中的「%s」不在干员表 / 自选干员表" % name)
            continue
        for k in ("list", "full"):
            p = meta.get(k)
            if p and not os.path.exists(os.path.join(ROOT, "web", p)):
                warn("头像文件缺失：%s -> %s" % (name, p))

# 图标清单（可选）：data/icons.json = {"season": "卫戍协议·规程",
#     "items": {"维式重锤": {"list": "assets/icons/it-xxx-64.webp", ...}}, ...}
# 只给「本期·规程」的道具 / 策略发起人 / 盟约图标；缺图时 icon 为 null，前端回退色块首字。
ICON_MANIFEST = os.path.join(ROOT, "data", "icons.json")
ICONS = {"items": {}, "strategies": {}, "covenants": {}}
if os.path.exists(ICON_MANIFEST):
    try:
        with open(ICON_MANIFEST, encoding="utf-8") as f:
            _icons = json.load(f)
        for cat in ICONS:
            if isinstance(_icons.get(cat), dict):
                ICONS[cat] = _icons[cat]
        if _icons.get("season") and _icons.get("season") != "卫戍协议·规程":
            warn("图标清单的赛季是「%s」，与本项目「卫戍协议·规程」不一致" % _icons.get("season"))
    except Exception as e:
        warn("图标清单读取失败：%s" % e)
    for cat in ICONS:
        for key, meta in ICONS[cat].items():
            for k in ("list", "full"):
                p = meta.get(k)
                if p and not os.path.exists(os.path.join(ROOT, "web", p)):
                    warn("图标文件缺失：%s/%s -> %s" % (cat, key, p))


def icon_meta(cat, key):
    return ICONS.get(cat, {}).get(key) or {}


# 盟约数值文本（可选）：data/covenant_values.json
# 来自 PRTS「卫戍协议·规程」本期盟约页，含 (23+0.9×层数) 这类公式，供配队按层数换算。
# 抓取脚本会先对账赛季与人数，这边再做一次名字/赛季校验，防止别期数据混进来。
COV_VALUES_PATH = os.path.join(ROOT, "data", "covenant_values.json")
COV_VALUES = {}
if os.path.exists(COV_VALUES_PATH):
    try:
        with open(COV_VALUES_PATH, encoding="utf-8") as f:
            _cv = json.load(f)
        _meta = _cv.get("meta") or {}
        if _meta.get("season") and _meta.get("season") != "卫戍协议·规程":
            warn("盟约数值的赛季是「%s」，与本项目「卫戍协议·规程」不一致" % _meta.get("season"))
        COV_VALUES = _cv.get("texts") or {}
        if _meta.get("gameDataVersion"):
            print("盟约数值：%s（页面修订 %s，游戏数据 %s）" % (
                _meta.get("season", "?"), _meta.get("revisionAt", "?"), _meta.get("gameDataVersion")))
    except Exception as e:
        warn("盟约数值读取失败：%s" % e)

for _name in sorted(set(COV_VALUES) - COV_NAMES):
    warn("盟约数值里的「%s」不在盟约表（跨期残留？）" % _name)
for _name in sorted(COV_NAMES - set(COV_VALUES)):
    warn("盟约「%s」缺少数值文本（配队里只会显示主表描述）" % _name)

# 装备 → 所属盟约（可选）：data/equipment_meta.json
# 只用于「变形同构体」（携带者获得另一件装备所属的盟约）；null = 未收录。
EQUIP_META_PATH = os.path.join(ROOT, "data", "equipment_meta.json")
EQUIP_META = {}
if os.path.exists(EQUIP_META_PATH):
    try:
        with open(EQUIP_META_PATH, encoding="utf-8") as f:
            EQUIP_META = (json.load(f).get("items") or {})
    except Exception as e:
        warn("装备盟约表读取失败：%s" % e)

for _name, _cov in sorted(EQUIP_META.items()):
    if _name not in ITEM_NAMES:
        warn("装备盟约表里的「%s」不在道具表（跨期残留？）" % _name)
    if _cov is not None and _cov not in COV_NAMES:
        err("装备盟约表里的「%s」写了未知盟约「%s」" % (_name, _cov))


def split_tags(*vals):
    out = []
    for v in vals:
        v = txt(v)
        if v and v not in out:
            out.append(v)
    return out


def split_triggers(v):
    v = txt(v)
    if not v or v in ("—", "无"):
        return []
    return [x.strip() for x in re.split(r"[+＋]", v) if x.strip() and x.strip() not in ("—", "无")]


# ---------------------------------------------------------------- 干员
operators = []
for i, r in enumerate(OP):
    name, tier, feat, normal, elite, price, t1, t2, t3, typ, hidden, trg_n, trg_e = r[:13]
    price = int_or(price)
    if tier not in TIERS:
        err("干员「%s」阶数非法：%r" % (name, tier))
    if price is None or not (1 <= price <= 4):
        err("干员「%s」售价非法：%r" % (name, price))
    tags = split_tags(t1, t2, t3)
    for t in tags:
        if t not in COV_NAMES:
            err("干员「%s」的盟约「%s」不在盟约表" % (name, t))
    if feat and "/".join(tags) != feat:
        warn("干员「%s」特性列与盟约列不一致：%s vs %s" % (name, feat, "/".join(tags)))
    if not normal or not elite:
        err("干员「%s」普通/精锐效果为空" % name)
    operators.append({
        "key": name, "name": name,
        "tier": TIERS.index(tier) + 1, "tierLabel": tier,
        "tags": tags, "type": typ,
        "hidden": hidden == "是",
        "price": price,
        "normalText": normal, "eliteText": elite,
        "normalTrigger": trg_n or "—", "eliteTrigger": trg_e or "—",
        "normalTriggers": split_triggers(trg_n), "eliteTriggers": split_triggers(trg_e),
        "avatar": (AVATARS.get(name) or {}).get("list"),
        "avatarFull": (AVATARS.get(name) or {}).get("full"),
    })

names = [o["name"] for o in operators]
if len(set(names)) != len(names):
    err("干员存在重名：%s" % [n for n in set(names) if names.count(n) > 1])

# ---------------------------------------------------------------- 道具
items = []
for r in ITEM:
    name, normal, elite, p1, p2, tier, typ, fuse = r[:8]
    p1 = int_or(p1)
    tier = int_or(tier)
    elite_price = None if p2 in ("", "—") else int_or(p2)
    if tier is None or not (1 <= tier <= 6):
        err("道具「%s」阶数非法：%r" % (name, tier))
    if p1 is None:
        err("道具「%s」普通售价非法" % name)
    if p2 not in ("", "—") and elite_price is None:
        err("道具「%s」精锐售价非法：%r" % (name, p2))
    if typ not in ("装备", "消耗道具", "合成成品"):
        err("道具「%s」类型非法：%r" % (name, typ))
    if not normal:
        err("道具「%s」普通效果为空" % name)
    items.append({
        "key": name, "name": name, "type": typ, "tier": tier,
        "price": p1, "elitePrice": elite_price,
        "normalText": normal, "eliteText": elite or "未配置独立进阶形态",
        "hasElite": p2 not in ("", "—"),
        "fuseCount": int_or(fuse),
        # 所属盟约：只有部分装备能从 PRTS 描述确定，其余为 None（配队里手动指定）
        "covenant": EQUIP_META.get(name),
        "icon": icon_meta("items", name).get("list"),
        "iconFull": icon_meta("items", name).get("full"),
    })

names = [x["name"] for x in items]
if len(set(names)) != len(names):
    err("道具存在重名：%s" % [n for n in set(names) if names.count(n) > 1])

# ---------------------------------------------------------------- 策略 + 阶段
stages_by = {}
for r in STAGE:
    role, sname, seq, state, cost, rule, eff, uptype, param, nxt, cur = r[:11]
    stages_by.setdefault(role + "/" + sname, []).append({
        "seq": int_or(seq) or 0, "state": state, "cost": cost,
        "rule": rule, "effect": eff,
        "upgradeType": uptype, "param": param, "nextId": nxt, "id": cur,
    })

strategies = []
for r in STRAT:
    role, name, cat, desc, hp, unlock, banned, sid = r[:8]
    key = role + "/" + name
    hp = int_or(hp)
    if hp is None or not (1 <= hp <= 100):
        err("策略「%s」生命值非法：%r" % (key, hp))
    if cat not in ("通用策略", "盟约策略"):
        err("策略「%s」类别非法：%r" % (key, cat))
    st = sorted(stages_by.get(key, []), key=lambda x: x["seq"])
    if not st:
        warn("策略「%s」没有指令阶段记录" % key)
    strategies.append({
        "key": key, "role": role, "name": name, "category": cat,
        "hp": hp, "text": desc, "unlock": unlock, "banned": banned,
        "stages": st,
        "icon": icon_meta("strategies", role).get("list"),
        "iconFull": icon_meta("strategies", role).get("full"),
    })

roles = [s["role"] for s in strategies]
if len(set(roles)) != len(roles):
    err("策略角色存在重复：%s" % [n for n in set(roles) if roles.count(n) > 1])

# ---------------------------------------------------------------- 特殊干员
# 来源：data/special_operators.json（由 tools/fetch_special_operators.py 从 PRTS 抓取/解析）。
# 只做「补充档案」：不改动主表的阶数/盟约/售价/效果，只在干员上挂 special 字段，
# 并在召唤它的策略上挂 specialOperator，供前端做双向跳转与版本说明。
SPECIAL_META = {}
SPECIAL_OPS = {}
SPECIAL_STRATEGY_UNITS = []
if not os.path.exists(SPECIAL_PATH):
    warn("缺少特殊干员档案 data/special_operators.json（特殊干员将没有 PRTS 详情与跳转）")
else:
    try:
        with open(SPECIAL_PATH, encoding="utf-8") as f:
            _sp_doc = json.load(f)
        SPECIAL_META = _sp_doc.get("meta") or {}
        SPECIAL_OPS = _sp_doc.get("operators") or {}
        SPECIAL_STRATEGY_UNITS = _sp_doc.get("strategyUnits") or []
        if not isinstance(SPECIAL_OPS, dict):
            err("data/special_operators.json 的 operators 必须是对象")
            SPECIAL_OPS = {}
        if not isinstance(SPECIAL_STRATEGY_UNITS, list):
            err("data/special_operators.json 的 strategyUnits 必须是数组")
            SPECIAL_STRATEGY_UNITS = []
        if SPECIAL_META.get("season") and SPECIAL_META.get("season") != "卫戍协议·规程":
            warn("特殊干员档案的赛季是「%s」，与本项目「卫戍协议·规程」不一致" % SPECIAL_META.get("season"))
    except Exception as e:
        err("data/special_operators.json 读取失败：%s" % e)

_OP_BY_NAME = {o["name"]: o for o in operators}
_STRAT_BY_KEY = {s["key"]: s for s in strategies}

# 技能图标清单（data/skill_icons.json，由 tools/prepare_skill_icons.py 生成）。
# 特殊干员的技能仍按 PRTS 档案平铺，但同样挂图标，所以先于特殊干员区块加载。
SKILL_ICONS = {}
if os.path.exists(SKILL_ICON_PATH):
    try:
        with open(SKILL_ICON_PATH, encoding="utf-8") as f:
            _si_doc = json.load(f)
        SKILL_ICONS = _si_doc.get("skills") or {}
        if not isinstance(SKILL_ICONS, dict):
            err("data/skill_icons.json 的 skills 必须是对象")
            SKILL_ICONS = {}
    except Exception as e:
        err("data/skill_icons.json 读取失败：%s" % e)
else:
    warn("缺少技能图标 data/skill_icons.json（技能条将回退色块首字）")

special_names = []
for _name in sorted(SPECIAL_OPS):
    _sp = SPECIAL_OPS[_name] or {}
    _op = _OP_BY_NAME.get(_name)
    if not _op:
        err("特殊干员档案里的「%s」不在干员表" % _name)
        continue
    _skey = txt(_sp.get("strategy"))
    _st = _STRAT_BY_KEY.get(_skey)
    if not _st:
        err("特殊干员「%s」引用了不存在的策略「%s」" % (_name, _skey))
        continue
    _prts = _sp.get("prts") or {}
    if not _prts.get("class") or not _prts.get("skills"):
        err("特殊干员「%s」的 PRTS 档案缺少职业或技能" % _name)
    for _sk in (_prts.get("skills") or []):
        _ic = SKILL_ICONS.get(txt(_sk.get("name"))) or {}
        if _ic.get("list"):
            _sk["icon"] = _ic["list"]
            _sk["iconFull"] = _ic.get("full") or _ic["list"]
    if _name not in _st.get("text", "") and "特殊干员" not in _st.get("text", ""):
        warn("策略「%s」的描述里没有出现特殊干员「%s」" % (_skey, _name))
    if not _op.get("hidden"):
        warn("特殊干员「%s」在主表里不是隐藏条目，请确认展示口径" % _name)

    _aliases = []
    for _a in (_sp.get("aliases") or []):
        _a = txt(_a)
        if _a and _a not in _aliases:
            _aliases.append(_a)

    _op["special"] = {
        "kind": "strategy",
        "strategyKey": _skey,
        "strategyRole": _st["role"],
        "strategyName": _st["name"],
        "aliases": _aliases,
        # 解包原始参数里的召唤 ID（source/卫戍协议_完整数据表.xlsx → 原始参数）
        "chessId": txt(_sp.get("chessId")),
        "unpackNote": txt(_sp.get("unpackNote")),
        "debut": txt(_sp.get("debut")) or txt(_prts.get("onlineAt")),
        "debutSeason": txt(_sp.get("debutSeason")),
        "versionNote": txt(_sp.get("versionNote")),
        "prts": _prts,
    }
    _st["specialOperator"] = _name
    special_names.append(_name)

if SPECIAL_OPS:
    _missing = [n for n in SPECIAL_OPS if n not in special_names]
    if _missing:
        err("以下特殊干员没有成功挂接：%s" % "、".join(_missing))
    _linked = [s["key"] for s in strategies if s.get("specialOperator")]
    print("特殊干员：%d 名（%s）；召唤策略：%s" % (
        len(special_names), "、".join(special_names) or "—", "、".join(_linked) or "—"))

# 策略固定添加、但不属于本期「特殊干员」档案的单位（如 Touch/外勤医疗）。
# 只做来源说明与 PRTS 外链，不伪造阶数/售价/盟约，也不塞进 144 条干员表。
for _su in SPECIAL_STRATEGY_UNITS:
    if not isinstance(_su, dict):
        err("strategyUnits 的条目必须是对象")
        continue
    _skey = txt(_su.get("strategy"))
    _st = _STRAT_BY_KEY.get(_skey)
    if not _st:
        err("策略固定单位引用了不存在的策略「%s」" % _skey)
        continue
    _units = []
    for _u in (_su.get("units") or []):
        if not isinstance(_u, dict):
            continue
        _uname = txt(_u.get("name"))
        _utitle = txt(_u.get("prtsTitle"))
        if not _uname or not _utitle:
            warn("策略「%s」的固定单位缺少 name / prtsTitle" % _skey)
            continue
        _units.append({
            "name": _uname,
            "star": int_or(_u.get("star")),
            "class": txt(_u.get("class")),
            "note": txt(_u.get("note")),
            "prtsUrl": "https://prts.wiki/w/" + urllib.parse.quote(_utitle.replace(" ", "_")),
        })
    if _units:
        _st["fixedUnits"] = {
            "label": txt(_su.get("label")) or "固定添加的单位",
            "note": txt(_su.get("note")),
            "units": _units,
        }

# ---------------------------------------------------------------- 干员技能
# 来源：data/operator_skills.json（由 tools/fetch_operator_skills.py 从 PRTS 抓取）。
# 卫戍协议里干员是固定养成：初始 Rank 4 / 精锐 Rank 7；只把这两档挂到干员上，
# 前端按「普通 / 精锐」切换，不逐级平铺 1~7 与专精。
OPERATOR_SKILL_META = {}
SKILL_OPS = {}
SKILL_LEVELS = {}
if not os.path.exists(SKILL_PATH):
    warn("缺少干员技能 data/operator_skills.json（干员详情将不显示技能）")
else:
    try:
        with open(SKILL_PATH, encoding="utf-8") as f:
            _sk_doc = json.load(f)
        OPERATOR_SKILL_META = _sk_doc.get("meta") or {}
        SKILL_OPS = _sk_doc.get("operators") or {}
        SKILL_LEVELS = OPERATOR_SKILL_META.get("levels") or {}
        if not isinstance(SKILL_OPS, dict):
            err("data/operator_skills.json 的 operators 必须是对象")
            SKILL_OPS = {}
        if OPERATOR_SKILL_META.get("season") and OPERATOR_SKILL_META.get("season") != "卫戍协议·规程":
            warn("干员技能的赛季是「%s」，与本项目「卫戍协议·规程」不一致" % OPERATOR_SKILL_META.get("season"))
        for _k in ("1", "2", "3", "4", "5", "6"):
            _lv = SKILL_LEVELS.get(_k)
            if not isinstance(_lv, dict) or not _lv.get("normal") or not _lv.get("elite"):
                err("干员技能养成表缺少阶数 %s 的初始/精锐数据" % _k)
                continue
            for _st_name in ("normal", "elite"):
                _s = _lv.get(_st_name) or {}
                if _s.get("rank") not in (4, 7) or _s.get("phase") not in (1, 2):
                    err("干员技能养成表 %s/%s 的 rank/phase 非法" % (_k, _st_name))
    except Exception as e:
        err("data/operator_skills.json 读取失败：%s" % e)

skill_names = []
skill_icon_hits = 0
module_operators = 0
module_count = 0
# 技能 / 模组与图鉴主数据分开：141 名干员的完整技能文本体积较大，
# 放进 data.js 会顶爆首屏；单独写 web/data/operator_kit.js，干员详情打开时再加载。
OPERATOR_KIT = {}

for _name in sorted(SKILL_OPS):
    _rec = SKILL_OPS[_name] or {}
    # 这里也可能出现「自选干员」（不在 operators 主表）；先收进 kit，
    # picks 解析完后再统一校验名称，避免为了顺序把整块拆开。
    _skills = _rec.get("skills") or []
    if not _skills:
        err("干员技能「%s」没有技能数据" % _name)
        continue
    _bad = False
    for _sk in _skills:
        _rows = _sk.get("rows") or {}
        if not txt(_sk.get("name")) or "4" not in _rows or "7" not in _rows:
            err("干员技能「%s」的技能格式不完整（需要 name + rows.4 + rows.7）" % _name)
            _bad = True
            continue
        _icon = SKILL_ICONS.get(txt(_sk.get("name"))) or {}
        if _icon.get("list"):
            _sk["icon"] = _icon["list"]
            _sk["iconFull"] = _icon.get("full") or _icon["list"]
            skill_icon_hits += 1
    if _bad:
        continue

    _modules = _rec.get("modules") or []
    for _md in _modules:
        _mrows = _md.get("rows") or {}
        if not txt(_md.get("name")) or "1" not in _mrows or "3" not in _mrows:
            err("干员模组「%s」的格式不完整（需要 name + rows.1 + rows.3）" % _name)
            _bad = True
    if _bad:
        continue

    _prts = _rec.get("prts") or {}
    OPERATOR_KIT[_name] = {
        "skills": _skills,
        "modules": _modules,
        "prts": _prts,
    }
    if _modules:
        module_operators += 1
        module_count += len(_modules)
    skill_names.append(_name)

if SKILL_OPS and skill_names:
    print("干员技能：%d 名（固定 + 自选；%d 技能 / %d 模组 / %d 图标）" % (
        len(skill_names),
        sum(len((SKILL_OPS.get(n) or {}).get("skills") or []) for n in skill_names),
        module_count, skill_icon_hits))

# ---------------------------------------------------------------- 技能/模组明细包
KIT_PAYLOAD = {
    "meta": {
        "season": OPERATOR_SKILL_META.get("season"),
        "source": OPERATOR_SKILL_META.get("source") or "PRTS wiki",
        "license": OPERATOR_SKILL_META.get("license") or "CC BY-NC-SA",
        "fetchedAt": OPERATOR_SKILL_META.get("fetchedAt"),
        "rule": OPERATOR_SKILL_META.get("rule"),
        "moduleRule": OPERATOR_SKILL_META.get("moduleRule"),
        "levels": OPERATOR_SKILL_META.get("levels") or {},
    },
    "operators": OPERATOR_KIT,
}
with open(KIT_JSON_PATH, "w", encoding="utf-8", newline="\n") as f:
    json.dump(KIT_PAYLOAD, f, ensure_ascii=False, indent=1)
    f.write("\n")
with open(KIT_JS_PATH, "w", encoding="utf-8", newline="\n") as f:
    f.write("window.GSPA_OPERATOR_KIT = ")
    f.write(json.dumps(KIT_PAYLOAD, ensure_ascii=False, separators=(",", ":")))
    f.write(";\n")

# ---------------------------------------------------------------- 自选干员
# 来源：主表「自选干员」工作表。它们是 6★ 甄选池，不是固定干员：
# · 不并入 operators（图鉴仍 144 条，不动分享码的干员下标）；
# · 不写入 covenants[].members（盟约固定成员仍是 10 人）；
# · 只在 covenants[].pickMembers 里单列，配队时按 tags 正常计盟约。
picks = []
PICK_NAMES = set()
if PICK_ROWS:
    if len(PICK_ROWS) < 50:
        err("自选干员仅 %d 行，少于 50，疑似抓取/整理失败" % len(PICK_ROWS))
    if len(PICK_ROWS) != 66:
        warn("自选干员行数为 %d，期望 66（本期 6★ 142 − 固定 76）" % len(PICK_ROWS))

    def split_pick_list(v):
        return [x.strip() for x in re.split(r"[、,，;；/]", v or "") if x.strip()]

    missing_avatar = 0
    for r in PICK_ROWS:
        name, rarity, cls, branch, nation, ingame, hidden, tags_raw, tag_source, char_id, note = (r + [""] * 11)[:11]
        if not name:
            err("自选干员存在空名称行")
            continue
        if name in OP_NAMES:
            err("自选干员「%s」与固定干员重名（不能既固定又甄选）" % name)
            continue
        if name in PICK_NAMES:
            err("自选干员重名：「%s」" % name)
            continue
        PICK_NAMES.add(name)
        if rarity not in ("6★", "6", "★★★★★★"):
            err("自选干员「%s」稀有度应为 6★，实际 %r" % (name, rarity))
        tags = split_pick_list(tags_raw)
        if not tags:
            err("自选干员「%s」没有核心盟约标签" % name)
        for t in tags:
            if t not in COV_NAMES:
                err("自选干员「%s」的盟约「%s」不在盟约表" % (name, t))
        if not char_id:
            warn("自选干员「%s」缺少 PRTS ID（charId）" % name)
        factions = [x.strip() for x in re.split(r"[、,，]", ingame or "") if x.strip()]
        hidden_factions = [x.strip() for x in re.split(r"[、,，;；]", hidden or "") if x.strip()]
        avatar = (AVATARS.get(name) or {})
        if not avatar.get("list"):
            missing_avatar += 1
        picks.append({
            "key": name, "name": name, "type": "自选干员",
            "rarity": 6, "star": "6★",
            "class": cls, "branch": branch, "nation": nation,
            "factions": factions, "hiddenFactions": hidden_factions,
            "tags": tags,
            "tagsSource": tag_source or ("无核心→协防" if tags == ["协防干员"] else "阵营并集"),
            "charId": char_id,
            "prts": {"page": name, "url": "https://prts.wiki/w/" + urllib.parse.quote(name)},
            "avatar": avatar.get("list"), "avatarFull": avatar.get("full"),
            "note": note,
        })
    if missing_avatar:
        warn("自选干员有 %d/%d 名缺少头像（先跑 prepare_avatars.py）" % (missing_avatar, len(PICK_ROWS)))

    # 构建期复核：主表「核心盟约」必须与解包 character_table 推导一致（口径见 derive_pick_tags）。
    if os.path.exists(PICK_FACTIONS_PATH):
        try:
            _snap = json.load(open(PICK_FACTIONS_PATH, encoding="utf-8"))
        except Exception as exc:
            warn("解包阵营快照读取失败：%s（跳过自选干员阵营复核）" % exc)
        else:
            _checked = 0
            _bad = 0
            for _p in picks:
                _exp = derive_pick_tags(_p["charId"], _snap)
                if _exp is None:
                    warn("自选干员「%s」不在解包阵营快照中（%s）" % (_p["name"], _p["charId"]))
                    continue
                _checked += 1
                if sorted(_exp) != sorted(_p["tags"]):
                    _bad += 1
                    err("自选干员「%s」核心盟约 %s 与解包推导 %s 不一致（改主表或更新 source/unpacked/pick_factions.json）"
                        % (_p["name"], "/".join(_p["tags"]), "/".join(_exp)))
            if _checked:
                print("自选干员阵营复核：%d 名，%s" % (_checked, "全部一致" if not _bad else "%d 名不一致" % _bad))
    else:
        warn("缺少 %s：跳过自选干员阵营复核（可用 tools/check_pick_factions.py 生成/检查）"
             % os.path.relpath(PICK_FACTIONS_PATH, ROOT))

# 技能/模组包现在同时包含固定干员与自选干员；名称必须能在两张表里找到。
_PICK_NAMES = {p["name"] for p in picks}
_KIT_UNKNOWN = [n for n in OPERATOR_KIT if n not in _OP_BY_NAME and n not in _PICK_NAMES]
if _KIT_UNKNOWN:
    err("干员技能里存在既不在干员表也不在自选干员表的名称：%s" % "、".join(sorted(_KIT_UNKNOWN)))
skill_picks = [n for n in skill_names if n not in _OP_BY_NAME]
if skill_picks:
    print("自选干员技能：%d 名（%d 技能 / %d 模组）" % (
        len(skill_picks),
        sum(len((SKILL_OPS.get(n) or {}).get("skills") or []) for n in skill_picks),
        sum(len((SKILL_OPS.get(n) or {}).get("modules") or []) for n in skill_picks)))

# ---------------------------------------------------------------- 盟约
NUM_RE = re.compile(r"(\d+)")


def parse_members(s):
    out = []
    for part in re.split(r"[、,，]", s):
        part = part.strip()
        if not part:
            continue
        part = re.sub(r"[（(]\s*\d+\s*阶\s*[）)]\s*$", "", part).strip()
        out.append(part)
    return out


covenants = []
for r in COV:
    name, desc, count, cond, members_raw, mcount, cid = r[:7]
    count = int_or(count)
    mcount = int_or(mcount)
    tags = [x.strip() for x in re.findall(r"<([^<>]+)>", desc)]
    nums = []
    for t in tags:
        for n in NUM_RE.findall(t):
            n = int(n)
            if n not in nums:
                nums.append(n)
    nums.sort()

    if name in ELITE_CV:
        kind = "elite"
    elif name in LAYER_CV:
        # 这 6 个盟约仍然是「按人数激活」，层数只决定强化档位
        kind = "count_layer"
    elif name in SPECIAL_CV:
        kind = "special"
    else:
        kind = "count"

    members = parse_members(members_raw)
    for m in members:
        if m not in OP_NAMES:
            warn("盟约「%s」成员「%s」不在干员表" % (name, m))
    if mcount is not None and len(members) != mcount:
        warn("盟约「%s」成员数标注 %s，实际解析 %d" % (name, mcount, len(members)))
    if count is None:
        err("盟约「%s」激活计数非法" % name)

    nodes = []
    if kind == "count_layer":
        nodes = nums
    elif kind == "elite":
        nodes = nums or [2, 5]

    # 官方口径：核心盟约=阵营，附加盟约=能力。
    meta = COV_META.get(name) or {}
    rank = meta.get("rank")
    family = meta.get("family")
    functions = meta.get("functions")
    if rank not in COV_RANK:
        err("盟约「%s」层级非法：%r" % (name, rank))
        rank = "additional"
    if family not in COV_FAMILY:
        err("盟约「%s」子类非法：%r" % (name, family))
        family = "special"
    if not isinstance(functions, list) or not functions:
        err("盟约「%s」功能标签为空或非法：%r" % (name, functions))
        functions = []
    else:
        for fn in functions:
            if fn not in COV_FUNC:
                err("盟约「%s」功能标签「%s」非法" % (name, fn))

    # 强化人数从描述里的「在场N名…」取；特殊盟约（调和/协防/独行）没有统一人数强化。
    emp_nums = []
    if kind != "special":
        for t in tags:
            for n in re.findall(r"在场(\d+)名", t):
                emp_nums.append(int(n))
    empower_threshold = max(emp_nums) if emp_nums else None

    covenants.append({
        "key": cid or name, "id": cid, "name": name, "desc": desc,
        "rank": rank, "family": family, "functions": functions,
        "activation": {
            "kind": kind, "threshold": count, "nodes": nodes,
            "empower": tags, "empowerThreshold": empower_threshold,
        },
        "cond": cond, "members": members, "memberCount": len(members),
        # 只有 BOARD_AND_DECK 才把整备区计入激活；卡西米尔是 BOARD，
        # 它的「整备区」只出现在 6 人强化的召唤效果里。
        "garrison": cond == "BOARD_AND_DECK",
        # 来自 PRTS 本期盟约页的数值文本（含层数公式），配队 tooltip 用
        "valueText": COV_VALUES.get(name),
        "icon": icon_meta("covenants", cid or name).get("list"),
        "iconFull": icon_meta("covenants", cid or name).get("full"),
    })

if len(covenants) != 26:
    err("盟约数为 %d" % len(covenants))

rank_counts = collections.Counter(c["rank"] for c in covenants)
family_counts = collections.Counter(c["family"] for c in covenants)
if rank_counts.get("core") != 10 or rank_counts.get("additional") != 16:
    err("盟约层级数量不符：核心 %d / 附加 %d（期望 10 / 16）" %
        (rank_counts.get("core", 0), rank_counts.get("additional", 0)))
if family_counts.get("faction") != 10 or family_counts.get("combat") != 6 \
        or family_counts.get("growth") != 6 or family_counts.get("special") != 4:
    err("盟约子类数量不符：阵营 %d / 战斗 %d / 成长 %d / 特殊 %d（期望 10 / 6 / 6 / 4）" %
        (family_counts.get("faction", 0), family_counts.get("combat", 0),
         family_counts.get("growth", 0), family_counts.get("special", 0)))
for c in covenants:
    if c["rank"] == "core" and c["family"] != "faction":
        err("核心盟约「%s」的子类必须是 faction，实际 %s" % (c["name"], c["family"]))
    if c["rank"] == "additional" and c["family"] == "faction":
        err("附加盟约「%s」不应使用 faction 子类" % c["name"])

# 自选干员单列：只写 pickMembers，绝不改 members / memberCount。
# 核心盟约的固定成员必须仍是 10 人——这是「自选不占 10 人名额」的硬校验。
for c in covenants:
    c["pickMembers"] = [p["name"] for p in picks if c["name"] in p["tags"]]
    c["pickCount"] = len(c["pickMembers"])
    if c["rank"] == "core" and len(c["members"]) != 10:
        err("核心盟约「%s」固定成员应为 10 人，实际 %d（自选干员不得混入 members）" %
            (c["name"], len(c["members"])))

# 图标清单的键必须能在本期数据里找到；多出来的多半是跨期残留
for k in sorted(set(ICONS["items"]) - ITEM_NAMES):
    warn("图标清单里的道具「%s」不在道具表（跨期残留？）" % k)
for k in sorted(set(ICONS["strategies"]) - {s["role"] for s in strategies}):
    warn("图标清单里的策略角色「%s」不在策略表（跨期残留？）" % k)
for k in sorted(set(ICONS["covenants"]) - {(c["id"] or c["name"]) for c in covenants}):
    warn("图标清单里的盟约「%s」不在盟约表（跨期残留？）" % k)

# ---------------------------------------------------------------- 配方 / 增益
fusions = []
for r in FUSE:
    m1, r1, m2, r2, res, eff = r[:6]
    for n in (m1, m2, res):
        if n not in ITEM_NAMES:
            err("配方引用了不存在的道具「%s」" % n)
    fusions.append({
        "key": res, "m1": m1, "m1Tier": int_or(r1), "m2": m2, "m2Tier": int_or(r2),
        "result": res, "effect": eff,
    })

buffs = [{"key": r[2] or r[0], "name": r[0], "effect": r[1], "id": r[2]} for r in BUFF]

# ---------------------------------------------------------------- 装配
mtime = os.path.getmtime(SRC)
version = time.strftime("%Y-%m-%d %H:%M", time.localtime(mtime))
APP_VERSION = ""
if os.path.exists(VERSION_PATH):
    try:
        with open(VERSION_PATH, encoding="utf-8") as f:
            APP_VERSION = f.read().strip()
        if not re.match(r"^[0-9]+\.[0-9]+\.[0-9]+$", APP_VERSION):
            warn("VERSION 不是语义化版本：%r" % APP_VERSION)
    except Exception as e:
        warn("VERSION 读取失败：%s" % e)
else:
    warn("缺少根目录 VERSION（页脚版本号将为空）")
payload = {
    "version": version,
    "appVersion": APP_VERSION,
    "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
    "source": os.path.basename(SRC),
    "counts": {
        "operators": len(operators), "items": len(items), "strategies": len(strategies),
        "covenants": len(covenants), "fusions": len(fusions),
        "stages": sum(len(s["stages"]) for s in strategies), "buffs": len(buffs),
        "specials": len(special_names), "picks": len(picks),
        "skillOperators": len(skill_names), "skillFixed": len(skill_names) - len(skill_picks),
        "skillPicks": len(skill_picks), "moduleOperators": module_operators,
    },
    "tiers": TIERS,
    "specialMeta": SPECIAL_META,
    "operatorSkillMeta": {
        "season": OPERATOR_SKILL_META.get("season"),
        "source": OPERATOR_SKILL_META.get("source") or "PRTS wiki",
        "license": OPERATOR_SKILL_META.get("license") or "CC BY-NC-SA",
        "fetchedAt": OPERATOR_SKILL_META.get("fetchedAt"),
        "rule": OPERATOR_SKILL_META.get("rule"),
        "moduleRule": OPERATOR_SKILL_META.get("moduleRule"),
        "levels": OPERATOR_SKILL_META.get("levels") or {},
    },
    "pickMeta": {
        "source": "卫戍协议数据表.xlsx / 自选干员",
        "rule": "6★、非固定干员；mainPower 取最具体阵营（team > group > nation）+ 隐藏阵营（subPower）推导核心盟约，无匹配为协防干员",
        "note": "自选干员单列，不计入盟约固定 10 人；配队中按 tags 参与激活/强化",
        "checkedAt": "2026-11-14",
        "checkSource": "source/unpacked/pick_factions.json",
    },
    "operators": operators,
    "picks": picks,
    "items": items,
    "strategies": strategies,
    "covenants": covenants,
    "fusions": fusions,
    "buffs": buffs,
}

# ---------------------------------------------------------------- 报告
def dist(keyfn, seq):
    d = {}
    for x in seq:
        k = keyfn(x)
        d[k] = d.get(k, 0) + 1
    return "、".join("%s %d" % (k, v) for k, v in sorted(d.items(), key=lambda kv: str(kv[0])))


lines = []
lines.append("# 数据校验报告\n")
lines.append("- 源文件：`%s`" % os.path.basename(SRC))
lines.append("- 数据版本：%s" % version)
lines.append("- 生成时间：%s" % payload["generatedAt"])
lines.append("- 结果：%s\n" % ("**通过**" if not errors else "**失败（%d 个错误）**" % len(errors)))
lines.append("| 表 | 行数 | 基线 | 状态 |")
lines.append("| --- | --- | --- | --- |")
for name, (data, n) in expect.items():
    lines.append("| %s | %d | %d | %s |" % (name, len(data), n, "✅" if len(data) == n else "❌"))
if PICK_ROWS:
    lines.append("| 自选干员 | %d | 66 | %s |" % (len(PICK_ROWS), "✅" if len(PICK_ROWS) == 66 else "⚠️"))
lines.append("")
lines.append("## 分布\n")
lines.append("- 阶数：" + dist(lambda o: o["tierLabel"], operators))
lines.append("- 售价：" + dist(lambda o: o["price"], operators))
lines.append("- 条目类型：" + dist(lambda o: o["type"], operators))
lines.append("- 触发时机：" + dist(lambda o: o["normalTrigger"], operators))
lines.append("- 道具类型：" + dist(lambda o: o["type"], items))
lines.append("- 道具阶数：" + dist(lambda o: o["tier"], items))
lines.append("- 策略类别：" + dist(lambda s: s["category"], strategies))
lines.append("- 盟约层级：" + dist(lambda c: COV_RANK_LABEL.get(c["rank"], c["rank"]), covenants))
lines.append("- 盟约子类：" + dist(lambda c: COV_FAMILY_LABEL.get(c["family"], c["family"]), covenants))
func_counts = collections.Counter(fn for c in covenants for fn in c["functions"])
lines.append("- 盟约功能：" + "、".join("%s %d" % (COV_FUNC_LABEL[k], func_counts[k])
    for k in ["output", "survival", "sustain", "stack", "economy", "summon", "rule"]))
lines.append("- 盟约方式：" + dist(lambda c: c["activation"]["kind"], covenants))
lines.append("- 整备区可计入：" + dist(lambda c: "是" if c["garrison"] else "否", covenants))
lines.append("- 图标覆盖：道具 %d/%d、策略 %d/%d、盟约 %d/%d" % (
    sum(1 for x in items if x["icon"]), len(items),
    sum(1 for x in strategies if x["icon"]), len(strategies),
    sum(1 for x in covenants if x["icon"]), len(covenants)))
lines.append("- 特殊干员：%d 名（%s）" % (
    len(special_names), "、".join(
        "%s ← %s" % (n, (SPECIAL_OPS.get(n) or {}).get("strategy", "?")) for n in special_names) or "无"))
if SPECIAL_META:
    lines.append("- 特殊干员档案：%s，PRTS 抓取 %s，游戏数据 %s" % (
        SPECIAL_META.get("season", "?"), SPECIAL_META.get("fetchedAt", "?"),
        SPECIAL_META.get("gameDataVersion", "?")))
if skill_names:
    _lv_n = (SKILL_LEVELS.get("1") or {}).get("normal", {}).get("rank", "?")
    _lv_e = (SKILL_LEVELS.get("1") or {}).get("elite", {}).get("rank", "?")
    lines.append("- 干员技能：%d 名（固定 %d + 自选 %d；Rank %s 初始 / Rank %s 精锐；只保留这两档）" % (
        len(skill_names), len(skill_names) - len(skill_picks), len(skill_picks), _lv_n, _lv_e))
    lines.append("- 技能图标：%d/%d 个（缺图回退色块首字）" % (
        skill_icon_hits, sum(len((SKILL_OPS.get(n) or {}).get("skills") or []) for n in skill_names)))
    lines.append("- 干员模组：%d 名 / %d 个（固定 + 自选，只保留 Stg.1 / Stg.3 两档）" % (
        module_operators, module_count))
    lines.append("- 技能/模组明细：`operator_kit.js` %.1f KB（按需加载，不计入首屏）" % (
        os.path.getsize(KIT_JS_PATH) / 1024.0))
    lines.append("- 技能来源：%s，抓取 %s" % (
        OPERATOR_SKILL_META.get("source", "PRTS wiki"), OPERATOR_SKILL_META.get("fetchedAt", "?")))
if picks:
    _pc = collections.Counter()
    for _p in picks:
        _pc[_p["tags"][0] if _p["tags"] else "无"] += 1
    lines.append("- 自选干员：%d 名（%s）；单列，不计入盟约固定 10 人" % (
        len(picks), "、".join("%s %d" % (k, v) for k, v in _pc.most_common())))
    lines.append("- 盟约自选池：" + "、".join(
        "%s %d" % (c["name"], c["pickCount"]) for c in covenants if c["pickCount"]))
_fu = [(s["key"], len(s["fixedUnits"]["units"])) for s in strategies if s.get("fixedUnits")]
if _fu:
    lines.append("- 策略固定添加的专属单位：%s（非本期特殊干员，只做 PRTS 说明）" % "、".join(
        "%s %d 名" % (k, n) for k, n in _fu))
lines.append("")
lines.append("## 错误\n")
lines.append("\n".join("- " + e for e in errors) if errors else "无")
lines.append("\n## 警告\n")
lines.append("\n".join("- " + w for w in warnings) if warnings else "无")
report = "\n".join(lines) + "\n"

with open(os.path.join(BUILD_DIR, "validation_report.md"), "w", encoding="utf-8") as f:
    f.write(report)

print(report)
if errors:
    print("有错误，未写出数据文件。")
    sys.exit(1)

# ---------------------------------------------------------------- 变更对比
def flatten(seq, fields):
    return {x["key"]: {f: x.get(f) for f in fields} for x in seq}

prev_path = os.path.join(OUT_DIR, "data.json")
prev = None
if os.path.exists(prev_path):
    try:
        with open(prev_path, encoding="utf-8") as f:
            prev = json.load(f)
    except Exception as e:
        warn("旧 data.json 读取失败：%s" % e)

diff_lines = ["# 数据变更报告\n"]
if not prev:
    diff_lines.append("首次生成，无历史版本可比对。\n")
else:
    diff_lines.append("对比基准：上一版 `data.json`（%s）\n" % prev.get("version", "?"))
    groups = [
        ("干员", "operators", ["tierLabel", "tags", "type", "hidden", "price", "normalText", "eliteText"]),
        ("道具", "items", ["type", "tier", "price", "elitePrice", "normalText", "eliteText"]),
        ("策略", "strategies", ["role", "name", "category", "hp", "text", "specialOperator", "fixedUnits"]),
        ("特殊干员", "operators", ["special"]),
        ("盟约", "covenants", ["name", "desc", "rank", "family", "functions", "members"]),
        ("自选干员", "picks", ["tags", "tagsSource", "factions", "hiddenFactions", "nation"]),
    ]
    total = 0
    for label, key, fields in groups:
        a = flatten(prev.get(key, []), fields)
        b = flatten(payload[key], fields)
        added = [k for k in b if k not in a]
        removed = [k for k in a if k not in b]
        changed = []
        for k in b:
            if k in a:
                for f in fields:
                    old, new = a[k].get(f), b[k].get(f)
                    if old != new:
                        changed.append((k, f, old, new))
        total += len(added) + len(removed) + len(changed)
        diff_lines.append("## %s：新增 %d / 删除 %d / 修改 %d\n" % (label, len(added), len(removed), len(changed)))
        for k in added[:50]:
            diff_lines.append("- ➕ `%s`" % k)
        for k in removed[:50]:
            diff_lines.append("- ➖ `%s`" % k)
        for k, f, old, new in changed[:50]:
            diff_lines.append("- ✏️ `%s` · %s：`%s` → `%s`" % (k, f, str(old)[:60], str(new)[:60]))
        diff_lines.append("")
    diff_lines.append("合计变更 **%d** 处。\n" % total)

with open(os.path.join(BUILD_DIR, "diff_report.md"), "w", encoding="utf-8") as f:
    f.write("\n".join(diff_lines))

# ---------------------------------------------------------------- 写出
with open(os.path.join(OUT_DIR, "data.json"), "w", encoding="utf-8") as f:
    json.dump(payload, f, ensure_ascii=False, indent=1)

js = "/* 由 tools/build_web_data.py 生成，请勿手改 */\nwindow.GSPA_DATA = " + \
     json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
with open(os.path.join(OUT_DIR, "data.js"), "w", encoding="utf-8") as f:
    f.write(js)

size_kb = os.path.getsize(os.path.join(OUT_DIR, "data.js")) / 1024
print("已写出 web/data/data.json、web/data/data.js（%.1f KB）" % size_kb)
print("校验：%d 错误 / %d 警告" % (len(errors), len(warnings)))
