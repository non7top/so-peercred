import assert from "node:assert";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { peerCred, peerPid, isSupported } from "so-peercred";

assert.strictEqual(isSupported(), true, "native binary must load");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "so-peercred-"));
const sock = path.join(dir, "s");
const server = net.createServer((conn) => {
  try {
    const cred = peerCred(conn);
    assert.deepStrictEqual(cred, { pid: process.pid, uid: process.getuid(), gid: process.getgid() });
    assert.strictEqual(peerPid(conn), process.pid);
    console.log("ok esm", cred);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    conn.destroy();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
server.listen(sock, () => net.connect(sock));
