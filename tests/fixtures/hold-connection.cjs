const net = require("node:net");

const conn = net.connect(process.argv[2]);
conn.on("error", () => process.exit(1));
conn.on("close", () => process.exit(0));
conn.resume();
