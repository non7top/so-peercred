#!/bin/sh
# Fails unless the packed tarball in the given directory holds what should
# ship: the compiled library, the ESM wrapper, the addon source and prebuilt
# binaries, never TypeScript sources or tests. Set REQUIRED_PREBUILDS to a
# space-separated list of prebuild directories that must be present.
set -eu

repo=$(cd "$(dirname "$0")/.." && pwd)
dir="${1:?usage: check-package.sh <dir containing the .tgz>}"
required_prebuilds="${REQUIRED_PREBUILDS:-}"

count=0
for tarball in "$dir"/*.tgz; do
  [ -e "$tarball" ] || continue
  count=$((count + 1))
  listing=$(tar -tzf "$tarball")

  for required in package/package.json package/README.md package/LICENSE package/NOTICE \
    package/dist/src/index.js package/dist/src/index.d.ts \
    package/dist/src/native.js package/esm/index.mjs \
    package/native/so_peercred.c package/scripts/build-native.sh; do
    if ! printf '%s\n' "$listing" | grep -qx "$required"; then
      echo "missing from $tarball: $required" >&2
      exit 1
    fi
  done

  if ! printf '%s\n' "$listing" | grep -Eq '^package/prebuilds/[^/]+/so_peercred\.node$'; then
    echo "$tarball holds no prebuilt binary" >&2
    exit 1
  fi
  for tag in $required_prebuilds; do
    if ! printf '%s\n' "$listing" | grep -qx "package/prebuilds/$tag/so_peercred.node"; then
      echo "missing prebuild from $tarball: $tag" >&2
      exit 1
    fi
  done

  if printf '%s\n' "$listing" | grep -E '^package/(src|tests|dist/tests)/'; then
    echo "$tarball ships sources or tests" >&2
    exit 1
  fi

  # npm runs node-gyp rebuild when it finds a binding.gyp, and install scripts
  # are disabled on many hosts: neither may be needed to use the package.
  if printf '%s\n' "$listing" | grep -qx 'package/binding.gyp'; then
    echo "$tarball ships a binding.gyp, which makes npm compile at install" >&2
    exit 1
  fi
  if tar -xzOf "$tarball" package/package.json | grep -Eq '"(preinstall|install|postinstall)"'; then
    echo "$tarball declares an install script" >&2
    exit 1
  fi

  # Install the tarball the way a consumer would and load both entry points.
  abs=$(cd "$(dirname "$tarball")" && pwd)/$(basename "$tarball")
  scratch=$(mktemp -d)
  (
    cd "$scratch"
    npm init -y >/dev/null
    npm install --offline --no-audit --no-fund "$abs" >/dev/null
    node "$repo/scripts/check-prebuilds.mjs" node_modules/so-peercred/prebuilds
    node -e "const m = require('so-peercred'); if (m.isSupported() !== true || m.peerCred(-1) !== null) process.exit(1)"
    node --input-type=module -e "import { isSupported, peerCred } from 'so-peercred'; if (isSupported() !== true || peerCred(-1) !== null) process.exit(1)"
  )
  rm -rf "$scratch"
done

if [ "$count" -eq 0 ]; then
  echo "no .tgz found in $dir" >&2
  exit 1
fi
echo "package contents ok ($count tarball)"
