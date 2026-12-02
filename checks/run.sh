#!/bin/sh
# All checks of docs/neubau/RULES.md §7. Run inside the build chroot, from anywhere:
#   /state/build/enter.sh sh /root/LiteWorldsQuest_RPG/checks/run.sh
cd "$(dirname "$0")/.." || exit 2
bad=0
run() {
  name=$1; shift
  if out=$("$@" 2>&1); then echo "ok    $name  ${out##*
}"; else echo "FAIL  $name"; echo "$out" | sed 's/^/      /'; bad=1; fi
}
run js       sh checks/check_js.sh
run modules  python3 checks/check_modules.py
run assets   python3 checks/check_assets.py
run manifest python3 checks/check_manifest.py
[ $bad = 0 ] && echo "all checks passed" || echo "CHECKS FAILED"
exit $bad
