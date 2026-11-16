# -*- coding: utf-8 -*-
"""
从 PRTS wiki 抓取「卫戍协议·规程」参战干员的技能与模组，解析成 data/operator_skills.json。

为什么只留特定等级：
  · 卫戍协议的干员养成是固定的：初始状态技能 Rank 4，精锐状态技能 Rank 7
    （见 PRTS「卫戍协议·规程 / 模拟配置 / 等阶与养成状态」）。
  · 页面里 1~7 级 + 专精 1~3 共 10 档逐级平铺，并不是本模式实际会出现的状态；
    这里只保留 Rank 4 与 Rank 7 两档，前端按干员阶数与普通/精锐切换展示。
  · 模组同理：初始状态不携带模组，精锐状态 Ⅰ–Ⅴ 阶 Stg.1、Ⅵ 阶 Stg.3；
    只保留模组 1 级与 3 级的数据，不列 2 级与模组任务/材料。

和特殊干员脚本的关系：
  · wikitext 的通用清理/模板渲染复用 fetch_special_operators.py 里的函数；
  · 干员技能同时存在 {{技能}}（新）与 {{技能2}}（旧）两种模板，
    本脚本按文档顺序扫描两者，并从技能标题读取「精英N开放」。
  · 模组来自普通干员页的 {{模组}} 块；基础证章（基础证章=yes / 类型图标=original）没有
    实际效果，不作为可携带模组收录。

用法：
    python tools/fetch_operator_skills.py             # 联网抓取配置里的干员
    python tools/fetch_operator_skills.py --offline   # 只用 source/prts/ 缓存重解析
    python tools/fetch_operator_skills.py --only 慕斯,初雪

产物：
    source/prts/<pageid>.json      PRTS wikitext 快照（与特殊干员共用缓存）
    data/operator_skills.json      技能 + 模组数据（build_web_data.py 读取后注入 data.json）

依赖：仅标准库；联网时优先 urllib，遇到 403 自动回退到系统 curl。
"""
import sys, os, re, json, time, argparse, subprocess, shutil
import urllib.parse, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_special_operators as F  # noqa: E402  复用 clean / params / find_matching

# fetch_special_operators 导入时已把 stdout 包成 UTF-8；这里只确保错误字符不炸。
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

CONFIG = os.path.join(ROOT, "data", "operator_skill_pages.json")
OUT = os.path.join(ROOT, "data", "operator_skills.json")
CACHE_DIR = os.path.join(ROOT, "source", "prts")
CACHE_BY_TITLE = {}
# 桌面站 API 在本机常被 WAF 403；移动站同一套 MediaWiki API，内容一致，优先用它。
API = "https://m.prts.wiki/api.php"
API_FALLBACK = "https://prts.wiki/api.php"

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
HEADERS = {
    "User-Agent": UA,
    "Accept": "application/json,text/plain,*/*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "Referer": "https://m.prts.wiki/",
}

# 技能标题：「技能2（精英1开放）」。备注里的「技能」字样不会带括号，不会误命中。
SKILL_HEAD_RE = re.compile(r"技能\s*([123])\s*[（(]\s*精英\s*([012])\s*开放\s*[）)]")


# ------------------------------------------------------------------ 网络
def curl_json(url, timeout=30):
    """urllib 被 PRTS 的 WAF 403 时，用系统 curl 重试（TLS 指纹不同）。"""
    exe = shutil.which("curl") or shutil.which("curl.exe")
    if not exe:
        raise RuntimeError("urllib 被拒绝，且系统里没有 curl")
    cmd = [
        exe, "-sS", "--max-time", str(timeout),
        "-A", UA,
        "-H", "Accept: application/json,text/plain,*/*",
        "-H", "Accept-Language: zh-CN,zh;q=0.9",
        "-e", "https://m.prts.wiki/",
        url,
    ]
    out = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if out.returncode != 0:
        raise RuntimeError("curl 失败（%d）：%s" % (out.returncode, out.stderr.decode("utf-8", "replace")[:300]))
    return json.loads(out.stdout.decode("utf-8"))


def http_json(url, tries=3, timeout=30):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (403, 429, 500, 502, 503, 504):
                if e.code == 403:
                    try:
                        return curl_json(url, timeout=timeout)
                    except Exception as ce:
                        last = ce
                time.sleep(1.5 * (attempt + 1))
                continue
            raise
        except Exception as e:
            last = e
            time.sleep(1.0 * (attempt + 1))
    raise last


