#!/bin/sh
# The bake's tools, installed into the build chroot (Alpine). Run once, inside the chroot:
#   /state/build/enter.sh sh /root/LiteWorldsQuest_RPG/bake/install_tools.sh
# - basisu   KTX2 textures (ETC1S for colour, UASTC for normals and ORM)
# - gltfpack LOD simplification and meshopt compression (built from the meshoptimizer source, pinned below)
# Blender, python3, esbuild and cargo are in the chroot already.
set -e
MESHOPT=${MESHOPT:-v1.3}
apk add --no-cache basisu cmake g++ make git >/dev/null
if ! command -v gltfpack >/dev/null || [ "$(gltfpack -v 2>/dev/null | head -1)" != "gltfpack ${MESHOPT#v}" ]; then
  d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
  git clone -q --depth 1 --branch "$MESHOPT" https://github.com/zeux/meshoptimizer "$d/src"
  cmake -S "$d/src" -B "$d/build" -DCMAKE_BUILD_TYPE=Release -DMESHOPT_BUILD_GLTFPACK=ON >/dev/null
  cmake --build "$d/build" --target gltfpack -j"$(nproc)" >/dev/null
  install -m 755 "$d/build/gltfpack" /usr/local/bin/gltfpack
fi
echo "basisu:   $(basisu -version 2>&1 | head -1)"
echo "gltfpack: $(gltfpack -v 2>&1 | head -1)"
echo "blender:  $(blender --version 2>/dev/null | head -1)"
