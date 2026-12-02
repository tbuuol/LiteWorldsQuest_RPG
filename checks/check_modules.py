#!/usr/bin/env python3
"""The borders of RULES.md §2 and §3: the core is seven services, a module imports only itself and core/api.js,
no engine names and no shader code in a module, every module.json is valid."""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CORE, MODS = ROOT / "game/core", ROOT / "game/modules"
SERVICES = ["boot", "assets", "stream", "net", "input", "target", "registry"]
TIERS = ["low", "medium", "high", "ultra"]
BUDGET = ["draws", "tris", "mb"]
KEYS = {"id", "version", "depends", "packs", "wire", "budget"}
IMPORT = re.compile(r"""(?:\bimport\b|\bexport\b)[^'";]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]""")
ENGINE = re.compile(r"@babylonjs|\bBABYLON\b|\bTHREE\b|from\s*['\"]three|getContext\s*\(|navigator\.gpu")
SHADER = re.compile(r"gl_Position|gl_FragColor|gl_FragCoord|#version\s+\d|\bprecision\s+(?:high|medium|low)p\b|"
                    r"ShaderMaterial|ShadersStore|onBeforeCompile|NodeMaterial|MaterialPlugin|@fragment|@vertex|\.wgsl|\.glsl")
errors = []
err = lambda where, what: errors.append(f"{where}: {what}")


def strip_comments(src):
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    return re.sub(r"(?m)(?<![:'\"`])//.*$", "", src)


def check_core():
    allowed = {s + ".js" for s in SERVICES} | {"api.js", "main.js"}
    for p in sorted(CORE.iterdir()):
        if p.is_dir():
            if p.name not in SERVICES:
                err(p.relative_to(ROOT), "folder is not one of the seven services")
        elif p.name not in allowed:
            err(p.relative_to(ROOT), "file is not one of the seven services, api.js or main.js")
    for s in SERVICES:
        if not (CORE / (s + ".js")).is_file():
            err(f"game/core/{s}.js", "service is missing")


def check_json(mod, ids):
    f = mod / "module.json"
    rel = f.relative_to(ROOT)
    if not f.is_file():
        return err(mod.relative_to(ROOT), "module.json is missing")
    try:
        m = json.loads(f.read_text())
    except ValueError as e:
        return err(rel, f"not JSON: {e}")
    if set(m) != KEYS:
        err(rel, f"keys must be exactly {sorted(KEYS)}; missing {sorted(KEYS - set(m))}, extra {sorted(set(m) - KEYS)}")
    if m.get("id") != mod.name:
        err(rel, f'"id" must be the folder name "{mod.name}"')
    if not (isinstance(m.get("version"), int) and m["version"] >= 1):
        err(rel, '"version" must be a whole number from 1')
    for k in ("depends", "packs", "wire"):
        v = m.get(k)
        if not (isinstance(v, list) and all(isinstance(x, str) for x in v)):
            err(rel, f'"{k}" must be a list of names')
    for d in m.get("depends") or []:
        if d not in ids:
            err(rel, f'depends on "{d}", which is not a module')
        if d == mod.name:
            err(rel, "depends on itself")
    b = m.get("budget")
    if not isinstance(b, dict) or sorted(b) != sorted(TIERS):
        return err(rel, f'"budget" must have exactly the tiers {TIERS}')
    for t in TIERS:
        row = b[t]
        if not isinstance(row, dict) or sorted(row) != sorted(BUDGET) or \
                not all(isinstance(row[k], (int, float)) and not isinstance(row[k], bool) and row[k] >= 0 for k in BUDGET):
            err(rel, f'budget "{t}" must be {{"draws", "tris", "mb"}} with numbers from 0')


def check_code(mod):
    if not (mod / "index.js").is_file():
        err(mod.relative_to(ROOT), "index.js is missing")
    api = (CORE / "api.js").resolve()
    for f in sorted(mod.rglob("*")):
        if f.suffix in (".glsl", ".wgsl", ".vert", ".frag", ".fx"):
            err(f.relative_to(ROOT), "shader file in a module")
        if f.suffix not in (".js", ".mjs"):
            continue
        rel = f.relative_to(ROOT)
        src = strip_comments(f.read_text())
        for m in IMPORT.finditer(src):
            spec = next(g for g in m.groups() if g)
            if not spec.startswith("."):
                err(rel, f'imports "{spec}": a module imports only its own files and core/api.js')
                continue
            to = (f.parent / spec).resolve()
            if to != api and mod.resolve() not in to.parents:
                err(rel, f'imports "{spec}": outside the module and not core/api.js')
        for rx, what in ((ENGINE, "engine name"), (SHADER, "shader code")):
            hit = rx.search(src)
            if hit:
                err(rel, f'{what} in a module: "{hit.group(0)}"')


def check_cycles(mods):
    deps = {}
    for mod in mods:
        try:
            deps[mod.name] = [d for d in json.loads((mod / "module.json").read_text()).get("depends", []) if isinstance(d, str)]
        except (OSError, ValueError):
            deps[mod.name] = []
    state = {}

    def walk(n, path):
        if state.get(n) == 2 or n not in deps:
            return
        if state.get(n) == 1:
            return err("game/modules", "depends in a circle: " + " -> ".join(path + [n]))
        state[n] = 1
        for d in deps[n]:
            walk(d, path + [n])
        state[n] = 2

    for n in deps:
        walk(n, [])


check_core()
mods = sorted(p for p in MODS.iterdir() if p.is_dir()) if MODS.is_dir() else []
ids = {p.name for p in mods}
for mod in mods:
    if not re.fullmatch(r"_?[a-z][a-z0-9-]*", mod.name):
        err(mod.relative_to(ROOT), "module names are lower case letters, digits and -")
    check_json(mod, ids)
    check_code(mod)
check_cycles(mods)
if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"7 services, {len(mods)} module(s) inside the borders")
