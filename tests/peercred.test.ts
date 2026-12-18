import * as assert from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, test } from "node:test";
import {
  PeerCredError,
  isSupported,
  loadError,
  peerCred,
  peerCredOrThrow,
  peerPid,
  socketFd,
} from "../src/index";
import { candidatePaths } from "../src/native";

const fixtures = path.resolve(__dirname, "..", "..", "tests", "fixtures");
let dir: string;
let sockPath: string;
let server: net.Server;
let accepted: Array<(s: net.Socket) => void> = [];

function nextConnection(): Promise<net.Socket> {
  return new Promise((resolve) => accepted.push(resolve));
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "so-peercred-test-"));
  sockPath = path.join(dir, "s");
  server = net.createServer((conn) => {
    const waiter = accepted.shift();
    if (waiter) waiter(conn);
    else conn.destroy();
  });
  await new Promise<void>((resolve) => server.listen(sockPath, resolve));
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("loading", () => {
  test("native binary loads", () => {
    assert.strictEqual(loadError(), null);
    assert.strictEqual(isSupported(), true);
  });

  test("the prebuild comes first and the local build last", () => {
    const dirs = (platform: string, arch: string) =>
      candidatePaths(platform, arch).map((p) => path.basename(path.dirname(p)));
    assert.deepStrictEqual(dirs("linux", "s390x"), ["linux-s390x", "build"]);
    assert.deepStrictEqual(dirs("darwin", "arm64"), ["darwin", "build"]);
    assert.deepStrictEqual(dirs("freebsd", "x64"), ["build"]);
  });
});

describe("peer credentials", () => {
  test("accepted socket reports the connecting process", async () => {
    const pending = nextConnection();
    const client = net.connect(sockPath);
    const conn = await pending;
    try {
      assert.deepStrictEqual(peerCred(conn), {
        pid: process.pid,
        uid: process.getuid!(),
        gid: process.getgid!(),
      });
      assert.strictEqual(peerPid(conn), process.pid);
      assert.deepStrictEqual(peerCredOrThrow(conn), peerCred(conn));
    } finally {
      client.destroy();
      conn.destroy();
    }
  });

  test("client side reports the server process", async () => {
    const pending = nextConnection();
    const client = net.connect(sockPath);
    const conn = await pending;
    await new Promise<void>((resolve) => client.once("connect", resolve));
    try {
      assert.strictEqual(peerCred(client)?.pid, process.pid);
    } finally {
      client.destroy();
      conn.destroy();
    }
  });

  test("accepts a raw fd", async () => {
    const pending = nextConnection();
    const client = net.connect(sockPath);
    const conn = await pending;
    try {
      const fd = socketFd(conn);
      assert.notStrictEqual(fd, null);
      assert.strictEqual(peerCred(fd as number)?.pid, process.pid);
    } finally {
      client.destroy();
      conn.destroy();
    }
  });

  test("reports the pid of a different process", async () => {
    const pending = nextConnection();
    const child = spawn(process.execPath, [path.join(fixtures, "hold-connection.cjs"), sockPath], {
      stdio: "ignore",
    });
    const conn = await pending;
    try {
      assert.notStrictEqual(child.pid, process.pid);
      assert.strictEqual(peerCred(conn)?.pid, child.pid);
      assert.strictEqual(peerPid(conn), child.pid);
    } finally {
      conn.destroy();
      await new Promise((resolve) => child.once("exit", resolve));
    }
  });
});

