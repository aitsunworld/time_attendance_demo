// Device service: talks to Biomax devices through the x86 SDK bridge (pull mode),
// receives realtime pushes (push mode) and runs the background auto-sync scheduler.
const path = require("path");
const fs = require("fs");
const { execFile } = require("child_process");
const { getDb, getSettings, nowLocal } = require("./db");

// One SDK bridge per brand; both speak the same command/JSON protocol.
const BRIDGES = {
  biomax: { exe: path.join(process.cwd(), "bridge", "BiomaxBridge.exe"), label: "Biomax" },
  zkteco: { exe: path.join(process.cwd(), "bridge", "ZKBridge.exe"), label: "ZKTeco" },
};
const bridgeFor = (device) => BRIDGES[device.brand] || BRIDGES.biomax;
const PUSH_ONLINE_WINDOW_MS = 3 * 60 * 1000;

const VERIFY_MODES = {
  1: "Fingerprint", 2: "Password", 3: "Card", 4: "FP + Password", 5: "FP + Card", 6: "Password + FP",
  7: "Card + FP", 8: "Job No", 9: "Card + Password", 20: "Face", 21: "Face + Card", 22: "Face + Password",
  23: "Card + Face", 24: "Password + Face",
};
const IO_MODES = { 0: "Check", 1: "In", 2: "Out", 3: "Break In", 4: "Break Out", 5: "OT In", 6: "OT Out", 7: "In 4", 8: "Out 4" };

function state() {
  if (!globalThis.__biomaxDevState) {
    globalThis.__biomaxDevState = { locks: new Map(), timer: null, running: new Set(), lastAutoSync: new Map(), lastUserSync: new Map() };
  }
  return globalThis.__biomaxDevState;
}

// Serialize all SDK calls per device: the device accepts one connection at a time.
function withLock(deviceId, fn) {
  const locks = state().locks;
  const prev = locks.get(deviceId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(deviceId, next.catch(() => {}));
  return next;
}

function runBridge(device, command, extra = [], timeoutMs = 120000) {
  return new Promise((resolve) => {
    const bridge = bridgeFor(device);
    if (!fs.existsSync(bridge.exe)) {
      return resolve({ ok: false, error: `${bridge.label} bridge not built. Run: npm run build:bridge` });
    }
    if (!device.ip) return resolve({ ok: false, error: "Device has no IP address" });
    const settings = getSettings();
    const args = [
      command,
      "--ip", String(device.ip),
      "--port", String(device.port || (device.brand === "zkteco" ? 4370 : 5005)),
      "--machine", String(device.machine_no || 1),
      "--password", String(device.comm_password || 0),
      "--protocol", String(device.protocol || 0),
      "--timeout", "5000",
      "--sdk", settings.sdk_dir || "C:\\biomax",
      ...extra,
    ];
    execFile(bridge.exe, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 256 * 1024 * 1024 }, (err, stdout) => {
      const line = String(stdout || "").trim().split(/\r?\n/).pop();
      try {
        return resolve(JSON.parse(line));
      } catch {
        return resolve({ ok: false, error: err ? `Bridge error: ${err.message}` : `Unexpected bridge output: ${line}` });
      }
    });
  });
}

// Extra descriptive columns (branch, timezone, notes); added on first use so older databases keep working.
function ensureDeviceMeta() {
  if (globalThis.__deviceMeta) return;
  const db = getDb();
  const cols = db.prepare("PRAGMA table_info(devices)").all().map((c) => c.name);
  for (const c of ["branch", "timezone", "notes"]) if (!cols.includes(c)) db.exec(`ALTER TABLE devices ADD COLUMN ${c} TEXT`);
  globalThis.__deviceMeta = true;
}

// Validates branch/timezone/notes; throws before anything is written.
function deviceMeta(b) {
  const s = (v, n) => String(v ?? "").trim().slice(0, n) || null;
  const tz = s(b.timezone, 64);
  if (tz && !/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$|^UTC$/.test(tz)) {
    const e = new Error("Timezone must look like Asia/Kolkata or UTC");
    e.status = 400;
    throw e;
  }
  return { branch: s(b.branch, 100), timezone: tz, notes: s(b.notes, 500) };
}

function saveDeviceMeta(id, meta) {
  ensureDeviceMeta();
  getDb().prepare("UPDATE devices SET branch=?, timezone=?, notes=? WHERE id=?").run(meta.branch, meta.timezone, meta.notes, Number(id));
}

// What the browser gets: never the comm password itself, only whether one is set.
function publicDevice(d) {
  if (!d) return d;
  const { comm_password, ...rest } = d;
  return { ...rest, has_comm_password: !!Number(comm_password) };
}

function getDevice(id) {
  return getDb().prepare("SELECT * FROM devices WHERE id = ?").get(id);
}

