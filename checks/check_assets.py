#!/usr/bin/env python3
"""RULES.md §5: every source has asset.json, exactly one hero model, and only allowed licences; every texture set
(sources/_tex/<name>/tex.json) names an allowed licence, its source and author, and every set an asset uses exists."""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "sources"
LICENCES = {"own", "CC0-1.0"}
BANNED = re.compile(r"megascans|quixel|\bfab\.com\b", re.I)
errors = []
n = 0
sets = set()
for t in sorted(p for p in (SRC / "_tex").iterdir() if p.is_dir()) if (SRC / "_tex").is_dir() else []:
    rel = t.relative_to(ROOT); sets.add(t.name)
    try:
        j = json.loads((t / "tex.json").read_text())
    except (OSError, ValueError) as e:
        errors.append(f"{rel}/tex.json: missing or not JSON: {e}"); continue
    if j.get("name") != t.name: errors.append(f'{rel}/tex.json: "name" must be the folder name')
    if j.get("licence") not in LICENCES: errors.append(f'{rel}/tex.json: licence "{j.get("licence")}" is not allowed ({sorted(LICENCES)})')
    if not all(isinstance(j.get(k), str) and j[k] for k in ("source", "author")): errors.append(f"{rel}/tex.json: needs source and author")
    elif BANNED.search(j["source"]): errors.append(f"{rel}/tex.json: source is not allowed")
for kind in sorted(p for p in SRC.iterdir() if p.is_dir() and not p.name.startswith("_")) if SRC.is_dir() else []:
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
        for t in j.get("textures", []):
            if t not in sets: errors.append(f'{rel}/asset.json: texture set "{t}" is not in sources/_tex')
            elif not any(isinstance(q, dict) and q.get("what") == t for q in j.get("parts") or []):
                errors.append(f'{rel}/asset.json: texture set "{t}" is not listed under "parts" with its licence')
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
print(f"{n} source(s), {len(sets)} texture set(s) in order")
