import * as fs from "node:fs";
import * as path from "node:path";

export interface NativeCred {
  pid: number | null;
  uid: number;
  gid: number;
}

export interface NativeBinding {
  peerCred(fd: number): NativeCred | null;
  supported: boolean;
}

export interface Loaded {
  binding: NativeBinding | null;
  error: Error | null;
}

const packageRoot = path.resolve(__dirname, "..", "..");
const BINARY = "so_peercred.node";
const PREBUILT_TARGETS =
  "linux x64, arm64, arm, ppc64, s390x, riscv64, ia32 (glibc and musl) and darwin; " +
  "elsewhere run scripts/build-native.sh --local";

// The Linux binaries link no libc, so one file per CPU serves glibc and musl.
export function candidatePaths(platform: string, arch: string): string[] {
  const dirs: string[] = [];
  if (platform === "linux") dirs.push(`linux-${arch}`);
  else if (platform === "darwin") dirs.push("darwin");
  const paths = dirs.map((d) => path.join(packageRoot, "prebuilds", d, BINARY));
  paths.push(path.join(packageRoot, "build", BINARY));
  return paths;
}

function isBinding(value: unknown): value is NativeBinding {
  const v = value as Partial<NativeBinding> | null;
  return !!v && typeof v.peerCred === "function" && v.supported === true;
}

export function loadNative(): Loaded {
  const failures: string[] = [];
  for (const candidate of candidatePaths(process.platform, process.arch)) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const mod: unknown = require(candidate);
      if (isBinding(mod)) return { binding: mod, error: null };
      failures.push(`${candidate}: unexpected exports`);
    } catch (err) {
      failures.push(`${candidate}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const detail = failures.length > 0 ? failures.join("; ") : `no binary found, prebuilt: ${PREBUILT_TARGETS}`;
  return {
    binding: null,
    error: new Error(`so-peercred: no usable native binary for ${process.platform}-${process.arch} (${detail})`),
  };
}
