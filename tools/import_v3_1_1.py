# -*- coding: utf-8 -*-
"""把 V3_1_1 解包数据合并进主表 卫戍协议数据表.xlsx。

只改四张表：干员表、盟约表、策略表、指令阶段。
道具表 / 自选干员 / 合成配方 / 补给增益 / 攻击范围表保持原样（V3_1_1 未变）。

用法：
    python tools/import_v3_1_1.py --activity .tmp_check/dec02/activity_new.json \
        --chars .tmp_check/dec02/character_table.json --apply

不带 --apply 时只生成报告，不改 xlsx。
"""
from __future__ import annotations

import argparse
import io
import json
import os
import re
import sys
from copy import copy
from datetime import datetime

from openpyxl import load_workbook

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_ACT = os.path.join(ROOT, ".tmp_check", "dec02", "activity_new.json")
DEFAULT_CHARS = os.path.join(ROOT, ".tmp_check", "dec02", "character_table.json")
DEFAULT_XLSX = os.path.join(ROOT, "卫戍协议数据表.xlsx")
DEFAULT_REPORT = os.path.join(ROOT, "build", "v3_1_1_import_report.md")

ROMAN = {1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI"}
PRICE_BY_TIER = {1: 2, 2: 3, 3: 3, 4: 3, 5: 4, 6: 4}
TYPE_MAP = {"PRESET": "特许条目", "NORMAL": "普通条目"}
EVENT_TAGS = {
    "战斗中", "休整期结束时", "获得时", "进入休整期时", "售出时",
    "战斗开始时", "战斗结束时", "刷新时", "开启技能时", "休整期开始时",
}
# 项目自定义显示名：同一 charId 的不同形态，character_table 里都叫“阿米娅”
DISPLAY_ALIASES = {
    ("char_002_amiya", "char_1037_amiya3"): "阿米娅（医疗形态）",
}


def txt(v):
    return "" if v is None else str(v).strip()


def clean_game_text(s):
    """去掉 <@ba.vup> / </> / <$ba.cold> 这类表现标签，保留 <在场6名...> 条件标签。"""
    s = txt(s)
    s = s.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\r\n", "\n")
    s = re.sub(r"<[@$!][^>]*>", "", s)
    s = s.replace("</>", "")
    return s.strip()


def event_triggers(s):
    tags = []
    for t in re.findall(r"<([^<>]+)>", txt(s)):
        if t in EVENT_TAGS and t not in tags:
            tags.append(t)
    return "+".join(tags) if tags else "无"


def display_name(chars, char_id, tmpl_id):
    if not char_id:
        return ""
    alias = DISPLAY_ALIASES.get((char_id, tmpl_id))
    if alias:
        return alias
    return txt((chars.get(char_id) or {}).get("name"))


def discover(act, chars):
    season = act["activity"]["AUTOCHESS"]["act3autochess"]["V3_1_1"]
    shop = season["charShopChessDatas"]
    cc = season["charChessDataDict"]
    bonds = season["bondInfoDict"]
    bond_names = {bid: txt(v.get("name")) for bid, v in bonds.items()}

    ops = {}
    order = []
    for cid, rec in shop.items():
        if not cid.endswith("_a"):
            continue
        if rec.get("chessType") == "DIY":
            continue
        base = cid[:-2]
        a = cc.get(base + "_a") or {}
        b = cc.get(base + "_b") or {}
        if not rec.get("charId") or not a:
            continue
        name = display_name(chars, rec["charId"], rec.get("tmplId"))
        if not name:
            continue
        ops[name] = {
            "name": name,
            "charId": rec["charId"],
            "tmplId": rec.get("tmplId"),
            "tier": int(rec.get("chessLevel") or 0),
            "type": TYPE_MAP.get(rec.get("chessType"), "普通条目"),
            "hidden": bool(rec.get("isHidden")),
            "bonds": [bond_names.get(x, x) for x in (a.get("bondIds") or [])],
            "normal": clean_game_text(a.get("desc")),
            "elite": clean_game_text(b.get("desc")),
            "triggerNormal": event_triggers(a.get("desc")),
            "triggerElite": event_triggers(b.get("desc")),
            "rangeNormal": "",
            "rangeElite": "",
        }
        order.append(name)

    # 攻击范围：character_table 的 phase 1 / 最后 phase；旧干员优先沿用主表值
    for name, op in ops.items():
        phases = (chars.get(op["charId"]) or {}).get("phases") or []
        rng = [txt(p.get("rangeId")) for p in phases]
        if rng:
            op["rangeNormal"] = rng[1] if len(rng) > 1 else rng[0]
            op["rangeElite"] = rng[-1]
    return season, ops, order


def read_sheet(ws):
    rows = []
    for r in range(2, ws.max_row + 1):
        vals = [ws.cell(row=r, column=c).value for c in range(1, ws.max_column + 1)]
        if all(v in (None, "") for v in vals):
            continue
        rows.append((r, vals))
    return rows


def copy_style(src, dst):
    dst._style = copy(src._style)
    dst.number_format = src.number_format


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--activity", default=DEFAULT_ACT)
    ap.add_argument("--chars", default=DEFAULT_CHARS)
    ap.add_argument("--xlsx", default=DEFAULT_XLSX)
    ap.add_argument("--report", default=DEFAULT_REPORT)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    act = json.load(io.open(args.activity, encoding="utf-8"))
    chars = json.load(io.open(args.chars, encoding="utf-8"))
    season, ops, new_order = discover(act, chars)
    bonds = season["bondInfoDict"]
    bands = season["bandDataListDict"]

    wb = load_workbook(args.xlsx)
    ws_op = wb["干员表"]
    ws_cov = wb["盟约表"]
    ws_st = wb["策略表"]
    ws_stage = wb["指令阶段"]

    op_rows = read_sheet(ws_op)
    cov_rows = read_sheet(ws_cov)
    st_rows = read_sheet(ws_st)
    stage_rows = read_sheet(ws_stage)

    old_op = {txt(v[0]): (r, v) for r, v in op_rows if txt(v[0])}
    old_cov = {txt(v[6]): (r, v) for r, v in cov_rows if txt(v[6])}
    old_st = {txt(v[7]): (r, v) for r, v in st_rows if txt(v[7])}
    old_stage = [(r, v) for r, v in stage_rows if txt(v[1]) == "出航时刻"]

    old_names = [txt(v[0]) for _, v in op_rows if txt(v[0])]
    new_names = [n for n in new_order if n in ops]
    added = [n for n in new_names if n not in old_op]
    removed = [n for n in old_names if n not in ops]

    # 旧表顺序为主，新干员按阶数追加，避免整表大挪位
    final_order = [n for n in old_names if n in ops]
    final_order += sorted(added, key=lambda n: (ops[n]["tier"], n))

    report = []
    report.append("# V3_1_1 主表导入报告")
    report.append("")
    report.append("- 生成时间：%s" % datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
    report.append("- 数据版本：`26-11-27-15-06-12-14016618`（Kengxxiao commit `9a71210`）")
    report.append("- 赛季：`V3_1_1`（EXPAND，2026-12-02 07:00 起）")
    report.append("- 干员：旧 %d → 新 %d" % (len(old_names), len(final_order)))
    report.append("- 新增：%s" % ("、".join(added) or "—"))
    report.append("- 移除：%s" % ("、".join(removed) or "—"))
    report.append("")

    # ---------------- 干员表 ----------------
    changed_ops = []
    for r, v in op_rows:
        name = txt(v[0])
        if name in removed:
            continue
        op = ops.get(name)
        if not op:
            continue
        old = [txt(x) for x in v]
        vals = [
            op["name"], ROMAN.get(op["tier"], str(op["tier"])), "/".join(op["bonds"]),
            op["normal"], op["elite"],
            old[5] if old[5] else str(PRICE_BY_TIER.get(op["tier"], 3)),
            op["bonds"][0] if len(op["bonds"]) > 0 else "",
            op["bonds"][1] if len(op["bonds"]) > 1 else "",
            op["bonds"][2] if len(op["bonds"]) > 2 else "",
            op["type"], "是" if op["hidden"] else "否",
            op["triggerNormal"], op["triggerElite"],
            old[13] or op["rangeNormal"], old[14] or op["rangeElite"],
        ]
        if vals != old:
            changed_ops.append((name, old, vals))
        for c, val in enumerate(vals, start=1):
            ws_op.cell(row=r, column=c).value = val

    # 删除移除行（从下往上）
    for r, _ in sorted([(r, v) for r, v in op_rows if txt(v[0]) in removed], reverse=True):
        ws_op.delete_rows(r, 1)

    # 追加新干员（复制最后一行的样式）
    last_row = ws_op.max_row
    style_row = last_row if last_row >= 2 else 2
    for name in added:
        op = ops[name]
        last_row += 1
        vals = [
            op["name"], ROMAN.get(op["tier"], str(op["tier"])), "/".join(op["bonds"]),
            op["normal"], op["elite"], str(PRICE_BY_TIER.get(op["tier"], 3)),
            op["bonds"][0] if len(op["bonds"]) > 0 else "",
            op["bonds"][1] if len(op["bonds"]) > 1 else "",
            op["bonds"][2] if len(op["bonds"]) > 2 else "",
            op["type"], "是" if op["hidden"] else "否",
            op["triggerNormal"], op["triggerElite"],
            op["rangeNormal"], op["rangeElite"],
        ]
        for c, val in enumerate(vals, start=1):
            cell = ws_op.cell(row=last_row, column=c)
            cell.value = val
            copy_style(ws_op.cell(row=style_row, column=c), cell)

    # ---------------- 盟约表 ----------------
    changed_cov = []
    for bid, b in bonds.items():
        if bid not in old_cov:
            report.append("- 警告：主表缺少盟约 `%s`" % bid)
            continue
        r, v = old_cov[bid]
        old = [txt(x) for x in v]
        old_members = [x for x in re.split(r"[、]", old[4]) if x]
        old_member_names = [re.sub(r"（\d+阶）$", "", x) for x in old_members]
        new_members = []
        for chess in b.get("chessIdList") or []:
            base = chess[:-2] if chess.endswith("_a") or chess.endswith("_b") else chess
            rec = season["charShopChessDatas"].get(base + "_a")
            if not rec or rec.get("chessType") == "DIY":
                continue
            nm = display_name(chars, rec.get("charId"), rec.get("tmplId"))
            if nm and nm not in new_members:
                new_members.append(nm)
        ordered = [n for n in old_member_names if n in new_members]
        ordered += [n for n in new_members if n not in ordered]
        member_text = "、".join(
            "%s（%s阶）" % (n, ops[n]["tier"] if n in ops else "?") for n in ordered
        )
        desc = old[1]
        if bid in ("kjeragShip", "siracusaShip", "kazimierzShip"):
            desc = clean_game_text(b.get("desc"))
        vals = [
            txt(b.get("name")), desc, str(int(b.get("activeCount") or 0)),
            txt(b.get("activeCondition")), member_text, str(len(ordered)), bid,
        ]
        if vals != old:
            changed_cov.append((bid, old, vals))
        for c, val in enumerate(vals, start=1):
            ws_cov.cell(row=r, column=c).value = val

    # ---------------- 策略表 ----------------
    changed_st = []
    for sid in ("band_bonus", "band_kjerag2", "band_siracusa", "band_iberia"):
        if sid not in bands or sid not in old_st:
            report.append("- 警告：主表缺少策略 `%s`" % sid)
            continue
        r, v = old_st[sid]
        old = [txt(x) for x in v]
        b = bands[sid]
        vals = [
            old[0], old[1], old[2],
            clean_game_text(b.get("bandDesc")),
            str(int(b.get("totalHp") or old[4])),
            old[5], old[6], old[7],
        ]
        if vals != old:
            changed_st.append((sid, old, vals))
        for c, val in enumerate(vals, start=1):
            ws_st.cell(row=r, column=c).value = val

    # ---------------- 指令阶段：出航时刻 2 段 → 1 段 ----------------
    changed_stage = []
    if old_stage:
        # 先删除旧的两行（从下往上）
        for r, _ in sorted(old_stage, reverse=True):
            ws_stage.delete_rows(r, 1)
        # 再在末尾追加唯一主动段
        row = ws_stage.max_row + 1
        vals = [
            "引星棘刺", "出航时刻", 1, "主动", 1, "每回合2次",
            clean_game_text(bands["band_iberia"].get("bandDesc")),
            "band_skill_load", "", "", "aceffect_band_84",
        ]
        for c, val in enumerate(vals, start=1):
            cell = ws_stage.cell(row=row, column=c)
            cell.value = val
            copy_style(ws_stage.cell(row=2, column=c), cell)
        changed_stage.append(("出航时刻", "2 段", "1 段"))

    # ---------------- 报告 ----------------
    report.append("## 干员表变更 %d 条（按姓名比对）" % len(changed_ops))
    report.append("")
    report.append("| 干员 | 字段 | 变化 |")
    report.append("| --- | --- | --- |")
    fields = ["名称", "阶数", "特性", "普通", "精锐", "售价", "盟约一", "盟约二", "盟约三",
              "条目类型", "隐藏", "触发（普通）", "触发（精锐）", "范围（普通）", "范围（精锐）"]
    for name, old, new in changed_ops:
        for i, (a, b) in enumerate(zip(old, new)):
            if a != b:
                cell = fields[i] if i < len(fields) else "列%d" % (i + 1)
                report.append("| %s | %s | `%s` → `%s` |" % (name, cell, a, b))
    report.append("")

    report.append("## 盟约表变更 %d 条" % len(changed_cov))
    report.append("")
    report.append("| 盟约ID | 字段 | 变化 |")
    report.append("| --- | --- | --- |")
    cov_fields = ["名称", "描述", "激活计数", "条件原值", "成员名单", "成员数", "ID"]
    for bid, old, new in changed_cov:
        for i, (a, b) in enumerate(zip(old, new)):
            if a != b:
                report.append("| %s | %s | `%s` → `%s` |" % (bid, cov_fields[i], a, b))
    report.append("")

    report.append("## 策略/阶段变更")
    report.append("")
    report.append("| 策略ID | 字段 | 变化 |")
    report.append("| --- | --- | --- |")
    st_fields = ["角色", "策略", "类别", "描述", "生命值", "解锁条件", "禁用模式", "ID"]
    for sid, old, new in changed_st:
        for i, (a, b) in enumerate(zip(old, new)):
            if a != b:
                report.append("| %s | %s | `%s` → `%s` |" % (sid, st_fields[i], a, b))
    for name, a, b in changed_stage:
        report.append("| %s | 阶段 | `%s` → `%s` |" % (name, a, b))
    report.append("")

    os.makedirs(os.path.dirname(args.report), exist_ok=True)
    io.open(args.report, "w", encoding="utf-8").write("\n".join(report) + "\n")

    print("干员：%d → %d；新增 %s；移除 %s" % (len(old_names), len(final_order), added, removed))
    print("变更：干员 %d / 盟约 %d / 策略 %d / 出航时刻阶段 %d" % (
        len(changed_ops), len(changed_cov), len(changed_st), len(changed_stage)))
    print("报告：%s" % args.report)
    if not args.apply:
        print("未加 --apply，xlsx 未写入")
        return

    wb.save(args.xlsx)
    print("已写入：%s" % args.xlsx)


if __name__ == "__main__":
    main()
