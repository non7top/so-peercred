ARG NODE_VERSION=22
ARG BASE=glibc

FROM node:${NODE_VERSION}-slim AS glibc
RUN rm -rf /var/lib/apt/lists/* \
 && apt-get update \
 && apt-get install -y --no-install-recommends gcc libc6-dev \
 && rm -rf /var/lib/apt/lists/*

# Cross compilers for every Linux prebuild, run on an x86-64 host.
FROM glibc AS cross
RUN rm -rf /var/lib/apt/lists/* \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      gcc-aarch64-linux-gnu gcc-arm-linux-gnueabihf gcc-powerpc64le-linux-gnu \
      gcc-s390x-linux-gnu gcc-riscv64-linux-gnu gcc-i686-linux-gnu \
      libc6-dev-arm64-cross libc6-dev-armhf-cross libc6-dev-ppc64el-cross \
      libc6-dev-s390x-cross libc6-dev-riscv64-cross libc6-dev-i386-cross \
 && rm -rf /var/lib/apt/lists/*

# No compiler: runs the tests against a binary built elsewhere.
FROM node:${NODE_VERSION}-alpine AS musl

FROM ${BASE} AS dev

LABEL local.repo="non7top/so-peercred" \
      local.purpose="build and test the so-peercred npm package" \
      local.lifecycle="disposable"

# Dependencies live at /node_modules, outside the bind-mounted /app, so the
# mount never hides them. Node and tsc resolve them by walking up from /app.
ENV HOME=/tmp \
    PATH=/node_modules/.bin:$PATH \
    npm_config_update_notifier=false
COPY package.json package-lock.json /
RUN npm ci && rm -rf /tmp/.npm

WORKDIR /app
