// server.js
const http = require("http");
const fs = require("fs");

const PORT = 82;
const LOG_FILE = "punches.jsonl";

// Pull the JSON out of a body that has binary bytes before/after it
function extractJson(buf) {
  const start = buf.indexOf(0x7b); // '{'
  const end = buf.lastIndexOf(0x7d); // '}'
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(buf.slice(start, end + 1).toString("utf8"));
  } catch (e) {
    return null;
  }
}

// "20260719092054" -> "2026-07-19 09:20:54"
function parseIoTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s || "");
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : s;
}

const seenDevices = new Set(); // so device info is only printed once

const server = http.createServer((req, res) => {
  const chunks = [];

  req.on("data", (c) => chunks.push(c));

  req.on("end", () => {
    const raw = Buffer.concat(chunks);
    const code = req.headers["request_code"];
    const devId = req.headers["dev_id"];
    const data = extractJson(raw);

    if (code === "realtime_glog") {
      // Attendance punch
      if (data) {
        const record = {
          device_id: devId,
          user_id: data.user_id,
          time: parseIoTime(data.io_time),
          verify_mode: data.verify_mode,
          io_mode: data.io_mode,
          received_at: new Date().toISOString(),
        };
        console.log("PUNCH:", record);
        fs.appendFileSync(LOG_FILE, JSON.stringify(record) + "\n");
        // TODO: insert into your database here
      } else {
        console.log("Could not parse punch. Hex:", raw.toString("hex").slice(0, 300));
      }
    } else if (code === "receive_cmd") {
      // Device is polling for commands. Nothing to send yet.
      if (data && data.fk_info && !seenDevices.has(devId)) {
        seenDevices.add(devId);
        console.log("Device connected:", devId, data.fk_info);
      }
    } else {
      console.log("Other request:", code, "| body:", raw.toString("utf8").replace(/[^\x20-\x7E]/g, ".").slice(0, 200));
    }

    // Always acknowledge, otherwise the device keeps retrying
    res.writeHead(200, {
      response_code: "OK",
      trans_id: req.headers["trans_id"] || "0",
      cmd_code: "",
      "Content-Length": 0,
    });
    res.end();
  });

  req.on("error", (e) => console.log("Request error:", e.message));
});

server.on("error", (e) => console.log("Server error:", e.message));

server.listen(PORT, "0.0.0.0", () => {
  console.log("Listening on port", PORT);
});
