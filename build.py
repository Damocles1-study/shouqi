"""Build 收齐.html with no package manager and no external dependencies."""
from pathlib import Path
import random
import sys

ROOT = Path(__file__).resolve().parent


def source(name, optional=False):
    path = ROOT / name
    if optional and not path.is_file():
        return ""
    return path.read_text(encoding="utf-8").strip()


def washes():
    """Still dry-brush sky and water, seeded for byte-identical packaging."""
    rng = random.Random(579)
    lines = []
    for i in range(150):
        x = rng.randrange(24, 800)
        y = rng.randrange(2, 96)
        color = ("#d6caee", "#adaddb", "#a9ccdc", "#a2b0d4", "#dac5c0")[i%5]
        k = rng.randrange(7, 92)
        lines.append(f'<path d="M{x} {y}q{k//2} -6 {k} -4" stroke="{color}" opacity=".{rng.randrange(5,15):02}" stroke-width="{rng.randrange(1,6)}"/>')
    for i in range(39):
        x, y = rng.randrange(90, 760), rng.randrange(8, 81)
        lines.append(f'<circle cx="{x}" cy="{y}" r="1" fill="#f9dfba" opacity=".{rng.randrange(2,8)}"/>')
    for i in range(171):
        x = rng.randrange(20, 794)
        y = rng.randrange(115, 183)
        color = ("#acbde6", "#c9bfea", "#8ac3bc", "#8da8cc", "#568187")[i%5]
        k = rng.randrange(7, 54)
        lines.append(f'<path d="M{x} {y}q{k//2} 2 {k} 0" stroke="{color}" opacity=".{rng.randrange(9,33):02}" stroke-width="{rng.randrange(1,4)}"/>')
    for i in range(34):
        y = rng.randrange(113, 180)
        x = 498+rng.randrange(-9, 10)-(y-115)//4
        w = rng.randrange(5, 29)+(y-115)//3
        lines.append(f'<path d="M{x} {y}q{w//2} -1 {w} 1" stroke="#ffe4b5" opacity=".{rng.randrange(2,8)}" stroke-width="{rng.randrange(1,4)}"/>')
    return ''.join(lines[:189]), ''.join(lines[189:])


def build():
    page = source("page.html")
    sky, lake = washes()
    css = source("style.css")+"\n"+source("sheet.css", True)+"\n"+source("zip.css")
    js = "\n;\n".join(source(k, k=="sheet.js") for k in ("engine.js", "zip.js", "zip-ui.js", "app.js", "sheet.js"))
    if "</style" in css.lower() or "</script" in js.lower():
        raise ValueError("escape literal closing tags before embedding")
    for marker, text in [("<!--SKY-->",sky),("<!--LAKE-->",lake),("/*STYLE*/",css),("/*SCRIPT*/",js)]:
        if page.count(marker)!=1:
            raise ValueError("invalid marker "+marker)
        page = page.replace(marker,text)
    return (page+"\n").encode("utf-8")


if __name__=="__main__":
    target=ROOT/"收齐.html"
    payload=build()
    if sys.argv[1:]==["--check"]:
        if target.read_bytes()!=payload:
            raise SystemExit("stale 收齐.html")
    elif len(sys.argv)==1:
        target.write_bytes(payload)
    else:
        raise SystemExit("usage: build.py [--check]")
    print("OK",target.name,len(payload),"bytes","with sheet" if source("sheet.js",True) else "text only")
