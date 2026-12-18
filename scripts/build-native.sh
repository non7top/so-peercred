#!/bin/sh
# Compile native/so_peercred.c into prebuilds/<tag>/so_peercred.node, where
# <tag> is os-arch in Node's naming (linux-x64, linux-arm64, ...), or just
# "darwin" for the universal macOS binary. Needs a C compiler and the headers
# shipped with Node.js (<node>/include/node).
#
# CC              compiler (default cc); set it with PREBUILD_TAG to cross-compile
# PREBUILD_TAG    output tag, instead of the one detected from this machine
# NODE_INCLUDE    directory holding node_api.h
# --local         write build/so_peercred.node instead, which the loader tries
#                 last: the source fallback for a platform without a prebuild
#
# On Linux the binary is linked against no libc. Its few libc calls resolve
# from the host process when it loads, so one file serves glibc and musl.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
local_build=${SO_PEERCRED_LOCAL:-}
[ "${1:-}" = "--local" ] && local_build=1
cc=${CC:-cc}
include=${NODE_INCLUDE:-$(node -p "require('path').resolve(process.execPath, '..', '..', 'include', 'node')")}

if [ ! -f "$include/node_api.h" ]; then
  echo "node_api.h not found in $include (set NODE_INCLUDE)" >&2
  exit 1
fi

tag=${PREBUILD_TAG:-}
os=$(uname -s)
case "$os" in
  Darwin)
    [ -n "$tag" ] || tag=darwin
    set -- -shared -fPIC -fvisibility=hidden -undefined dynamic_lookup \
      -mmacosx-version-min=11.0 -arch arm64 -arch x86_64
    ;;
  *)
    if [ -z "$tag" ]; then
      case "$os" in
        Linux) plat=linux ;;
        *) plat=$(printf '%s' "$os" | tr '[:upper:]' '[:lower:]') ;;
      esac
      case "$(uname -m)" in
        x86_64|amd64) arch=x64 ;;
        aarch64|arm64) arch=arm64 ;;
        armv7l|armv8l|arm) arch=arm ;;
        ppc64le|ppc64) arch=ppc64 ;;
        s390x) arch=s390x ;;
        riscv64) arch=riscv64 ;;
        i386|i486|i586|i686) arch=ia32 ;;
        loongarch64) arch=loong64 ;;
        *) echo "unsupported arch $(uname -m)" >&2; exit 1 ;;
      esac
      tag="$plat-$arch"
    fi
    set -- -shared -fPIC -fvisibility=hidden -fno-stack-protector \
      -nodefaultlibs -Wl,-z,relro,-z,now
    ;;
esac

if [ "$local_build" = 1 ]; then
  out="$root/build/so_peercred.node"
else
  out="$root/prebuilds/$tag/so_peercred.node"
fi
mkdir -p "$(dirname "$out")"

"$cc" "$@" -O2 -Wall -Wextra -Werror -std=gnu99 -I"$include" \
  "$root/native/so_peercred.c" -o "$out"

if [ "$os" = Linux ] && command -v readelf >/dev/null 2>&1; then
  if readelf -d "$out" | grep -q '(NEEDED)'; then
    echo "$out links a shared library, so it would load on one libc only" >&2
    exit 1
  fi
fi
echo "built $out"
