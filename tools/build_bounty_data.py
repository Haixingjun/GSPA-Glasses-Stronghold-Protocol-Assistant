# -*- coding: utf-8 -*-
"""生成「悬赏敌人」数据：data/bounties.json + web/data/bounties.js。

数据口径（与 GitHub 解包核对）：
  · Kengxxiao/ArknightsGameData → zh_CN/gamedata/excel/activity_table.json
  · 节点 activity.AUTOCHESS.act3autochess.V3_1_1.effectInfoDataDict
  · 只取 effectType == "ENEMY_GAIN" 且 effectName 含「悬赏」的条目（本期 114 条）
  · effectDesc 说明追加几只、持续几场、击倒给多少资金；enemyPrice 是资金数
  · 同一敌人可能有多种悬赏（普通悬赏 / 多轮悬赏 / 不同词条档位），按敌人归并

输入：
  · source/unpacked/act3autochess_bounty.json  解包快照（默认；体积小、可溯源）
    或 --activity <activity_table.json>         全量解包文件（会刷新上面的快照）
  · web/data/enemies.js                        现有 189 条敌人图鉴（同名时复用头像 / 深链）

输出：
  · data/bounties.json
  · web/data/bounties.js                        window.GSPA_BOUNTIES
  · source/unpacked/act3autochess_bounty.json  仅在 --activity 时重新写入

用法：
    python tools/build_bounty_data.py
    python tools/build_bounty_data.py --activity .tmp_check/activity_table.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
import time

ROOT = pathlib.Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "source" / "unpacked" / "act3autochess_bounty.json"
ENEMIES_JS = ROOT / "web" / "data" / "enemies.js"
OUT_JSON = ROOT / "data" / "bounties.json"
OUT_JS = ROOT / "web" / "data" / "bounties.js"
GAME_DATA_VERSION = "26-11-27-15-06-12-14016618"
ACTIVITY_PATH = ("activity", "AUTOCHESS", "act3autochess", "V3_1_1")

# 游戏内悬赏词条名 → 图鉴词条 key（沿用敌人图鉴的配色 / 名称体系）
TAGS = [
    ("飞行", "FLY"),
    ("频次", "TIMES"),
    ("损伤", "ELEMENT"),
    ("持续", "DOT"),
    ("隐匿", "INVISIBLE"),
    ("折射", "REFLECTION"),
    ("特异", "SPECIAL"),
]
TAG_NAME = dict(TAGS)
TAG_ORDER = {name: i for i, (name, _key) in enumerate(TAGS)}

KINDS = [("single", "悬赏"), ("multi", "多轮悬赏")]
KIND_NAME = dict(KINDS)

ROUNDS = [("one", "下场 1 场"), ("two", "接下来 2 场"), ("every", "之后每场")]
ROUND_NAME = dict(ROUNDS)
ROUND_ORDER = {key: i for i, (key, _name) in enumerate(ROUNDS)}


def read_json(path: pathlib.Path):
    return json.loads(path.read_text(encoding="utf-8"))


def clean_desc(text: str) -> str:
    """去掉富文本标签，保留可读文本。"""
    text = re.sub(r"<@ba\.[^>]*>|</>", "", text or "")
    return re.sub(r"\s+", " ", text).strip()


def parse_effect(effect: dict) -> dict:
    """把一条 effectInfoDataDict 记录拆成悬赏敌人 + 档位。"""
    effect_id = effect["effectId"]
    name = effect["effectName"]
    desc = clean_desc(effect.get("effectDesc"))
    price = effect.get("enemyPrice")

    if name.startswith("多轮悬赏"):
        kind = "multi"
        enemy = name.split("·", 1)[1].strip()
        tag = ""
        tier = ""
    elif name.startswith("悬赏·"):
        kind = "single"
        body = name[len("悬赏·"):]
        m = re.match(r"(.+?)([IVX]+)$", body)
        if not m:
            raise ValueError(f"无法解析悬赏词条：{name}")
        tag, tier = m.group(1), m.group(2)
        m = re.search(r"添加1[只个](.+?)(?:，|$)", desc)
        if not m:
            raise ValueError(f"无法从描述解析敌人：{name} / {desc}")
        enemy = m.group(1).strip()
    elif name.endswith("·多轮悬赏"):
        kind = "multi"
        enemy = name[: -len("·多轮悬赏")]
        tag, tier = "", ""
    elif name.endswith("·悬赏"):
        kind = "single"
        enemy = name[: -len("·悬赏")]
        tag, tier = "", ""
    else:
        raise ValueError(f"不是悬赏效果：{name}")

    if tag and tag not in TAG_NAME:
        raise ValueError(f"未知悬赏词条：{tag}（{name}）")
    if not enemy or "悬赏" in enemy:
        raise ValueError(f"敌人名解析异常：{name} → {enemy}")

    if "每场" in desc or "后续" in desc:
        rounds = "every"
    elif "两场" in desc:
        rounds = "two"
    elif "下场" in desc:
        rounds = "one"
    else:
        raise ValueError(f"无法解析持续场次：{name} / {desc}")

    if not isinstance(price, int) or not 1 <= price <= 5:
        raise ValueError(f"资金数异常：{name} / {price}")

    m = re.search(r"获得(\d+)资金", desc)
    if m and int(m.group(1)) != price:
        raise ValueError(f"资金数不一致：{name} / enemyPrice={price} / desc={m.group(1)}")

    return {
        "effectId": effect_id,
        "effectName": name,
        "enemyName": enemy,
        "kind": kind,
        "tag": tag,
        "tagKey": TAG_NAME.get(tag, ""),
        "tier": tier,
        "price": price,
        "rounds": rounds,
        "desc": desc,
    }


def extract_from_activity(path: pathlib.Path) -> dict:
    raw = path.read_bytes()
    data = json.loads(raw.decode("utf-8"))
    node = data
    for key in ACTIVITY_PATH:
        node = node[key]

    effects = {
        key: value
        for key, value in node["effectInfoDataDict"].items()
        if value.get("effectType") == "ENEMY_GAIN" and "悬赏" in (value.get("effectName") or "")
    }
    choices = {
        key: value
        for key, value in node["effectChoiceInfoDict"].items()
        if value.get("choiceType") == "BOUNTY_HUNT"
    }
    if not effects:
        raise SystemExit(f"{path} 中没有找到悬赏效果，确认解包版本")
    sha1 = hashlib.sha1(raw).hexdigest()
    git_blob_sha1 = hashlib.sha1(b"blob %d\0" % len(raw) + raw).hexdigest()
    return {
        "meta": {
            "source": "Kengxxiao/ArknightsGameData zh_CN/gamedata/excel/activity_table.json",
            "activityKey": ".".join(ACTIVITY_PATH),
            "sha1": sha1,
            "gitBlobSha1": git_blob_sha1,
            "bytes": len(raw),
            "gameDataVersion": GAME_DATA_VERSION,
            "capturedAt": time.strftime("%Y-%m-%d"),
            "note": "只保留 effectInfoDataDict 的 ENEMY_GAIN 悬赏条目与 effectChoiceInfoDict 的 BOUNTY_HUNT 轮选事件；用于生成 data/bounties.json。",
        },
        "effectInfoDataDict": effects,
        "effectChoiceInfoDict": choices,
    }


def load_enemies() -> dict[str, dict]:
    text = ENEMIES_JS.read_text(encoding="utf-8")
    start = text.index("=") + 1
    payload = json.loads(text[start:].strip().rstrip(";"))
    return {e["name"]: e for e in payload.get("enemies", [])}


def sigil(name: str) -> str:
    text = re.sub(r"^[“”\"'《》「」【】（）()\s]+", "", name or "")
    return text[:1] or "悬"


def build(snapshot: dict) -> dict:
    enemies_by_name = load_enemies()
    groups: dict[str, dict] = {}
    total_effects = 0

    for index, effect in enumerate(snapshot["effectInfoDataDict"].values()):
        item = parse_effect(effect)
        total_effects += 1
        name = item.pop("enemyName")

        group = groups.get(name)
        if group is None:
            group = groups[name] = {
                "name": name,
                "order": index,
                "variants": [],
            }
        group["variants"].append(item)

    rows = []
    for name, group in groups.items():
        variants = sorted(
            group["variants"],
            key=lambda v: (v["price"], ROUND_ORDER.get(v["rounds"], 9), v["effectId"]),
        )
        prices = sorted({v["price"] for v in variants})
        kinds = [k for k, _ in KINDS if any(v["kind"] == k for v in variants)]
        tags = [t for t, _ in TAGS if any(v["tag"] == t for v in variants)]
        tag_keys = [TAG_NAME[t] for t in tags]
        rounds = [r for r, _ in ROUNDS if any(v["rounds"] == r for v in variants)]
        tiers = [v["tier"] for v in variants if v["tier"]]
        match = enemies_by_name.get(name)
        row = {
            "id": "bounty_" + hashlib.md5(name.encode("utf-8")).hexdigest()[:8],
            "name": name,
            "sigil": sigil(name),
            "order": group["order"],
            "kinds": kinds,
            "kindNames": [KIND_NAME[k] for k in kinds],
            "tags": tags,
            "tagKeys": tag_keys,
            "tiers": sorted(set(tiers), key=lambda t: ["I", "II", "III"].index(t) if t in ("I", "II", "III") else 9),
            "prices": prices,
            "priceMin": prices[0],
            "priceMax": prices[-1],
            "rounds": rounds,
            "roundNames": [ROUND_NAME[r] for r in rounds],
            "variantCount": len(variants),
            "desc": variants[0]["desc"],
            "variants": variants,
            "enemyId": match["id"] if match else None,
            "img": match.get("img") if match else None,
            "imgLarge": match.get("imgLarge") if match else None,
            "prtsName": match.get("prtsName") if match else name,
        }
        rows.append(row)

    rows.sort(key=lambda r: r["order"])

    # 过滤 chip 的计数按「卡片数」统计，和列表实际数量对得上
    def count_cards(fn) -> int:
        return sum(1 for row in rows if fn(row))

    kinds_meta = [{"key": k, "name": KIND_NAME[k], "count": count_cards(lambda r, k=k: k in r["kinds"])} for k, _ in KINDS]
    tags_meta = [{"key": TAG_NAME[t], "name": t, "count": count_cards(lambda r, t=t: t in r["tags"])} for t, _ in TAGS]
    prices_meta = [{"value": p, "count": count_cards(lambda r, p=p: p in r["prices"])} for p in range(1, 6)]
    rounds_meta = [{"key": k, "name": ROUND_NAME[k], "count": count_cards(lambda r, k=k: k in r["rounds"])} for k, _ in ROUNDS]

    matched = sum(1 for row in rows if row["img"])
    payload = {
        "meta": {
            "version": "V3_1_1",
            "generatedAt": time.strftime("%Y-%m-%d %H:%M"),
            "source": "activity_table.json → activity.AUTOCHESS.act3autochess.V3_1_1.effectInfoDataDict",
            "sourceFile": "source/unpacked/act3autochess_bounty.json",
            "sourceSha1": snapshot.get("meta", {}).get("sha1"),
            "sourceGitBlobSha1": snapshot.get("meta", {}).get("gitBlobSha1"),
            "sourceBytes": snapshot.get("meta", {}).get("bytes"),
            "gameDataVersion": snapshot.get("meta", {}).get("gameDataVersion", GAME_DATA_VERSION),
            "counts": {
                "effects": total_effects,
                "enemies": len(rows),
                "kinds": len(KINDS),
                "tags": len(TAGS),
                "prices": len(prices_meta),
                "rounds": len(ROUNDS),
                "variants": sum(row["variantCount"] for row in rows),
                "portraits": matched,
            },
            "note": "悬赏是机变阶段的「敌人轮选」：额外加入 1 只指定敌人，击倒者获得资金；不属于普通出怪池，也不受地图 × 势力限制。同一敌人可能有普通悬赏 / 多轮悬赏 / 不同词条档位。",
        },
        "kinds": kinds_meta,
        "tags": tags_meta,
        "prices": prices_meta,
        "rounds": rounds_meta,
        "enemies": rows,
    }
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--activity", type=pathlib.Path, help="activity_table.json 全量路径；给出时会刷新快照")
    args = parser.parse_args()

    if args.activity:
        snapshot = extract_from_activity(args.activity)
        SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
        SNAPSHOT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"snapshot: {SNAPSHOT.relative_to(ROOT)} ({SNAPSHOT.stat().st_size // 1024} KB), sha1={snapshot['meta']['gitBlobSha1'][:12]}")
    else:
        if not SNAPSHOT.exists():
            raise SystemExit(f"缺少 {SNAPSHOT.relative_to(ROOT)}；先运行 python tools/build_bounty_data.py --activity <activity_table.json>")
        snapshot = read_json(SNAPSHOT)

    payload = build(snapshot)
    counts = payload["meta"]["counts"]
    if counts["effects"] < 100:
        raise SystemExit(f"悬赏条目过少（{counts['effects']}），拒绝产出")
    if counts["enemies"] < 90:
        raise SystemExit(f"悬赏敌人过少（{counts['enemies']}），拒绝产出")

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    js = "/* 由 tools/build_bounty_data.py 生成，请勿手改 */\nwindow.GSPA_BOUNTIES = " + json.dumps(
        payload, ensure_ascii=False, separators=(",", ":")
    ) + ";\n"
    OUT_JS.write_text(js, encoding="utf-8")

    print(f"saved {OUT_JSON.relative_to(ROOT)} ({OUT_JSON.stat().st_size // 1024} KB)")
    print(f"saved {OUT_JS.relative_to(ROOT)} ({OUT_JS.stat().st_size // 1024} KB)")
    print("counts:", counts)
    print("kinds:", {k["name"]: k["count"] for k in payload["kinds"]})
    print("tags:", {t["name"]: t["count"] for t in payload["tags"]})
    print("rounds:", {r["name"]: r["count"] for r in payload["rounds"]})


if __name__ == "__main__":
    main()