def fetch_page(title, refresh=False):
    query = {
        "action": "query", "format": "json", "formatversion": "2",
        "prop": "revisions", "rvprop": "ids|timestamp|content", "rvslots": "main",
        "titles": title,
    }
    qs = urllib.parse.urlencode(query)
    try:
        data = http_json(API + "?" + qs)
    except Exception:
        data = http_json(API_FALLBACK + "?" + qs)
    pages = (data.get("query") or {}).get("pages") or []
    if not pages or pages[0].get("missing"):
        raise RuntimeError("PRTS 查不到页面：%s" % title)
    page = pages[0]
    rev = (page.get("revisions") or [{}])[0]
    wikitext = ((rev.get("slots") or {}).get("main") or {}).get("content")
    if not wikitext:
        raise RuntimeError("PRTS 页面没有 wikitext：%s" % title)
    record = {
        "title": page.get("title") or title,
        "pageid": page.get("pageid"),
        "revid": rev.get("revid"),
        "timestamp": rev.get("timestamp"),
        "fetchedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "wikitext": wikitext,
    }
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, "%s.json" % record["pageid"])
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(record, f, ensure_ascii=False, indent=1)
        f.write("\n")
    return record


def load_cache(title):
    if not os.path.isdir(CACHE_DIR):
        raise RuntimeError("没有 source/prts/ 缓存，先联网跑一次")
    if not CACHE_BY_TITLE:
        for name in sorted(os.listdir(CACHE_DIR)):
            if not name.endswith(".json"):
                continue
            path = os.path.join(CACHE_DIR, name)
            try:
                with open(path, encoding="utf-8") as f:
                    rec = json.load(f)
            except Exception:
                continue
            if rec.get("title"):
                CACHE_BY_TITLE[rec["title"]] = path
    path = CACHE_BY_TITLE.get(title)
    if not path:
        raise RuntimeError("缓存里没有「%s」，先联网跑一次" % title)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ------------------------------------------------------------------ 解析
def parse_skills(wikitext):
    out = []
    depth_pat = re.compile(r"\{\{技能(\d*)(?=[\s|}])")
    for m in depth_pat.finditer(wikitext):
        end = F.find_matching(wikitext, m.start())
        if end < 0:
            continue
        tmpl_name_len = 2 + len("技能") + len(m.group(1))
        inner = wikitext[m.start() + tmpl_name_len:end - 2]
        p = F.params(inner)
        name = F.clean(p.get("技能名"))
        if not name:
            continue

        before = wikitext[max(0, m.start() - 80):m.start()]
        hm = SKILL_HEAD_RE.search(before)
        index = int(hm.group(1)) if hm else (len(out) + 1)
        unlock = int(hm.group(2)) if hm else max(0, index - 1)

        rows = {}
        for level in ("4", "7"):
            desc = F.clean(p.get("技能%s描述" % level))
            if not desc:
                continue
            rows[level] = {
                "desc": desc,
                "init": F.clean(p.get("技能%s初始" % level)),
                "cost": F.clean(p.get("技能%s消耗" % level)),
                "dur": F.clean(p.get("技能%s持续" % level)),
            }
        out.append({
            "name": name,
            "recovery": F.clean(p.get("技能类型1")),
            "trigger": F.clean(p.get("技能类型2")),
            "unlock": unlock,
            "note": F.clean(p.get("备注")),
            "rows": rows,
        })
    return out


def parse_modules(wikitext):
    """解析普通干员页的 {{模组}}；只保留有实际效果的专属模组（排除基础证章）。"""
    out = []
    for b in F.blocks(wikitext, "模组"):
        p = F.params(b)
        name = F.clean(p.get("名称"))
        if not name:
            continue
        if F.clean(p.get("基础证章")) == "yes" or F.clean(p.get("类型图标")) == "original":
            continue
        rows = {}
        for level, suffix in (("1", ""), ("3", "3")):
            stats = {}
            for key in ("生命", "攻击", "防御", "法术抗性", "攻击速度", "阻挡数"):
                val = F.clean(p.get(key + suffix))
                if val:
                    stats[key] = val
            trait = F.clean(p.get("特性")) if F.clean(p.get("特性追加")) else ""
            talent = "" if level == "1" else (F.clean(p.get("天赋3")) or F.clean(p.get("天赋2")))
            rows[level] = {"stats": stats, "trait": trait, "talent": talent}
        out.append({
            "name": name,
            "type": F.clean(p.get("类型")),
            "typeIcon": F.clean(p.get("类型图标")),
            "typeColor": F.clean(p.get("类型颜色")),
            "unlockLevel": F.to_int(p.get("解锁等级")),
            "rows": rows,
        })
    return out