function logHistory(deviceId, action, ok, message, records = 0) {
  getDb().prepare("INSERT INTO sync_history (device_id, action, ok, message, records) VALUES (?,?,?,?,?)")
    .run(deviceId, action, ok ? 1 : 0, message || "", records);
}

function markResult(device, res) {
  const db = getDb();
  if (res.ok) {
    db.prepare("UPDATE devices SET status='online', last_seen=?, last_error=NULL WHERE id=?").run(nowLocal(), device.id);
  } else if (device.mode === "push") {
    // push devices' online state comes from their own heartbeats; just record the SDK error
    db.prepare("UPDATE devices SET last_error=? WHERE id=?").run(res.error || "Unknown error", device.id);
  } else {
    db.prepare("UPDATE devices SET status='offline', last_error=? WHERE id=?").run(res.error || "Unknown error", device.id);
  }
}

function needsIp(device) {
  if (!device) return { ok: false, error: "Device not found" };
  if (!device.ip) return { ok: false, error: "No IP address known for this device. Edit the device and enter its IP to use SDK actions." };
  return null;
}

const insertLogStmt = () => getDb().prepare(
  `INSERT OR IGNORE INTO attendance_logs (device_id, enroll_no, punch_time, verify_mode, io_mode, source)
   VALUES (?,?,?,?,?,?)`
);

function ensureEmployee(enrollNo, name, card) {
  const db = getDb();
  const cardNo = card && /^\d{1,10}$/.test(String(card)) && String(card) !== "0" ? String(card) : null;
  const existing = db.prepare("SELECT id, name, card_no FROM employees WHERE enroll_no=?").get(enrollNo);
  if (existing) {
    if (name && /^User \d+$/.test(existing.name)) db.prepare("UPDATE employees SET name=? WHERE id=?").run(name, existing.id);
    // the device is the source of truth for card numbers
    if (cardNo && existing.card_no !== cardNo) {
      db.prepare("UPDATE employees SET card_no=? WHERE id=?").run(cardNo, existing.id);
      return "card";
    }
    return false;
  }
  const s = getSettings();
  db.prepare("INSERT INTO employees (enroll_no, name, card_no, shift_id) VALUES (?,?,?,?)")
    .run(enrollNo, name || `User ${enrollNo}`, cardNo, Number(s.default_shift_id) || null);
  return true;
}

// Checks whether each brand's SDK is installed and its bridge works.
function sdkStatus() {
  const run = (exe, args) => new Promise((resolve) => {
    if (!fs.existsSync(exe)) return resolve({ ok: false, error: "Bridge not built. Run: npm run build:bridge" });
    execFile(exe, args, { timeout: 15000, windowsHide: true }, (err, stdout) => {
      try { resolve(JSON.parse(String(stdout).trim().split(/\r?\n/).pop())); }
      catch { resolve({ ok: false, error: err ? err.message : "No response" }); }
    });
  });
  const sdkDir = getSettings().sdk_dir || "C:\\biomax";
  return Promise.all([
    Promise.resolve(fs.existsSync(path.join(sdkDir, "FK623Attend.dll"))
      ? { ok: true } : { ok: false, error: `FK623Attend.dll not found in ${sdkDir}` }),
    run(BRIDGES.zkteco.exe, ["ping"]),
  ]).then(([biomax, zkteco]) => ({ biomax, zkteco }));
}

function saveLogs(deviceId, logs, source) {
  const db = getDb();
  const stmt = insertLogStmt();
  let inserted = 0;
  const tx = db.transaction((rows) => {
    for (const l of rows) {
      const r = stmt.run(deviceId, String(l.id), l.time, l.verify ?? null, l.io ?? null, source);
      if (r.changes) {
        inserted++;
        ensureEmployee(String(l.id));
      }
    }
  });
  tx(logs);
  return inserted;
}

// ---------------- Pull-mode operations ----------------

async function testConnection(id) {
  const device = getDevice(id);
  const bad = needsIp(device);
  if (bad) return bad;
  return withLock(id, async () => {
    const res = await runBridge(device, "info", [], 60000);
    markResult(device, res);
    if (res.ok) {
      const prev = device.info_json ? safeJson(device.info_json) || {} : {};
      const sdkInfo = { ...res, checkedAt: nowLocal() };
      delete sdkInfo.ok;
      const merged = device.mode === "push" ? { ...prev, sdk: sdkInfo } : sdkInfo;
      // push devices are matched by dev_id, so only fill the serial for pull devices
      const sn = device.mode === "pull" ? res.serialNumber || "" : "";
      getDb().prepare("UPDATE devices SET info_json=?, device_sn=COALESCE(NULLIF(?,''), device_sn) WHERE id=?")
        .run(JSON.stringify(merged), sn, id);
      res.message = `Connected · ${res.users ?? "?"} users on device`;
    }
    logHistory(id, "info", res.ok, res.ok ? "Connected" : res.error);
    return res;
  });
}

