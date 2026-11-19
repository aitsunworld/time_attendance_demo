// Runs before `npm run build`. Rebuilding while the app is running replaces the files the running
// server still points to, and every page then fails with "Application error: a client-side exception".
// So refuse to build while something is listening on the app port.
const net = require("net");

const PORT = Number(process.env.PORT) || 5000;
if (process.env.NEXT_DIST_DIR) process.exit(0); // separate output folder: safe to build alongside

const sock = net.connect({ port: PORT, host: "127.0.0.1" });
sock.setTimeout(1500);
sock.on("connect", () => {
  sock.destroy();
  console.error(`\n  The app is still running on port ${PORT}.`);
  console.error("  Stop it first (Ctrl+C in its window), then run: npm run build  and then: npm start\n");
  process.exit(1);
});
sock.on("error", () => process.exit(0));
sock.on("timeout", () => { sock.destroy(); process.exit(0); });
