#!/usr/bin/env python3
"""RULES.md §5: every source has asset.json, exactly one hero model, and only allowed licences."""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "sources"
LICENCES = {"own", "CC0-1.0"}
BANNED = re.compile(r"megascans|quixel|\bfab\.com\b", re.I)
errors = []
n = 0
for kind in sorted(p for p in SRC.iterdir() if p.is_dir()) if SRC.is_dir() else []:
    for a in sorted(p for p in kind.iterdir() if p.is_dir()):
        n += 1
        rel = a.relative_to(ROOT)
        heroes = [h.name for h in (a / "hero.blend", a / "hero.py") if h.is_file()]
        if len(heroes) != 1:
            errors.append(f"{rel}: needs exactly one of hero.blend, hero.py (has {heroes or 'none'})")
        extra = [p.name for p in a.glob("*.blend") if p.name != "hero.blend"]
        if extra:
            errors.append(f"{rel}: more than one model source: {extra}")
        f = a / "asset.json"
        if not f.is_file():
            errors.append(f"{rel}: asset.json is missing")
            continue
        try:
            j = json.loads(f.read_text())
        except ValueError as e:
            errors.append(f"{rel}/asset.json: not JSON: {e}")
            continue
        if j.get("name") != a.name:
            errors.append(f'{rel}/asset.json: "name" must be the folder name')
        if not isinstance(j.get("class"), str):
            errors.append(f'{rel}/asset.json: "class" (the budget class) is missing')
        parts = j.get("parts")
        if not isinstance(parts, list) or not parts:
            errors.append(f'{rel}/asset.json: "parts" must list the model and every texture with licence, source, author')
            continue
        for p in parts:
            what = p.get("what", "?") if isinstance(p, dict) else "?"
            if not isinstance(p, dict) or not all(isinstance(p.get(k), str) and p[k] for k in ("what", "licence", "source", "author")):
                errors.append(f'{rel}/asset.json: part "{what}" needs what, licence, source, author')
                continue
            if p["licence"] not in LICENCES:
                errors.append(f'{rel}/asset.json: part "{what}": licence "{p["licence"]}" is not allowed ({sorted(LICENCES)})')
            if BANNED.search(p["source"]):
                errors.append(f'{rel}/asset.json: part "{what}": source is not allowed')
if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"{n} source(s) in order")
