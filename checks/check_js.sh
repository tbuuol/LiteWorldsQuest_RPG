#!/bin/sh
# Syntax and imports: esbuild bundles the core entry and every module (node crashes in the chroot, esbuild does not).
set -e
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
export NODE_PATH="$PWD/game/vendor/node_modules"
n=0
for f in game/core/main.js game/modules/*/index.js; do
  [ -f "$f" ] || continue
  esbuild "$f" --bundle --format=esm --log-level=warning --outfile="$out/$n.js" >/dev/null
  n=$((n+1))
done
echo "$n entries bundle"