async function syncLogs(id, { all = false } = {}) {
  const device = getDevice(id);
  const bad = needsIp(device);
  if (bad) return bad;
  return withLock(id, async () => {
    state().running.add(id);
    state().lastAutoSync.set(id, Date.now());
    try {
      const res = await runBridge(device, "logs", all ? ["--all"] : [], 600000);
      markResult(device, res);
      if (!res.ok) {
        logHistory(id, "logs", false, res.error);
        return res;
      }
      const inserted = saveLogs(id, res.logs || [], "pull");
      getDb().prepare("UPDATE devices SET last_sync=? WHERE id=?").run(nowLocal(), id);
      const msg = `Downloaded ${res.count} record(s), ${inserted} new`;
      logHistory(id, all ? "logs-all" : "logs", true, msg, inserted);
      return { ok: true, downloaded: res.count, inserted, message: msg };
    } finally {
      state().running.delete(id);
    }
  });
}

async function syncUsers(id) {
  const device = getDevice(id);
  const bad = needsIp(device);
  if (bad) return bad;
  return withLock(id, async () => {
    const res = await runBridge(device, "users", [], 300000);
    markResult(device, res);
    if (!res.ok) {
      logHistory(id, "users", false, res.error);
      return res;
    }
    let created = 0, cards = 0;
    const tx = getDb().transaction((users) => {
      for (const u of users) {
        const r = ensureEmployee(String(u.id), u.name, u.card);
        if (r === true) created++;
        else if (r === "card") cards++;
      }
    });
    tx(res.users || []);
    state().lastUserSync.set(id, Date.now());
    const msg = `Found ${res.count} user(s) on device, ${created} new employee(s) added, ${cards} card number(s) updated`;
    logHistory(id, "users", true, msg, created + cards);
    return { ok: true, users: res.users, created, cards, message: msg };
  });
}

async function deviceCommand(id, command, extra = []) {
  const device = getDevice(id);
  const bad = needsIp(device);
  if (bad) return bad;
  return withLock(id, async () => {
    const res = await runBridge(device, command, extra, 120000);
    markResult(device, res);
    logHistory(id, command, res.ok, res.ok ? "OK" : res.error);
    return res;
  });
}

// Create/update an employee on several devices (name, card, optional PIN). Devices run in parallel.
async function uploadEmployee(deviceIds, emp, pin) {
  const extra = ["--id", String(emp.enroll_no), "--name", String(emp.name || "")];
  if (emp.card_no) extra.push("--card", String(emp.card_no));
  if (pin) extra.push("--userpwd", String(pin));
  return Promise.all(deviceIds.map(async (did) => {
    const d = getDevice(did);
    const r = await deviceCommand(did, "adduser", extra);
    return { deviceId: did, device: d ? d.name : `#${did}`, ok: !!r.ok, error: r.error };
  }));
}

// ---------------- Push mode (device -> server) ----------------

function extractJson(buf) {
  const start = buf.indexOf(0x7b);
  const end = buf.lastIndexOf(0x7d);
  if (start === -1 || end === -1 || end < start) return null;
  try {
    return JSON.parse(buf.slice(start, end + 1).toString("utf8"));
  } catch {
    return null;
  }
}

function parseIoTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || ""));
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : String(s || "");
}

function findOrCreatePushDevice(devId, info, remoteIp) {
  const db = getDb();
  let device = db.prepare("SELECT * FROM devices WHERE device_sn = ?").get(devId);
  if (!device) {
    const r = db.prepare("INSERT INTO devices (name, mode, device_sn, status, last_seen, auto_sync) VALUES (?,?,?,?,?,1)")
      .run(`Device ${devId}`, "push", devId, "online", nowLocal());
    device = getDevice(r.lastInsertRowid);
    logHistory(device.id, "register", true, `Auto-registered from push connection${remoteIp ? ` (${remoteIp})` : ""}`);
  }
  const sets = ["status='online'", "last_seen=?"];
  const vals = [nowLocal()];
  if (info) {
    const prev = device.info_json ? safeJson(device.info_json) || {} : {};
    sets.push("info_json=?");
    vals.push(JSON.stringify(prev.sdk ? { ...info, sdk: prev.sdk } : info));
  }
  if (remoteIp && !device.ip) {
    sets.push("ip=?");
    vals.push(remoteIp);
  }
  db.prepare(`UPDATE devices SET ${sets.join(",")} WHERE id=?`).run(...vals, device.id);
  triggerHeartbeatSync(getDevice(device.id));
  return device;
}

