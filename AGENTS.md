# so-peercred

Node.js and Bun package that reads the peer credentials of a connected UNIX domain socket through a small Node-API (C) addon, published to npm as `so-peercred`. The README is for users of the package; process for contributors and agents lives here.

## Rules for the code

- The native addon is plain C against `<node_api.h>` with `NAPI_VERSION 8`: no C++, no `node-addon-api`, no `node-gyp`, no install script, no `binding.gyp`. One binary per CPU works across Node >= 22, Bun and Deno.
- Linux binaries are linked with `-nodefaultlibs`: the few libc calls resolve from the host process at load time, so one file serves glibc and musl. `build-native.sh` fails if `readelf` shows a NEEDED entry. Do not add libc features that glibc and musl do not both export (no `_FORTIFY_SOURCE`, no stack protector).
- Support more platforms by adding a branch in `native/so_peercred.c` and a CI job that runs the tests there. A platform whose code was never run must not ship a prebuild or be listed as supported.
- Every public function fails closed: it returns `null` and does not throw, except `peerCredOrThrow`. The addon returns `null` for any failure and never throws.
- Only a connected `AF_UNIX` socket yields credentials. TCP, listening and unconnected sockets must return `null`.
- Zero runtime dependencies. The package ships `dist/src`, `esm`, `native`, `prebuilds` and `scripts/build-native.sh` (`files` in `package.json`); `exports` has `import` and `require` conditions and no deep imports.
- Prebuilt binaries are build outputs: `prebuilds/` and `build/` are git-ignored and only exist in the release tarball.

## Layout

| What | Where |
|---|---|
| Addon source | `native/so_peercred.c` |
| Compile script (prebuild tag from OS and arch, or `PREBUILD_TAG` when cross-compiling) | `scripts/build-native.sh` |
| Cross-compile every Linux CPU, then check each ELF header | `scripts/cross-build.sh`, `scripts/check-prebuilds.mjs` |
| Loader and public API | `src/native.ts`, `src/index.ts` |
| ESM wrapper over the CJS build | `esm/index.mjs` |
| Tests (`node:test`, compiled to `dist/tests`) and smoke scripts for Node and Bun | `tests/` |
| Tarball content and install check | `scripts/check-package.sh` |
| Build image, compose file, entry points | `Dockerfile`, `docker-compose.yml`, `Makefile` |

## Build, test, package

Everything runs in throwaway non-root containers with networking off. Do not install Node, gcc or Bun on the host.

```
make test        # glibc image: build addon, tsc, node --test
make test-musl   # Alpine image (no compiler), the binary built by make test
make test-bun    # Bun smoke scripts (needs the build from make test)
make test-deno   # Deno smoke script (same)
make cross       # all Linux prebuilds from one Debian container, then the ELF check
make test-emu EMU_PLATFORM=linux/s390x   # dist/ against prebuilds/ on another CPU under QEMU
make lint        # tsc --noEmit
make package     # host addon build, npm pack, check-package.sh
```

`NODE_VERSION` (default 22) picks the Node major; CI runs 22, 24 and 26 on x64, and 22 on arm64 and macOS (macOS runners are scarce, so one job). Node 18 and 20 are past end of life and are not tested. QEMU is not registered on a plain host, and registering it is a host-wide change: the emulated runs happen in CI. macOS cannot be built in a container, so the `build` workflow compiles and tests it on a macOS runner.

## Commits, PRs, CI

- Conventional Commits; the scope names the area (`fix(native):`), never the product. Dependabot uses `deps`.
- Merge commits only, and a PR is required on `master`. release-please reads every commit that lands, so each one must conform; CI checks the PR title and every commit.
- Workflows in `.github/workflows`: `build` (Linux glibc and musl on Node 22 to 26, Bun, Deno, cross builds with QEMU runs, macOS), `pre-commit`, `lint` (shared actionlint), `conventional-commits`, `release-please`, `release-please-preview`, `release`.
- Repo settings are declarative in `.github/repo-config.json`; `gh repo-config push --dry-run` printing "No changes" is the drift check.
- Test a workflow with `act` on a throwaway copy of the repo, never with `--bind` on the working tree. Jobs that attest, sign or publish need real OIDC and only run on GitHub.

## Releasing

release-please opens a release PR from the commits; merging it tags `vX.Y.Z` and updates the version in `package.json` and the manifest (do not edit those by hand). `release.yml` then cross-compiles every Linux CPU in one container, runs the tests on arm, arm64, ppc64le, s390x and amd64 under QEMU, builds one universal macOS binary, assembles one tarball with all prebuilds, checks it, attests and signs it, attaches it to the GitHub release, and publishes to npm with trusted publishing.

npm side, to set up once the package exists on npm:

- A GitHub Actions trusted publisher on `so-peercred`: repository `non7top/so-peercred`, workflow `release.yml`, environment `npm`, `publish` allowed (`npm trust github so-peercred --file release.yml --repo non7top/so-peercred --env npm --allow-publish`).
- npm matches the workflow file name and the environment. Renaming `release.yml` or the `npm` environment breaks publishing until the trusted publisher is updated.
- Trusted publishing needs npm 11.5.1+ and Node 22.14+ on a GitHub-hosted runner, and `id-token: write` on the job.
- A new trusted publisher must complete its first publish within 2 days or it expires and has to be recreated.
- Publish a tarball with a leading `./` (`npm publish ./pack/x.tgz`); without it npm reads `pack/x.tgz` as a GitHub `owner/repo`.

Check a release: `gh attestation verify so-peercred-X.Y.Z.tgz --repo non7top/so-peercred` and `npm audit signatures`. A failed upload is repaired by running `release.yml` with `workflow_dispatch` and the tag, not by editing the release by hand.
