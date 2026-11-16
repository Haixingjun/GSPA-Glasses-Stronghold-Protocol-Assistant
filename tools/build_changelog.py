# -*- coding: utf-8 -*-
"""
把根目录 CHANGELOG.md 解析成前端可直接加载的 web/data/changelog.js。

为什么单独做：
  · 更新日志是面向用户的内容，放在根目录 CHANGELOG.md，遵循 Keep a Changelog；
    发布目录 / 前端 / 文档都从这里取，避免三处手写。
  · 前端只需要一个很小的 JSON（当前版本 + 历史版本），单独成文件按需加载，
    不占 data.js 首屏预算。

用法：
    python tools/build_changelog.py           # 解析并写出 web/data/changelog.js + .json
    python tools/build_changelog.py --check   # 只校验，不写文件

产物：
    web/data/changelog.js    window.GSPA_CHANGELOG = {...};
    web/data/changelog.json  同内容，调试/外部复用

依赖：仅标准库。
"""
import sys, io, os, re, json, time, argparse

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION_PATH = os.path.join(ROOT, "VERSION")
CHANGELOG_PATH = os.path.join(ROOT, "CHANGELOG.md")
OUT_DIR = os.path.join(ROOT, "web", "data")
OUT_JS = os.path.join(OUT_DIR, "changelog.js")
OUT_JSON = os.path.join(OUT_DIR, "changelog.json")

HEAD_RE = re.compile(r"^##\s+\[([0-9]+\.[0-9]+\.[0-9]+)\]\s*-\s*(\d{4}-\d{2}-\d{2})\s*$")
SECTION_MAP = {
    "新增": "added",
    "变更": "changed",
    "改动": "changed",
    "修复": "fixed",
    "移除": "removed",
    "说明": "notes",
    "备注": "notes",
}


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def parse_changelog(text):
    lines = text.splitlines()
    entries = []
    cur = None
    section = None
    last_item = None
    in_title = False

    for raw in lines:
        line = raw.rstrip()
        m = HEAD_RE.match(line)
        if m:
            if cur:
                entries.append(cur)
            cur = {
                "version": m.group(1),
                "date": m.group(2),
                "title": "",
                "sections": [],
            }
            section = None
            last_item = None
            in_title = True
            continue
        if cur is None:
            continue
        if line.startswith("### "):
            name = line[4:].strip()
            section = {
                "type": SECTION_MAP.get(name, "other"),
                "title": name,
                "items": [],
            }
            cur["sections"].append(section)
            last_item = None
            in_title = False
            continue
        if line.startswith("## "):
            # 下一个版本 / 未识别标题：结束当前版本
            entries.append(cur)
            cur = None
            section = None
            last_item = None
            in_title = False
            continue
        if in_title:
            if line.strip():
                cur["title"] = (cur["title"] + " " + line.strip()).strip()
            continue
        if section is None:
            continue
        if re.match(r"^\s*[-*]\s+", raw):
            item = re.sub(r"^\s*[-*]\s+", "", raw).strip()
            section["items"].append(item)
            last_item = section["items"]
            continue
        if not line.strip():
            last_item = None
            continue
        if last_item is not None:
            # Markdown 软换行：接到上一条
            last_item[-1] = (last_item[-1] + " " + line.strip()).strip()

    if cur:
        entries.append(cur)
    return entries


def vkey(v):
    return tuple(int(x) for x in v.split("."))


def validate(version, entries):
    errors = []
    if not entries:
        errors.append("CHANGELOG.md 里没有解析到任何版本（需要 `## [x.y.z] - YYYY-MM-DD`）")
        return errors
    if entries[0]["version"] != version:
        errors.append("VERSION 是 %s，但 CHANGELOG 首个版本是 %s" % (version, entries[0]["version"]))
    seen = set()
    prev = None
    for e in entries:
        if e["version"] in seen:
            errors.append("版本号重复：%s" % e["version"])
        seen.add(e["version"])
        if not e["title"]:
            errors.append("%s 缺少一句话摘要（版本标题与第一个 ### 之间）" % e["version"])
        for s in e["sections"]:
            if not s["items"]:
                errors.append("%s 的「%s」小节没有条目" % (e["version"], s["title"]))
        if prev:
            if vkey(e["version"]) >= vkey(prev["version"]):
                errors.append("版本顺序不对：%s 应排在 %s 之后" % (e["version"], prev["version"]))
            if e["date"] > prev["date"]:
                errors.append("日期顺序不对：%s 晚于 %s" % (e["version"], prev["version"]))
        prev = e
    return errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只校验，不写文件")
    args = ap.parse_args()

    if not os.path.exists(VERSION_PATH):
        print("缺少根目录 VERSION")
        return 1
    if not os.path.exists(CHANGELOG_PATH):
        print("缺少根目录 CHANGELOG.md")
        return 1
    version = read(VERSION_PATH).strip()
    if not re.match(r"^[0-9]+\.[0-9]+\.[0-9]+$", version):
        print("VERSION 不是语义化版本：%r" % version)
        return 1

    entries = parse_changelog(read(CHANGELOG_PATH))
    errors = validate(version, entries)
    if errors:
        print("更新日志校验失败：")
        for e in errors:
            print(" - " + e)
        return 1

    payload = {
        "current": version,
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "entries": entries,
    }
    print("更新日志：%d 个版本，当前 v%s（%s）" % (len(entries), version, entries[0]["date"]))
    for e in entries:
        print("  v%s  %s  %s（%d 条）" % (
            e["version"], e["date"], e["title"],
            sum(len(s["items"]) for s in e["sections"])))
    if args.check:
        print("校验通过（未写文件）")
        return 0

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
        f.write("\n")
    with open(OUT_JS, "w", encoding="utf-8", newline="\n") as f:
        f.write("window.GSPA_CHANGELOG = ")
        f.write(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
        f.write(";\n")
    print("已写出 %s / %s（%.1f KB）" % (
        os.path.relpath(OUT_JS, ROOT), os.path.relpath(OUT_JSON, ROOT),
        os.path.getsize(OUT_JS) / 1024.0))
    return 0


if __name__ == "__main__":
    sys.exit(main())