def parse_page(record):
    info = F.parse_page(record.get("title") or "", record.get("wikitext") or "")
    skills = parse_skills(record.get("wikitext") or "")
    modules = parse_modules(record.get("wikitext") or "")
    if not skills:
        raise RuntimeError("「%s」没有解析到技能" % record.get("title"))
    for sk in skills:
        if "4" not in sk["rows"] or "7" not in sk["rows"]:
            raise RuntimeError("「%s」的技能「%s」缺少 Rank 4 / Rank 7 描述" % (record.get("title"), sk["name"]))
    for md in modules:
        if "1" not in md["rows"] or "3" not in md["rows"]:
            raise RuntimeError("「%s」的模组「%s」缺少 1 级 / 3 级数据" % (record.get("title"), md["name"]))
    return {
        "prts": {
            "title": record.get("title"),
            "pageId": record.get("pageid"),
            "revid": record.get("revid"),
            "revAt": record.get("timestamp"),
            "url": "https://prts.wiki/w/" + urllib.parse.quote((record.get("title") or "").replace(" ", "_")),
            "class": info.get("class") or "",
            "branch": info.get("branch") or "",
            "rarity": info.get("rarity"),
        },
        "skills": skills,
        "modules": modules,
    }


# ------------------------------------------------------------------ 主流程
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="只用 source/prts/ 缓存")
    ap.add_argument("--refresh", action="store_true", help="忽略缓存，全部重新联网抓取")
    ap.add_argument("--only", default="", help="只处理这些干员名，逗号分隔")
    ap.add_argument("--delay", type=float, default=0.6, help="联网时每次请求后的等待秒数")
    args = ap.parse_args()

    with open(CONFIG, encoding="utf-8") as f:
        cfg = json.load(f)
    wanted = [x.strip() for x in args.only.replace("，", ",").split(",") if x.strip()]
    entries = cfg.get("operators") or []
    if wanted:
        entries = [e for e in entries if e["name"] in wanted]
    if not entries:
        print("没有要处理的干员（检查 data/operator_skill_pages.json 或 --only）")
        return 1

    out_ops = {}
    failed = []
    for i, e in enumerate(entries):
        title = e.get("prtsTitle") or e["name"]
        print("抓取「%s」→ PRTS「%s」…" % (e["name"], title))
        try:
            rec = None
            from_cache = False
            if args.offline or not args.refresh:
                try:
                    rec = load_cache(title)
                    from_cache = True
                except Exception:
                    if args.offline:
                        raise
            if rec is None:
                rec = fetch_page(title)
            if not from_cache and not args.offline and i < len(entries) - 1:
                time.sleep(max(0.0, args.delay))
            parsed = parse_page(rec)
        except Exception as ex:
            failed.append((e["name"], title, str(ex)))
            print("  ! %s" % ex)
            if not args.offline and i < len(entries) - 1:
                time.sleep(max(0.0, args.delay))
            continue
        out_ops[e["name"]] = parsed
        print("  ok：%s / %s / %s / %d 个技能 / %d 个模组（%s）" % (
            parsed["prts"].get("class"), parsed["prts"].get("branch"),
            ("%d★" % parsed["prts"]["rarity"]) if parsed["prts"].get("rarity") else "?★",
            len(parsed["skills"]), len(parsed["modules"]),
            "、".join("%s(Rank4/Rank7)" % s["name"] for s in parsed["skills"])))

    payload = {
        "meta": {
            "season": cfg.get("season"),
            "source": cfg.get("source") or "PRTS wiki",
            "license": cfg.get("license") or "CC BY-NC-SA",
            "fetchedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
            "rule": cfg.get("rule", ""),
            "moduleRule": cfg.get("moduleRule", ""),
            "levels": cfg.get("levels") or {},
        },
        "operators": out_ops,
    }
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("")
    print("已写出 %s（%d 名干员）" % (os.path.relpath(OUT, ROOT), len(out_ops)))
    if failed:
        print("失败 %d 名：%s" % (len(failed), "、".join("%s(%s)" % (n, t) for n, t, _ in failed)))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
