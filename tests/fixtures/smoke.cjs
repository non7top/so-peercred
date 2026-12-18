const assert = require("node:assert");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { peerCred, peerPid, isSupported } = require("so-peercred");

assert.strictEqual(isSupported(), true, "native binary must load");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "so-peercred-"));
const sock = path.join(dir, "s");
const server = net.createServer((conn) => {
  try {
    const cred = peerCred(conn);
    assert.deepStrictEqual(cred, { pid: process.pid, uid: process.getuid(), gid: process.getgid() });
    assert.strictEqual(peerPid(conn), process.pid);
    console.log("ok cjs", cred);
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
