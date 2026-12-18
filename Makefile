DOCKER_UID := $(shell id -u)
DOCKER_GID := $(shell id -g)
export DOCKER_UID
export DOCKER_GID

RUN := docker compose run --rm dev
RUN_MUSL := docker compose run --rm dev-musl

REQUIRED_PREBUILDS ?=

.PHONY: build dist test test-musl test-bun test-deno test-emu lint cross package pack clean destroy

build:
	docker compose build dev dev-musl

# Compiles the library to dist/ with the host uid, so the files are not unwritable.
dist: build
	$(RUN) npm run build

test: build
	$(RUN) npm test

# Runs the glibc build's binary, so this is the check that one file serves both libcs.
test-musl: build
	$(RUN_MUSL) npm run test:run

# Needs the build from `make test` in prebuilds/ and dist/.
test-bun: test
	docker compose run --rm bun tests/fixtures/smoke.cjs
	docker compose run --rm bun tests/fixtures/smoke.mjs

test-deno: test
	docker compose run --rm deno run --allow-read --allow-write --allow-env --allow-ffi --allow-net --allow-sys tests/fixtures/smoke.mjs

# Every Linux prebuild from one container, then an ELF check of each.
cross:
	docker compose build cross
	docker compose run --rm cross sh scripts/cross-build.sh

# Runs dist/ against prebuilds/ on another CPU under QEMU, e.g.
# make test-emu EMU_PLATFORM=linux/s390x EMU_SERVICES=emu-musl. Needs `make cross`
# and `make dist`. Node publishes glibc images for ppc64le but not s390x, and
# Alpine images for s390x but not ppc64le, so the services are chosen per CPU.
EMU_SERVICES ?= emu emu-musl
test-emu:
	for s in $(EMU_SERVICES); do docker compose run --rm $$s dist/tests/peercred.test.js || exit 1; done

lint: build
	$(RUN) npm run types:check

package: build
	$(RUN) npm run build:native
	$(MAKE) pack

# Packs whatever is in prebuilds/. The release workflow fills it from every
# target first and sets REQUIRED_PREBUILDS so a missing binary fails the job.
pack: build
	rm -rf pack
	mkdir pack
	$(RUN) npm pack --pack-destination pack
	docker compose run --rm -e REQUIRED_PREBUILDS="$(REQUIRED_PREBUILDS)" dev sh scripts/check-package.sh pack

clean:
	rm -rf dist pack prebuilds build

destroy:
	docker compose down -v --rmi local
