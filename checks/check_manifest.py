#!/usr/bin/env python3
"""RULES.md §5 "Files": every shipped file is named by its sha256, is at most 32 MB, and is in manifest.json.
Checks dist/lwq2 (or the folder given). Passes when nothing was baked yet."""
import hashlib, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist/lwq2"
LIMIT = 32 * 1024 * 1024
man = DIST / "manifest.json"
if not man.is_file():
    print("nothing baked yet")
    sys.exit(0)
errors = []
files = json.loads(man.read_text()).get("files", {})
named = set()
for name, e in sorted(files.items()):
    h, size = e.get("hash", ""), e.get("size")
    ext = Path(name).suffix
    f = DIST / "a" / (h + ext)
    named.add(f.name)
    if not f.is_file():
        errors.append(f"{name}: file a/{f.name} is missing")
        continue
    data = f.read_bytes()
    if hashlib.sha256(data).hexdigest() != h:
        errors.append(f"{name}: a/{f.name} is not named by its sha256")
    if len(data) != size:
        errors.append(f"{name}: size is {len(data)}, the manifest says {size}")
    if len(data) > LIMIT:
        errors.append(f"{name}: {len(data)} bytes, over 32 MB")
for f in sorted((DIST / "a").iterdir()) if (DIST / "a").is_dir() else []:
    if f.name not in named:
        errors.append(f"a/{f.name}: not in the manifest")
if errors:
    print("\n".join(errors))
    sys.exit(1)
print(f"{len(files)} file(s) match the manifest")