describe("fails closed", () => {
  test("destroyed socket", async () => {
    const pending = nextConnection();
    const client = net.connect(sockPath);
    const conn = await pending;
    client.destroy();
    conn.destroy();
    assert.strictEqual(peerCred(conn), null);
    assert.strictEqual(peerPid(conn), null);
    assert.throws(() => peerCredOrThrow(conn), (err: unknown) => err instanceof PeerCredError && err.code === "ERR_NO_FD");
  });

  test("TCP socket", async () => {
    const tcp = net.createServer((c) => c.destroy());
    await new Promise<void>((resolve) => tcp.listen(0, "127.0.0.1", resolve));
    const { port } = tcp.address() as net.AddressInfo;
    const client = net.connect(port, "127.0.0.1");
    await new Promise<void>((resolve) => client.once("connect", resolve));
    try {
      assert.strictEqual(peerCred(client), null);
      assert.throws(() => peerCredOrThrow(client), (err: unknown) => err instanceof PeerCredError && err.code === "ERR_NO_PEER");
    } finally {
      client.destroy();
      await new Promise<void>((resolve) => tcp.close(() => resolve()));
    }
  });

  test("listening UNIX socket", () => {
    const handle = (server as unknown as { _handle: { fd: number } })._handle;
    assert.strictEqual(typeof handle.fd, "number");
    assert.strictEqual(peerCred(handle.fd), null);
  });

  test("regular file, closed fd, junk values", () => {
    const fd = fs.openSync(__filename, "r");
    try {
      assert.strictEqual(peerCred(fd), null);
    } finally {
      fs.closeSync(fd);
    }
    assert.strictEqual(peerCred(fd), null);
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 40, 99999]) {
      assert.strictEqual(peerCred(bad), null, String(bad));
    }
    for (const bad of [null, undefined, {}, "3", [], () => 3]) {
      assert.strictEqual(peerCred(bad as never), null);
      assert.strictEqual(peerPid(bad as never), null);
    }
  });

  test("peerCredOrThrow names the failing step", () => {
    assert.throws(() => peerCredOrThrow(-1), (err: unknown) => err instanceof PeerCredError && err.code === "ERR_NO_FD");
    assert.throws(() => peerCredOrThrow(99999), (err: unknown) => err instanceof PeerCredError && err.code === "ERR_NO_PEER");
  });
});

describe("without a native binary", () => {
  test("every function fails closed and only peerCredOrThrow throws", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "so-peercred-nobinary-"));
    try {
      // The library finds binaries relative to its own location, so a copy
      // under a directory with no prebuilds/ or build/ has none.
      const copied = path.join(root, "dist", "src");
      fs.mkdirSync(copied, { recursive: true });
      for (const file of fs.readdirSync(path.join(__dirname, "..", "src"))) {
        if (file.endsWith(".js")) fs.copyFileSync(path.join(__dirname, "..", "src", file), path.join(copied, file));
      }
      const result = spawnSync(
        process.execPath,
        [path.join(fixtures, "no-binary.cjs"), path.join(copied, "index.js")],
        { encoding: "utf8" },
      );
      assert.strictEqual(result.status, 0, result.stdout + result.stderr);
      const seen = JSON.parse(result.stdout) as Record<string, unknown>;
      assert.strictEqual(seen.isSupported, false);
      assert.strictEqual(seen.peerCredFd, null);
      assert.strictEqual(seen.peerCredSocket, null);
      assert.strictEqual(seen.peerPid, null);
      assert.strictEqual(seen.throwCode, "ERR_UNSUPPORTED");
      assert.match(String(seen.errorMessage), new RegExp(`${process.platform}-${process.arch}`));
      assert.match(String(seen.errorMessage), /build-native\.sh --local/);
      // probing says nothing; the first lookup warns once however many follow
      assert.strictEqual(seen.warningsAfterProbe, 0);
      const warnings = seen.warnings as Array<{ code: string; message: string }>;
      assert.strictEqual(warnings.length, 1);
      assert.strictEqual(warnings[0].code, "SO_PEERCRED_NO_BINARY");
      assert.match(warnings[0].message, /returns null/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("entry points", () => {
  for (const file of ["smoke.cjs", "smoke.mjs"]) {
    test(file, () => {
      const result = spawnSync(process.execPath, [path.join(fixtures, file)], { encoding: "utf8" });
      assert.strictEqual(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /^ok (cjs|esm) /);
    });
  }
});
