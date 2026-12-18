// Fails when a prebuilt binary is not what its directory name says: wrong
// object format or CPU. Usage: node check-prebuilds.mjs <prebuilds dir> [--require tag,tag...]
// --require also fails when a listed prebuild directory has no binary.
import { existsSync, openSync, readSync, closeSync, readdirSync } from "node:fs";
import { join } from "node:path";

// e_machine, ELF class (1 = 32-bit, 2 = 64-bit) and data (1 = little-endian, 2 = big-endian)
const ELF = {
  x64: { machine: 62, cls: 2, data: 1 },
  arm64: { machine: 183, cls: 2, data: 1 },
  arm: { machine: 40, cls: 1, data: 1 },
  ppc64: { machine: 21, cls: 2, data: 1 },
  s390x: { machine: 22, cls: 2, data: 2 },
  riscv64: { machine: 243, cls: 2, data: 1 },
  ia32: { machine: 3, cls: 1, data: 1 },
  loong64: { machine: 258, cls: 2, data: 1 },
};
const MACHO_CPU = { x64: 0x01000007, arm64: 0x0100000c };

function head(file, size) {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(size);
    const n = readSync(fd, buf, 0, size, 0);
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

function checkElf(file, arch) {
  const b = head(file, 20);
  const want = ELF[arch];
  if (b.length < 20 || b.readUInt32BE(0) !== 0x7f454c46) return "not an ELF file";
  if (b[4] !== want.cls) return `ELF class ${b[4]}, expected ${want.cls}`;
  if (b[5] !== want.data) return `ELF data encoding ${b[5]}, expected ${want.data}`;
  const machine = b[5] === 1 ? b.readUInt16LE(18) : b.readUInt16BE(18);
  return machine === want.machine ? null : `ELF e_machine ${machine}, expected ${want.machine}`;
}

function checkUniversalMachO(file) {
  const b = head(file, 8 + 20 * 8);
  if (b.length < 8 || b.readUInt32BE(0) !== 0xcafebabe) return "not a universal Mach-O file";
  const count = b.readUInt32BE(4);
  const cpus = [];
  for (let i = 0; i < count && 8 + 20 * (i + 1) <= b.length; i++) cpus.push(b.readUInt32BE(8 + 20 * i));
  for (const [arch, cpu] of Object.entries(MACHO_CPU)) {
    if (!cpus.includes(cpu)) return `no ${arch} slice`;
  }
  return null;
}

const root = process.argv[2];
const requireFlag = process.argv.indexOf("--require");
const required = requireFlag > 0 ? (process.argv[requireFlag + 1] ?? "").split(",").filter(Boolean) : [];
if (!root || !existsSync(root)) {
  console.error("usage: check-prebuilds.mjs <prebuilds dir> [--require tag,tag...]");
  process.exit(2);
}

let failed = 0;
for (const tag of required) {
  if (!existsSync(join(root, tag, "so_peercred.node"))) {
    console.error(`${tag}: required prebuild is missing`);
    failed++;
  }
}
let checked = 0;
for (const tag of readdirSync(root)) {
  const file = join(root, tag, "so_peercred.node");
  if (!existsSync(file)) continue;
  checked++;
  const m = /^linux-(x64|arm64|arm|ppc64|s390x|riscv64|ia32|loong64)$/.exec(tag);
  let problem;
  if (m) problem = checkElf(file, m[1]);
  else if (tag === "darwin") problem = checkUniversalMachO(file);
  else problem = "unknown prebuild directory";
  if (problem) {
    console.error(`${tag}: ${problem}`);
    failed++;
  } else {
    console.log(`${tag}: ok`);
  }
}
if (checked === 0) {
  console.error(`no prebuilds found in ${root}`);
  process.exit(1);
}
process.exit(failed ? 1 : 0);