// A push heartbeat means the device is reachable right now: download new punches over the SDK,
// at most once per HEARTBEAT_SYNC_MS, so punches appear within about a minute.
const HEARTBEAT_SYNC_MS = 60 * 1000;
function triggerHeartbeatSync(device) {
  if (!device || !device.ip || !device.enabled || !device.auto_sync) return;
  const st = state();
  if (st.running.has(device.id)) return;
  if (Date.now() - (st.lastAutoSync.get(device.id) || 0) < HEARTBEAT_SYNC_MS) return;
  st.lastAutoSync.set(device.id, Date.now());
  syncLogs(device.id).catch((e) => console.error("[heartbeat sync]", e.message));
}

// Returns true if the request was a device push request and has been handled.
function handlePushRequest(req, res) {
  const code = req.headers["request_code"];
  if (!code) return false;
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    try {
      const raw = Buffer.concat(chunks);
      const devId = String(req.headers["dev_id"] || "unknown");
      const ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
      const remoteIp = ip && ip !== "127.0.0.1" && ip !== "::1" ? ip : null;
      const data = extractJson(raw);
      if (code === "realtime_glog" && data) {
        const device = findOrCreatePushDevice(devId, null, remoteIp);
        const inserted = saveLogs(device.id, [{
          id: data.user_id, time: parseIoTime(data.io_time), verify: data.verify_mode, io: data.io_mode,
        }], "push");
        if (inserted) getDb().prepare("UPDATE devices SET last_sync=? WHERE id=?").run(nowLocal(), device.id);
      } else if (code === "receive_cmd") {
        findOrCreatePushDevice(devId, data && data.fk_info ? data.fk_info : null, remoteIp);
      } else {
        findOrCreatePushDevice(devId, null, remoteIp);
      }
    } catch (e) {
      console.error("[push] error:", e.message);
    }
    res.writeHead(200, {
      response_code: "OK",
      trans_id: req.headers["trans_id"] || "0",
      cmd_code: "",
      "Content-Length": 0,
    });
    res.end();
  });
  req.on("error", () => {});
  return true;
}

// ---------------- Status & scheduler ----------------

function listDevices() {
  ensureDeviceMeta();
  const rows = getDb().prepare(`
    SELECT d.*, (SELECT COUNT(*) FROM attendance_logs l WHERE l.device_id = d.id) AS log_count
    FROM devices d ORDER BY d.id`).all();
  const now = Date.now();
  return rows.map((d) => {
    let status = d.status;
    if (d.mode === "push") {
      const seen = d.last_seen ? new Date(d.last_seen.replace(" ", "T")).getTime() : 0;
      status = seen && now - seen < PUSH_ONLINE_WINDOW_MS ? "online" : "offline";
    }
    const info = d.info_json ? safeJson(d.info_json) : null;
    const sdk = info ? (d.mode === "push" ? info.sdk : info) : null;
    let clock_drift_minutes = null;
    if (sdk && sdk.deviceTime && sdk.checkedAt) {
      const dev = new Date(sdk.deviceTime.replace(" ", "T")).getTime();
      const srv = new Date(sdk.checkedAt.replace(" ", "T")).getTime();
      clock_drift_minutes = Math.round((dev - srv) / 60000);
    }
    return publicDevice({ ...d, status, syncing: state().running.has(d.id), info, sdk, clock_drift_minutes });
  });
}

function safeJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

async function autoSyncAll() {
  const devices = getDb().prepare("SELECT id FROM devices WHERE enabled=1 AND auto_sync=1 AND ip IS NOT NULL AND ip<>''").all();
  // Different devices sync in parallel; calls to the same device are serialized by withLock.
  // Users (names + card numbers) are refreshed from each device every USER_SYNC_MS.
  const USER_SYNC_MS = 30 * 60 * 1000;
  await Promise.all(devices.map(async (d) => {
    try {
      const r = await syncLogs(d.id);
      if (r.ok && Date.now() - (state().lastUserSync.get(d.id) || 0) > USER_SYNC_MS) await syncUsers(d.id);
    } catch (e) {
      console.error("[sync]", e.message);
    }
  }));
}

function startScheduler() {
  const st = state();
  if (st.timer) clearTimeout(st.timer);
  const tick = async () => {
    try {
      await autoSyncAll();
    } catch (e) {
      console.error("[scheduler]", e.message);
    }
    const mins = Math.max(1, Number(getSettings().sync_interval_minutes) || 5);
    st.timer = setTimeout(tick, mins * 60 * 1000);
  };
  st.timer = setTimeout(tick, 5000);
}

module.exports = {
  ensureDeviceMeta, deviceMeta, saveDeviceMeta, publicDevice,
  VERIFY_MODES, IO_MODES, getDevice, listDevices, testConnection, syncLogs, syncUsers, deviceCommand, uploadEmployee,
  handlePushRequest, startScheduler, autoSyncAll, saveLogs, ensureEmployee, sdkStatus, BRIDGES,
};
