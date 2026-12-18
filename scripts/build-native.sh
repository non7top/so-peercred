#!/bin/sh
# Compile native/so_peercred.c into prebuilds/<tag>/so_peercred.node, where
# <tag> is os-arch, plus -musl on a musl system. Needs a C compiler and the
# headers shipped with Node.js (<node>/include/node). Override with CC and
# NODE_INCLUDE. With --local the output goes to build/ instead, which the
# loader tries last: that is the source fallback when no prebuild fits.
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

os=$(uname -s)
case "$os" in
  Linux)
    arch=$(uname -m)
    case "$arch" in
      x86_64) arch=x64 ;;
      aarch64|arm64) arch=arm64 ;;
      *) echo "unsupported arch $arch" >&2; exit 1 ;;
    esac
    tag="linux-$arch"
    if [ -e /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl; then
      tag="$tag-musl"
    fi
    set -- -shared -fPIC -fvisibility=hidden -D_FORTIFY_SOURCE=2 \
      -fstack-protector-strong -Wl,-z,relro,-z,now
    ;;
  Darwin)
    tag=darwin
    set -- -shared -fPIC -fvisibility=hidden -undefined dynamic_lookup \
      -mmacosx-version-min=11.0 -arch arm64 -arch x86_64
    ;;
  *)
    echo "unsupported OS $os" >&2
    exit 1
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
echo "built $out"
