# -*- coding: utf-8 -*-
"""
从 PRTS wiki 抓取「干员技能」图标，统一裁成方形 WebP。

技能图标在 PRTS 上的命名规则固定为「文件:技能_<技能名>.png」，
文件直链的哈希目录由文件名的 MD5 决定（MediaWiki 规则），
所以不必逐页查 imageinfo，直接算 URL 即可下载。

用法（用带 Pillow 的 Python，见 开发说明.md）：
    python tools/prepare_skill_icons.py            # 增量：命中缓存的不重下
    python tools/prepare_skill_icons.py --force    # 全部重下
    python tools/prepare_skill_icons.py --only 挠伤,黄昏

产物：
    build/skill-icon-cache/<slug>.png       原始 PNG（重复运行不再下载）
    web/assets/skills/<slug>-<size>.webp    小图（详情技能条）/ 大图
    data/skill_icons.json                   清单（build_web_data.py 读取后写进 data.json）
    build/skill_icon_report.md              成功/缺失/失败清单与体积

版权：图标为游戏内美术，版权归鹰角网络所有；仅作非商业的玩家查询用途，
下载到本地随包发布，不热链 PRTS。
"""
import sys, os, re, json, time, argparse, hashlib, subprocess, shutil
import urllib.parse
import urllib.request
import urllib.error

try:
    from PIL import Image, ImageOps
except ImportError:
    print("缺少 Pillow。请用工作区自带的 Python 运行，或先 pip install Pillow。")
    sys.exit(1)

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILLS = os.path.join(ROOT, "data", "operator_skills.json")
SPECIALS = os.path.join(ROOT, "data", "special_operators.json")
CACHE_DIR = os.path.join(ROOT, "build", "skill-icon-cache")
OUT_DIR = os.path.join(ROOT, "web", "assets", "skills")
MANIFEST = os.path.join(ROOT, "data", "skill_icons.json")
REPORT = os.path.join(ROOT, "build", "skill_icon_report.md")

SIZES = (48, 96)
QUALITY = {48: 84, 96: 90}
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
HEADERS = {
    "User-Agent": UA,
    "Accept": "image/avif,image/webp,image/png,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "Referer": "https://prts.wiki/",
}


def slug(name):
    return "sk-" + hashlib.md5(name.encode("utf-8")).hexdigest()[:8]


def skill_file(name):
    return "技能_%s.png" % name


def media_url(name):
    fn = skill_file(name)
    h = hashlib.md5(fn.encode("utf-8")).hexdigest()
    return "https://media.prts.wiki/%s/%s/%s" % (h[0], h[:2], urllib.parse.quote(fn))


def curl_get(url, out, timeout=35):
    exe = shutil.which("curl") or shutil.which("curl.exe")
    if not exe:
        raise RuntimeError("urllib 被拒绝，且系统里没有 curl")
    cmd = [
        exe, "-sS", "-L", "--max-time", str(timeout), "-A", UA,
        "-e", "https://prts.wiki/", "-o", out, url,
    ]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if r.returncode != 0:
        raise RuntimeError("curl 失败（%d）：%s" % (r.returncode, r.stderr.decode("utf-8", "replace")[:200]))


def download(url, out, tries=3, timeout=35):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read()
            with open(out, "wb") as f:
                f.write(data)
            return
        except urllib.error.HTTPError as e:
            last = e
            if e.code == 403:
                try:
                    curl_get(url, out, timeout=timeout)
                    return
                except Exception as ce:
                    last = ce
            if e.code in (404, 410):
                raise
            time.sleep(1.2 * (attempt + 1))
        except Exception as e:
            last = e
            time.sleep(1.0 * (attempt + 1))
    raise last


