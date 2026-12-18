#!/bin/sh
# Build every Linux prebuild from one x86-64 Debian container with the distro
# cross compilers. The addon needs only the Node-API headers, which do not
# depend on the CPU, so no emulation is involved. Each binary is then checked
# for the right ELF machine by scripts/check-prebuilds.mjs.
set -eu

here=$(cd "$(dirname "$0")" && pwd)

build() {
  tag=$1
  cc=$2
  CC="$cc" PREBUILD_TAG="$tag" sh "$here/build-native.sh"
}

build linux-x64 x86_64-linux-gnu-gcc
build linux-arm64 aarch64-linux-gnu-gcc
build linux-arm arm-linux-gnueabihf-gcc
build linux-ppc64 powerpc64le-linux-gnu-gcc
build linux-s390x s390x-linux-gnu-gcc
build linux-riscv64 riscv64-linux-gnu-gcc
build linux-ia32 i686-linux-gnu-gcc

node "$here/check-prebuilds.mjs" "$here/../prebuilds"
