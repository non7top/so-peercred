# so-peercred

Read the peer credentials (`pid`, `uid`, `gid`) of a connected UNIX domain socket from Node.js, Bun or Deno, without spawning a helper process. The package wraps `SO_PEERCRED` on Linux and `getpeereid` plus `LOCAL_PEERPID` on macOS in a small Node-API addon.

```js
const { peerCred } = require("so-peercred"); // or: import { peerCred } from "so-peercred"

net.createServer((socket) => {
  const cred = peerCred(socket); // { pid, uid, gid } or null
  if (cred === null || cred.uid !== process.getuid()) return socket.destroy();
}).listen("/run/user/1000/app.sock");
```

## Install

```
npm install so-peercred
```

Prebuilt binaries ship inside the package, so there is no install script and no compiler is needed on the host.

| Platform | Binary | Checked how |
|---|---|---|
| Linux x64 | `prebuilds/linux-x64` | run on glibc and musl, Node 22, 24 and 26, Bun, Deno |
| Linux arm64, arm (v7), ppc64le, s390x | `prebuilds/linux-<cpu>` | CI runs the tests under QEMU where not native: glibc and musl, except ppc64le (glibc only) and s390x (musl only), the only images Node publishes |
| Linux riscv64, ia32 | `prebuilds/linux-<cpu>` | built and ELF-header checked only, never run |
| macOS | `prebuilds/darwin` (arm64 and x64 slices) | CI on an arm64 runner; the x64 slice is header-checked only |

The Linux binaries link no libc, so one file per CPU serves both glibc and musl. The binary uses Node-API version 8, so it works on Node.js >= 22 and on Bun and Deno. Prebuilt binaries ship inside the package: no install script, no `binding.gyp`, no compiler needed.

Everything else loads no binary. Windows, the BSDs and illumos are not implemented: every function returns `null`, `isSupported()` is `false`, and the first lookup emits a warning. On a Linux or macOS CPU without a prebuild, `sh scripts/build-native.sh --local` compiles `native/so_peercred.c` into `build/`, which the loader tries last. It needs a C compiler and the Node.js headers.

## API

All functions are synchronous. `target` is a connected `net.Socket` or a raw integer file descriptor.

| Function | Returns |
|---|---|
| `peerCred(target)` | `{ pid: number \| null, uid: number, gid: number }`, or `null` |
| `peerPid(target)` | the pid, or `null` |
| `peerCredOrThrow(target)` | the credentials, or throws `PeerCredError` with `code` `ERR_UNSUPPORTED`, `ERR_NO_FD` or `ERR_NO_PEER` |
| `socketFd(socket)` | the descriptor behind a `net.Socket`, or `null` |
| `isSupported()` | whether a native binary loaded |
| `loadError()` | why none loaded, or `null` |

`peerCred` and `peerPid` never throw. They return `null` when the platform has no binary, the socket is closed or destroyed, the descriptor is not a connected UNIX domain socket (a TCP socket, a listening socket, a file, a bad number), or the system call fails.

When no binary loads, the first `peerCred` or `peerPid` call emits one process warning with code `SO_PEERCRED_NO_BINARY` (silence it with `--no-warnings`, or branch on `isSupported()` first, which stays quiet). A missing binary and "not a UNIX socket" both return `null`; use `loadError()` or `peerCredOrThrow` to tell them apart.

`peerPid` fits a callback slot that wants `(socket) => number | null`, for example `ClaudeWire.peerPidResolver` in [claude-chatter](https://github.com/non7top/claude-chatter-ts):

```js
wire.peerPidResolver = require("so-peercred").peerPid;
```

## What the credentials mean

- The kernel records the process that called `connect()` (or `socketpair()`) when the connection was made. A descriptor later passed to another process does not change it.
- `pid` is `null` when the OS reports none, or on Linux when the peer is outside the caller's PID namespace.
- Inside a user namespace, the kernel translates `uid` and `gid` into the caller's namespace (an unmapped id shows as the overflow id, see `user_namespaces(7)`).
- A pid is not an ownership or lifecycle fence: it can be reused after the peer exits. Compare `uid` (and `gid`) against your own authorization policy; use `pid` to identify or log the peer.

## Prior art

[`@cotal-ai/seat`](https://github.com/Cotal-AI/Cotal/tree/main/packages/seat) (Apache-2.0) ships the same technique inside a larger package: it reads `sock._handle.fd` and calls a prebuilt Node-API `SO_PEERCRED` helper, with no install script and no `binding.gyp`. Its `peerCredentials(socket)` is exported from an ESM-only package that also carries PTY custody, supports Linux x64 and arm64 for this call, and throws on an unsupported platform or a missing binary. `so-peercred` is a standalone package with only this one job, CJS and ESM entry points, `null` on every failure, and a single binary per CPU that loads on glibc and musl. See [NOTICE](NOTICE) for what was taken from reading it.

## Development

Everything runs in throwaway non-root containers with networking off. Do not install Node or a compiler on the host.

```
make test        # glibc: compile the addon, tsc, node --test
make test-musl   # the same binary on Alpine (musl)
make test-bun    # the CJS and ESM smoke scripts under Bun
make test-deno   # the ESM smoke script under Deno
make cross       # every Linux prebuild, cross-compiled, then an ELF check
make test-emu EMU_PLATFORM=linux/s390x   # tests on another CPU under QEMU
make package     # npm pack plus the tarball check
```

`NODE_VERSION` picks the Node major (default 22). Contributor and release process is in [AGENTS.md](AGENTS.md).

## License

MIT, see [LICENSE](LICENSE). [NOTICE](NOTICE) credits `@cotal-ai/seat` (Apache-2.0), whose peer credential helper informed the packaging and release checks; no code was copied from it.
