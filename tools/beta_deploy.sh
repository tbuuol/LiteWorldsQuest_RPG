#!/bin/sh
# usage: tools/beta_deploy.sh [name]        (on the box that serves the beta; plain sh, no other tools needed)
# Puts the client and the content of this worktree where the beta is served from, after two checks:
#   1. the size budget: all that is delivered (client/ and content/core/) must fit SIZE_MB of client/src/budget.js
#   2. the code builds (esbuild in the build chroot, where there is one)
# client/dev (working aids) is not delivered. Only files that differ are copied; what they replace is kept in a folder of its own first. Nothing is deleted:
# files that are served but no longer in the worktree are only counted.
# Last it writes manifest.json beside client/ and content/: the list of what is delivered, with hashes.
# The house walks on content/core/world and places: if those differ from the house's copy, the script says so
# (putting them there and restarting the house is a deliberate step of its own).
set -eu
R=$(cd "$(dirname "$0")/.." && pwd)
WWW=${LWQ_BETA_WWW:-/state/web/sites/arcade.liteworlds.quest/lwq-beta}
HOUSE=${LWQ_HOUSE_CONTENT:-/state/lwq/content}
BAK=${LWQ_BETA_BAK:-/state/log}/lwq-beta-bak-$(date +%m%d-%H%M)${1:+-$1}
ENTER=${LWQ_CHROOT_ENTER:-/state/build/enter.sh}
CHROOT=${LWQ_CHROOT:-/state/build/alpine}

limit=$(sed -n 's/^export const SIZE_MB = \([0-9.]*\);.*/\1/p' "$R/client/src/budget.js")
[ -n "$limit" ] || { echo "no SIZE_MB in client/src/budget.js"; exit 1; }
size() { find "$@" -type f -exec cat {} + | wc -c; }
total=$(size "$R/client/index.html" "$R/client/src" "$R/client/vendor" "$R/content/core")
echo "size: $(awk "BEGIN{printf \"%.1f\", $total/1048576}") MB of $limit MB"
for d in client/src client/vendor content/core/assets content/core/people content/core/world content/core/flora content/core/places content/core/sky; do
  [ -d "$R/$d" ] && echo "  $(awk "BEGIN{printf \"%6.1f\", $(size "$R/$d")/1048576}") MB  $d"
done
if [ "$(awk "BEGIN{print ($total > $limit*1048576) ? 1 : 0}")" = 1 ]; then echo "OVER THE SIZE BUDGET: nothing deployed"; exit 1; fi

if [ -x "$ENTER" ] && [ "${R#$CHROOT}" != "$R" ]; then
  in=${R#$CHROOT}
  "$ENTER" sh -c "cd $in/client && esbuild src/main.js --bundle --format=esm --alias:three=./vendor/three/three.module.js --alias:three/addons=./vendor/three/addons --outfile=/tmp/lwq-deploy-check.js --log-level=error" \
    || { echo "THE CODE DOES NOT BUILD: nothing deployed"; exit 1; }
  echo "build: ok"
else
  echo "build: not checked (no build chroot here)"
fi

n=0
cd "$R"
for f in $(find client/index.html client/src client/vendor content/core -type f); do
  cmp -s "$f" "$WWW/$f" && continue
  if [ -f "$WWW/$f" ]; then mkdir -p "$BAK/$(dirname "$f")"; cp -p "$WWW/$f" "$BAK/$f"; fi
  mkdir -p "$WWW/$(dirname "$f")"; cp "$f" "$WWW/$f"; chmod a+r "$WWW/$f"; n=$((n + 1)); echo "  put $f"
done
# the manifest: every delivered file with its hash and size, and one hash over all of the client (the list a
# launcher and the inscription go by: what changed, is a file whole)
files=$(find client/index.html client/src client/vendor content/core -type f | sort)
sums=$(for f in $files; do echo "$(sha256sum < "$f" | cut -c1-64) $(wc -c < "$f") $f"; done)
code=$(echo "$sums" | grep ' client/' | sha256sum | cut -c1-64)
{ printf '{"client":"%s","files":{\n' "$code"; echo "$sums" | awk '{printf "%s\"%s\":[\"%s\",%s]", (NR>1?",\n":""), $3, $1, $2}'; printf '\n}}\n'; } > "$WWW/manifest.json.new"
chmod a+r "$WWW/manifest.json.new"; mv "$WWW/manifest.json.new" "$WWW/manifest.json"
echo "manifest: $(echo "$sums" | wc -l) files, client $(echo "$code" | cut -c1-12)"
gone=0
for f in $(cd "$WWW" && find client content/core -type f); do [ -f "$f" ] || gone=$((gone + 1)); done
echo "deployed: $n files${BAK:+ (what they replaced: $BAK)}; served but not in the worktree: $gone"
for d in world places; do
  [ -d "$HOUSE/core/$d" ] && ! diff -rq "content/core/$d" "$HOUSE/core/$d" >/dev/null 2>&1 && echo "NOTE: content/core/$d differs from the house's copy ($HOUSE/core/$d)"
done
exit 0
