// Custom server: serves the Next.js app on PORT (default 5000) and also accepts
// Biomax device push requests (request_code header) on the same port.
// Optionally listens on DEVICE_PUSH_PORT (default 82) for devices already configured for that port.
const http = require("http");
const { parse } = require("url");
const next = require("next");

const PORT = Number(process.env.PORT) || 5000;
const PUSH_PORT = process.env.DEVICE_PUSH_PORT === undefined ? 82 : Number(process.env.DEVICE_PUSH_PORT);
const dev = process.env.NODE_ENV !== "production";

const app = next({ dev, hostname: "0.0.0.0", port: PORT });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const devices = require("./lib/devices");
  require("./lib/db").getDb();

  const webServer = http.createServer((req, res) => {
    if (devices.handlePushRequest(req, res)) return;
    handle(req, res, parse(req.url, true));
  });
  webServer.on("error", (e) => {
    if (e.code === "EADDRINUSE") {
      console.error(`\n> Port ${PORT} is already in use - Biomax Attendance is probably already running.`);
      console.error(`> Open http://localhost:${PORT}, or stop the other process first:`);
      console.error(`>   Get-NetTCPConnection -LocalPort ${PORT} -State Listen | Select OwningProcess\n`);
    } else {
      console.error("> Server error:", e.message);
    }
    process.exit(1);
  });
  webServer
    .listen(PORT, "0.0.0.0", () => {
      console.log(`> Biomax Attendance running on http://localhost:${PORT} (${dev ? "development" : "production"})`);
    });

  if (PUSH_PORT && PUSH_PORT !== PORT) {
    const pushServer = http.createServer((req, res) => {
      if (devices.handlePushRequest(req, res)) return;
      res.writeHead(404).end();
    });
    pushServer.on("error", (e) => console.warn(`> Device push port ${PUSH_PORT} not available (${e.code}). Devices can push to port ${PORT} instead.`));
    pushServer.listen(PUSH_PORT, "0.0.0.0", () => console.log(`> Device push receiver listening on port ${PUSH_PORT}`));
  }

  devices.startScheduler();
});
