const net = require("node:net");
const lib = require(process.argv[2]);

function thrownCode(fn) {
  try {
    fn();
    return null;
  } catch (err) {
    return err.code;
  }
}

const warnings = [];
process.on("warning", (w) => warnings.push({ code: w.code, name: w.name, message: w.message }));

const error = lib.loadError();
const isSupported = lib.isSupported();
setImmediate(() => {
  const afterProbe = warnings.length;
  const result = {
    isSupported,
    errorMessage: error === null ? null : error.message,
    peerCredFd: lib.peerCred(3),
    peerCredSocket: lib.peerCred(new net.Socket()),
    peerPid: lib.peerPid(3),
    throwCode: thrownCode(() => lib.peerCredOrThrow(3)),
  };
  setImmediate(() => {
    console.log(JSON.stringify({ ...result, warningsAfterProbe: afterProbe, warnings }));
  });
});
