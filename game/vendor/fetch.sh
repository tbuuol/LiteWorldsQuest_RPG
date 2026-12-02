#!/bin/sh
# The engine, pinned: fetches the exact npm tarballs, checks their sha512 and unpacks them into
# game/vendor/node_modules (not in git). Run inside the build chroot. esbuild finds them through NODE_PATH.
set -e
cd "$(dirname "$0")"
get() {  # name version sha512(base64) [scope folder]
  name=$1; ver=$2; sum=$3
  base=${name##*/}
  dir=node_modules/$name
  [ -f "$dir/.lwq-$ver" ] && return 0
  tmp=$(mktemp -d)
  curl -sSfL -m 600 -o "$tmp/p.tgz" "https://registry.npmjs.org/$name/-/$base-$ver.tgz"
  have=$(openssl dgst -sha512 -binary "$tmp/p.tgz" | base64 | tr -d '\n')
  [ "$have" = "$sum" ] || { echo "$name $ver: checksum does not match" >&2; rm -rf "$tmp"; exit 1; }
  rm -rf "$dir"; mkdir -p "$dir"
  tar -xzf "$tmp/p.tgz" -C "$dir" --strip-components=1
  touch "$dir/.lwq-$ver"; rm -rf "$tmp"
  echo "$name $ver ok"
}
get @babylonjs/core 9.38.1 "IMzIzPi2MgDmj673WZTEyXIN7M4Q/m5A/+A1w9ls68bUDa3Julj834ceaalw56J5xC+/p31bjQJAb7JtzxHL2g=="
get @babylonjs/loaders 9.38.1 "FukCHigF+/9xIQdh91jUejcqp4G4MaFRVD8G4tsh3EjLIb2iZmdY0+9Id8G9GJ+3Zs9MlPLGg9oH+1P+DQEjdQ=="
get @babylonjs/ktx2decoder 9.38.1 "xu4gsU6rCvEJYDM/Aoe7xj28mdvTVC+sd+FfxKj+CWATXtUo8LLdP7ef9RNU4Q5URtPdQba1ckyhe564Y5iX8g=="
get babylonjs-gltf2interface 9.38.1 "IDUfOcByzysakmNRQE4FohtSLDxmf3aqdayfW7NL6++qkq5skivUVw4/Nms+ZQxP+4dNy5AQFFHMmlrsYiMj3Q=="
get meshoptimizer 1.3.0 "2oZqMAcEEiCtXWUjIGtZ71oPx1B0ZxYGTqIKsXB1wzWFhleNsCFxQuUJzgCV706bRcwPWtMGf1odmQvAcqKkIw=="
