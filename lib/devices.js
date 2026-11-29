// Device service: talks to Biomax devices through the x86 SDK bridge (pull mode),
// receives realtime pushes (push mode) and runs the background auto-sync scheduler.
const path = require("path");
const fs = require("fs");
const { execFile } = require("child_process");
const { getDb, getSettings, nowLocal } = require("./db");
const deviceUsers = require("./deviceUsers");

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
    globalThis.__biomaxDevState = {
      locks: new Map(), timer: null, running: new Set(), lastAutoSync: new Map(), lastUserSync: new Map(),
      pushFailed: new Map(), job: null,
    };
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

// Creates/updates the employee for a device user ID. Never re-creates a suppressed (deleted) ID.
function ensureEmployee(enrollNo, name, card) {
  const db = getDb();
  if (deviceUsers.isSuppressed(enrollNo)) return "suppressed";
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

// Stores punches. Punches for suppressed (deleted) IDs are held aside and never create an employee.
// Returns the number of new attendance punches; held ones are counted on saveLogs.lastHeld.
function saveLogs(deviceId, logs, source) {
  const db = getDb();
  deviceUsers.db();
  const stmt = insertLogStmt();
  let inserted = 0, held = 0;
  const tx = db.transaction((rows) => {
    for (const l of rows) {
      const uid = String(l.id);
      deviceUsers.recordPunchSeen(deviceId, uid, l.time);
      if (deviceUsers.isSuppressed(uid)) {
        held += deviceUsers.holdPunch(deviceId, l, source);
        continue;
      }
      const r = stmt.run(deviceId, uid, l.time, l.verify ?? null, l.io ?? null, source);
      if (r.changes) {
        inserted++;
        ensureEmployee(uid);
      }
    }
  });
  tx(logs);
  saveLogs.lastHeld = held;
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
      const held = saveLogs.lastHeld || 0;
      const msg = `Downloaded ${res.count} record(s), ${inserted} new${held ? `, ${held} held for deleted employee IDs` : ""}`;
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
    let created = 0, cards = 0, suppressed = 0;
    deviceUsers.db();
    const tx = getDb().transaction((users) => {
      for (const u of users) {
        deviceUsers.recordDeviceUser(id, u);
        const r = ensureEmployee(String(u.id), u.name, u.card);
        if (r === true) created++;
        else if (r === "card") cards++;
        else if (r === "suppressed") suppressed++;
      }
    });
    tx(res.users || []);
    state().lastUserSync.set(id, Date.now());
    const msg = `Found ${res.count} user(s) on device, ${created} new employee(s) added, ${cards} card number(s) updated`
      + (suppressed ? `, ${suppressed} deleted employee ID(s) kept blocked` : "");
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
// New users without a card/PIN get a random hidden PIN (--autopin) so they appear on Biomax terminals.
async function uploadEmployee(deviceIds, emp, pin) {
  const extra = ["--id", String(emp.enroll_no), "--name", String(emp.name || ""), "--autopin"];
  // card comes from the credential repository (ACTIVE RFID_CARD); falls back to the row for not-yet-saved employees
  let card = emp.card_no;
  try {
    const row = emp.id ? emp : getDb().prepare("SELECT id FROM employees WHERE enroll_no=?").get(String(emp.enroll_no));
    if (row && row.id) card = require("./credentials").activeCard(row.id) ?? (emp.id ? null : emp.card_no);
  } catch { /* credentials table not migrated yet: use the row */ }
  if (card) extra.push("--card", String(card));
  if (pin) extra.push("--userpwd", String(pin));
  return Promise.all(deviceIds.map(async (did) => {
    const d = getDevice(did);
    const r = await deviceCommand(did, "adduser", extra);
    if (r.ok) {
      state().pushFailed.delete(`${did}|${emp.enroll_no}`);
      try { deviceUsers.recordUpload(did, emp); } catch { /* mapping is informational */ }
    }
    return { deviceId: did, device: d ? d.name : `#${did}`, ok: !!r.ok, error: r.error };
  }));
}

// Copy one employee's credentials from the device they enrolled on to other devices.
// Same brand: card, PIN, fingerprints and face are copied as-is. Different brand: fingerprint/face templates
// use incompatible formats, so only name, card and PIN are copied (biometrics must be enrolled on that terminal).
async function copyEnrollment(emp, sourceId, targetIds) {
  const src = getDevice(sourceId);
  const bad = needsIp(src);
  if (bad) return { ok: false, error: `Source: ${bad.error}` };
  const enroll = String(emp.enroll_no);
  const got = await deviceCommand(sourceId, "getenroll", ["--id", enroll]);
  if (!got.ok) return { ok: false, error: `Reading from ${src.name} failed: ${got.error}` };
  if (!got.found) return { ok: false, error: `${emp.name} (${enroll}) is not enrolled on ${src.name}` };

  const card = /^\d{1,10}$/.test(got.card || "") && got.card !== "0" ? got.card : "";
  const pin = /^\d{1,8}$/.test(got.pin || "") ? got.pin : "";
  if (card && emp.card_no !== card) getDb().prepare("UPDATE employees SET card_no=? WHERE id=?").run(card, emp.id);

  const name = String(emp.name || got.name || "");
  const bio = (n, f) => [n && `${n} fingerprint${n > 1 ? "s" : ""}`, f && "face"].filter(Boolean);
  const os = require("os");
  const results = await Promise.all(targetIds.filter((t) => Number(t) !== Number(sourceId)).map(async (did) => {
    const d = getDevice(did);
    const label = d ? d.name : `#${did}`;
    if (!d) return { deviceId: did, device: label, ok: false, error: "Device not found" };
    const sameBrand = (d.brand || "biomax") === (src.brand || "biomax");
    let r, copied;
    if (sameBrand) {
      const file = path.join(os.tmpdir(), `enroll-${process.pid}-${Date.now()}-${did}.txt`);
      fs.writeFileSync(file, (got.items || []).join("\n"), "ascii");
      const extra = ["--id", enroll, "--name", name, "--file", file];
      if (d.brand === "zkteco") {
        if (card) extra.push("--card", card);
        if (pin) extra.push("--userpwd", pin);
        extra.push("--privilege", String(got.privilege || 0));
      }
      try { r = await deviceCommand(did, "putenroll", extra); } finally { fs.rmSync(file, { force: true }); }
      copied = [card && "card", pin && "PIN", ...bio(got.fingers, got.faces)].filter(Boolean);
    } else {
      const extra = ["--id", enroll, "--name", name, "--autopin"];
      if (card) extra.push("--card", card);
      if (pin) extra.push("--userpwd", pin);
      r = await deviceCommand(did, "adduser", extra);
      copied = ["name", card && "card", pin && "PIN"].filter(Boolean);
    }
    if (r.ok) state().pushFailed.delete(`${did}|${enroll}`);
    const skipped = !sameBrand && (got.fingers || got.faces)
      ? `${bio(got.fingers, got.faces).join(" and ")} not copied: ${src.brand === "zkteco" ? "ZKTeco" : "BioMax"} and ${d.brand === "zkteco" ? "ZKTeco" : "BioMax"} templates are not compatible, enroll them on this terminal`
      : "";
    return {
      deviceId: did, device: label, ok: !!r.ok,
      error: r.ok ? undefined : r.error,
      note: r.ok ? [`Copied ${copied.join(", ") || "user"}`, r.warnings, skipped].filter(Boolean).join(". ") : undefined,
    };
  }));
  return {
    ok: results.every((x) => x.ok), results,
    source: { device: src.name, card, pin: !!pin, fingers: got.fingers || 0, faces: got.faces || 0 },
  };
}

// Upload many employees to one device over a single connection (Biomax batch command; ZKTeco one by one).
// emps: [{enroll_no, name, card_no, pin?}]. Returns [{enroll_no, ok, error}].
async function uploadBatch(deviceId, emps) {
  const device = getDevice(deviceId);
  const bad = needsIp(device);
  if (bad) return emps.map((e) => ({ enroll_no: e.enroll_no, ok: false, error: bad.error }));
  if (device.brand === "zkteco") {
    const out = [];
    for (const e of emps) {
      const r = await uploadEmployee([deviceId], e, e.pin);
      out.push({ enroll_no: e.enroll_no, ok: r[0].ok, error: r[0].error });
    }
    return out;
  }
  const os = require("os");
  const results = [];
  const CHUNK = 200; // keeps each bridge run well inside its timeout
  for (let i = 0; i < emps.length; i += CHUNK) {
    const chunk = emps.slice(i, i + CHUNK);
    const file = path.join(os.tmpdir(), `biomax-batch-${process.pid}-${Date.now()}-${i}.jsonl`);
    fs.writeFileSync(file, chunk.map((e) => JSON.stringify({
      id: String(e.enroll_no), name: String(e.name || ""), card: String(e.card_no || ""), pin: String(e.pin || ""),
    })).join("\n"), "utf8");
    try {
      const res = await withLock(deviceId, () => runBridge(device, "addusers", ["--file", file], 600000));
      markResult(device, res);
      if (!res.ok) {
        chunk.forEach((e) => results.push({ enroll_no: e.enroll_no, ok: false, error: res.error }));
        continue;
      }
      const byId = new Map((res.results || []).map((r) => [String(r.id), r]));
      for (const e of chunk) {
        const r = byId.get(String(e.enroll_no));
        results.push({ enroll_no: e.enroll_no, ok: !!(r && r.ok), error: r ? r.error : "No result from device" });
      }
    } finally {
      try { fs.unlinkSync(file); } catch {}
    }
  }
  const ok = results.filter((r) => r.ok).length;
  logHistory(deviceId, "upload", ok === results.length, `Uploaded ${ok} of ${results.length} employee(s)`, ok);
  for (const r of results) {
    if (r.ok) state().pushFailed.delete(`${deviceId}|${r.enroll_no}`);
    else state().pushFailed.set(`${deviceId}|${r.enroll_no}`, Date.now());
  }
  return results;
}

// Background upload job (one at a time) so large imports don't block the request.
function startUploadJob(employees, deviceIds, label) {
  const st = state();
  if (st.job && st.job.running) return { ok: false, error: "Another upload is still running", job: st.job };
  const names = Object.fromEntries(getDb().prepare("SELECT id, name FROM devices").all().map((d) => [d.id, d.name]));
  const job = {
    id: Date.now(), label: label || "Upload", running: true, started_at: nowLocal(), finished_at: null,
    total: employees.length * deviceIds.length, done: 0, ok: 0,
    devices: deviceIds.map((id) => ({ id, name: names[id] || `#${id}`, done: 0, ok: 0, total: employees.length })),
    failures: [],
  };
  st.job = job;
  (async () => {
    await Promise.all(deviceIds.map(async (did, idx) => {
      const res = await uploadBatch(did, employees);
      const dv = job.devices[idx];
      for (const r of res) {
        dv.done++; job.done++;
        if (r.ok) { dv.ok++; job.ok++; } else if (job.failures.length < 200) job.failures.push({ device: dv.name, enroll_no: r.enroll_no, error: r.error });
      }
    }));
  })().catch((e) => job.failures.push({ device: "-", enroll_no: "-", error: e.message }))
    .finally(() => { job.running = false; job.finished_at = nowLocal(); });
  return { ok: true, job };
}

function getUploadJob() {
  return state().job || null;
}

// Keep devices in step with the app: upload active employees missing from a device.
// deviceUserIds = enroll numbers currently on the device. Failed uploads are retried after PUSH_RETRY_MS.
const PUSH_RETRY_MS = 6 * 60 * 60 * 1000;
async function pushMissingEmployees(deviceId, deviceUserIds) {
  if (getSettings().auto_push_employees === "0") return { ok: true, pushed: 0 };
  const onDevice = new Set((deviceUserIds || []).map(String));
  const st = state();
  const missing = getDb().prepare("SELECT enroll_no, name, card_no FROM employees WHERE active=1").all()
    .filter((e) => !onDevice.has(String(e.enroll_no)))
    .filter((e) => Date.now() - (st.pushFailed.get(`${deviceId}|${e.enroll_no}`) || 0) > PUSH_RETRY_MS);
  if (!missing.length) return { ok: true, pushed: 0 };
  const res = await uploadBatch(deviceId, missing);
  return { ok: true, pushed: res.filter((r) => r.ok).length, failed: res.filter((r) => !r.ok).length };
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
      if (r.ok && Date.now() - (state().lastUserSync.get(d.id) || 0) > USER_SYNC_MS) {
        const u = await syncUsers(d.id);
        // then push employees that exist in the app but not on this device
        if (u.ok && !(state().job && state().job.running)) await pushMissingEmployees(d.id, (u.users || []).map((x) => x.id));
      }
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
  uploadBatch, startUploadJob, getUploadJob, pushMissingEmployees, copyEnrollment,
  handlePushRequest, startScheduler, autoSyncAll, saveLogs, ensureEmployee, sdkStatus, BRIDGES,
};