def square_image(im, size):
    """技能图标本身就是方形全出血图；这里只做等比缩放 + 透明居中。"""
    im = im.convert("RGBA")
    w, h = im.size
    scale = min(size / float(w), size / float(h))
    nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
    art = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(art, ((size - nw) // 2, (size - nh) // 2), art)
    return canvas


def collect_skill_names():
    with open(SKILLS, encoding="utf-8") as f:
        doc = json.load(f)
    names = []
    for rec in (doc.get("operators") or {}).values():
        for sk in (rec.get("skills") or []):
            n = (sk.get("name") or "").strip()
            if n and n not in names:
                names.append(n)
    # 特殊干员的技能仍按原来的 PRTS 档案平铺显示，但同样配图标。
    if os.path.exists(SPECIALS):
        try:
            with open(SPECIALS, encoding="utf-8") as f:
                sp = json.load(f)
            for rec in (sp.get("operators") or {}).values():
                for sk in (((rec.get("prts") or {}).get("skills")) or []):
                    n = (sk.get("name") or "").strip()
                    if n and n not in names:
                        names.append(n)
        except Exception as e:
            print("读取特殊干员技能失败：%s" % e)
    return doc, names


def process(raw_path, name):
    im = Image.open(raw_path)
    base = slug(name)
    out = {}
    for size in SIZES:
        path = os.path.join(OUT_DIR, "%s-%d.webp" % (base, size))
        square_image(im, size).save(path, "WEBP", quality=QUALITY.get(size, 88), method=6)
        out[size] = path
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true", help="只用本地缓存，不联网")
    ap.add_argument("--force", action="store_true", help="忽略缓存，全部重下")
    ap.add_argument("--only", default="", help="只处理这些技能名，逗号分隔")
    ap.add_argument("--delay", type=float, default=0.4, help="联网时每次请求后的等待秒数")
    args = ap.parse_args()

    doc, names = collect_skill_names()
    wanted = [x.strip() for x in args.only.replace("，", ",").split(",") if x.strip()]
    if wanted:
        names = [n for n in names if n in wanted]

    os.makedirs(CACHE_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    started = time.time()
    skills = {}
    missing, failed = [], []
    bytes_total = [0, 0]

    for i, name in enumerate(names):
        base = slug(name)
        raw = os.path.join(CACHE_DIR, base + ".png")
        url = media_url(name)
        ok = os.path.exists(raw) and os.path.getsize(raw) > 0 and not args.force
        if not ok and not args.offline:
            print("下载技能图标「%s」…" % name)
            try:
                download(url, raw)
            except Exception as e:
                if "404" in str(e) or "410" in str(e):
                    missing.append(name)
                else:
                    failed.append((name, str(e)))
                print("  ! %s" % e)
                continue
            if i < len(names) - 1:
                time.sleep(max(0.0, args.delay))
        if not os.path.exists(raw) or os.path.getsize(raw) == 0:
            missing.append(name)
            print("  ! 缓存里没有「%s」，跳过" % name)
            continue

        out = process(raw, name)
        for si, size in enumerate(SIZES):
            bytes_total[si] += os.path.getsize(out[size])
        skills[name] = {
            "list": "assets/skills/" + os.path.basename(out[SIZES[0]]),
            "full": "assets/skills/" + os.path.basename(out[SIZES[1]]),
            "file": skill_file(name),
            "sourcePage": "https://prts.wiki/w/" + urllib.parse.quote("文件:" + skill_file(name)),
            "sourceUrl": url,
            "fetchedAt": time.strftime("%Y-%m-%d"),
        }
        print("  ok %s → %s / %s" % (name, skills[name]["list"], skills[name]["full"]))

    payload = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "season": "卫戍协议·规程",
        "source": "prts",
        "license": "official-art",
        "skills": skills,
    }
    with open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
        f.write("\n")

    lines = ["# 技能图标抓取报告\n"]
    lines.append("- 时间：%s" % payload["generatedAt"])
    lines.append("- 来源：PRTS wiki（文件:技能_<技能名>.png）")
    lines.append("- 目标：%d 个技能，成功 **%d**，缺失 %d，失败 %d" % (
        len(names), len(skills), len(missing), len(failed)))
    lines.append("- 体积：小图 %.0f KB / 大图 %.0f KB" % (
        bytes_total[0] / 1024.0, bytes_total[1] / 1024.0))
    lines.append("- 耗时：%.1f 秒" % (time.time() - started))
    lines.append("")
    if missing:
        lines.append("## 缺失（PRTS 无该文件，前端回退色块首字）\n")
        for n in missing:
            lines.append("- %s" % n)
        lines.append("")
    if failed:
        lines.append("## 失败\n")
        for n, e in failed:
            lines.append("- %s：%s" % (n, e))
        lines.append("")
    with open(REPORT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("")
    print("已写出 %s（%d 个技能图标）" % (os.path.relpath(MANIFEST, ROOT), len(skills)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
