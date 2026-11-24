// Cross-device user mapping and deleted-employee suppression.
//
// The device user ID (PIN / enroll number) is the same on every terminal and equals employees.enroll_no.
// - device_users: one row per (device, user ID) seen through user import or punches. Metadata only:
//   name/card/privilege/enabled as reported by the device. No biometric templates are stored or read.
// - suppressed_ids: user IDs of deleted employees. While an ID is suppressed, punches and user imports for it
//   never re-create an employee; its punches are held in suppressed_punches instead of attendance_logs.
// Tables are created lazily and idempotently.
const { getDb, nowLocal } = require("./db");

function db() {
  const d = getDb();
  if (!globalThis.__deviceUserTables) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS device_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        name_on_device TEXT,
        card_last4 TEXT,
        privilege INTEGER,
        enabled INTEGER,
        source TEXT,                       -- users (imported from device) | punch (seen in a punch) | upload (sent by this server)
        first_seen TEXT DEFAULT (datetime('now','localtime')),
        last_seen TEXT,
        last_user_sync TEXT,
        last_punch TEXT,
        UNIQUE(device_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_device_users_user ON device_users(user_id);
      CREATE TABLE IF NOT EXISTS suppressed_ids (
        user_id TEXT PRIMARY KEY,
        former_employee_id INTEGER,
        former_name TEXT,
        former_department TEXT,
        reason TEXT,
        suppressed_by TEXT,
        suppressed_at TEXT DEFAULT (datetime('now','localtime'))
      );
      CREATE TABLE IF NOT EXISTS suppressed_punches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
        user_id TEXT NOT NULL,
        punch_time TEXT NOT NULL,
        verify_mode INTEGER,
        io_mode INTEGER,
        source TEXT,
        received_at TEXT DEFAULT (datetime('now','localtime')),
        UNIQUE(device_id, user_id, punch_time)
      );
      CREATE INDEX IF NOT EXISTS idx_supp_punch_user ON suppressed_punches(user_id);
    `);
    globalThis.__deviceUserTables = true;
  }
  return d;
}

// Suppressed IDs are checked on every punch, so keep a small cache (refreshed on change or every 30 s).
// It lives on globalThis because Next.js route bundles and the device push server load separate copies of
// this module; a per-module cache would let the push receiver act on a stale list after a delete/unblock.
if (!globalThis.__suppressedCache) globalThis.__suppressedCache = { at: 0, set: new Set() };
const cache = globalThis.__suppressedCache;
function suppressedSet() {
  if (Date.now() - cache.at > 30000) {
    cache.set = new Set(db().prepare("SELECT user_id FROM suppressed_ids").all().map((r) => r.user_id));
    cache.at = Date.now();
  }
  return cache.set;
}
const invalidate = () => { cache.at = 0; };
const isSuppressed = (userId) => suppressedSet().has(String(userId));

const last4 = (card) => (card && /^\d{1,10}$/.test(String(card)) && String(card) !== "0" ? String(card).slice(-4) : null);

// Called for every user returned by a device's user list.
function recordDeviceUser(deviceId, u) {
  db().prepare(`INSERT INTO device_users (device_id, user_id, name_on_device, card_last4, privilege, enabled, source, last_seen, last_user_sync)
    VALUES (@device_id, @user_id, @name, @card, @privilege, @enabled, 'users', @now, @now)
    ON CONFLICT(device_id, user_id) DO UPDATE SET name_on_device=COALESCE(excluded.name_on_device, name_on_device),
      card_last4=COALESCE(excluded.card_last4, card_last4), privilege=COALESCE(excluded.privilege, privilege),
      enabled=COALESCE(excluded.enabled, enabled), source='users', last_seen=excluded.last_seen, last_user_sync=excluded.last_user_sync`)
    .run({ device_id: deviceId, user_id: String(u.id), name: u.name ? String(u.name).trim() || null : null, card: last4(u.card),
      privilege: u.privilege ?? u.priv ?? null, enabled: u.enabled === undefined || u.enabled === null ? null : (u.enabled ? 1 : 0), now: nowLocal() });
}

// Called when this server uploads an employee to a device.
function recordUpload(deviceId, emp) {
  db().prepare(`INSERT INTO device_users (device_id, user_id, name_on_device, card_last4, source, last_seen) VALUES (?,?,?,?, 'upload', ?)
    ON CONFLICT(device_id, user_id) DO UPDATE SET name_on_device=excluded.name_on_device, card_last4=COALESCE(excluded.card_last4, card_last4), last_seen=excluded.last_seen`)
    .run(deviceId, String(emp.enroll_no), emp.name || null, last4(emp.card_no), nowLocal());
}

// Called for every punch (new or already stored) so the mapping knows where each ID punches.
function recordPunchSeen(deviceId, userId, punchTime) {
  if (!deviceId) return;
  db().prepare(`INSERT INTO device_users (device_id, user_id, source, last_seen, last_punch) VALUES (?,?, 'punch', ?, ?)
    ON CONFLICT(device_id, user_id) DO UPDATE SET last_seen=excluded.last_seen,
      last_punch=CASE WHEN last_punch IS NULL OR excluded.last_punch > last_punch THEN excluded.last_punch ELSE last_punch END`)
    .run(deviceId, String(userId), nowLocal(), punchTime);
}

// Hold a punch for a suppressed ID instead of storing it as attendance.
function holdPunch(deviceId, l, source) {
  return db().prepare(`INSERT OR IGNORE INTO suppressed_punches (device_id, user_id, punch_time, verify_mode, io_mode, source)
    VALUES (?,?,?,?,?,?)`).run(deviceId, String(l.id), l.time, l.verify ?? null, l.io ?? null, source).changes;
}

function suppress(emp, by, reason = "Employee deleted") {
  db().prepare(`INSERT INTO suppressed_ids (user_id, former_employee_id, former_name, former_department, reason, suppressed_by)
    VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET former_employee_id=excluded.former_employee_id, former_name=excluded.former_name,
    former_department=excluded.former_department, reason=excluded.reason, suppressed_by=excluded.suppressed_by, suppressed_at=datetime('now','localtime')`)
    .run(String(emp.enroll_no), emp.id || null, emp.name || null, emp.department || null, reason, by || null);
  invalidate();
}

// Clear suppression. restore=true moves held punches into attendance_logs (for an intentional re-enrollment
// of the same person); otherwise they stay held so they can't be attributed to someone new.
function unsuppress(userId, { restore = false } = {}) {
  const d = db();
  const id = String(userId);
  let restored = 0;
  d.transaction(() => {
    d.prepare("DELETE FROM suppressed_ids WHERE user_id=?").run(id);
    if (restore) {
      restored = d.prepare(`INSERT OR IGNORE INTO attendance_logs (device_id, enroll_no, punch_time, verify_mode, io_mode, source, note)
        SELECT device_id, user_id, punch_time, verify_mode, io_mode, source, 'Restored after suppression' FROM suppressed_punches WHERE user_id=?`).run(id).changes;
      d.prepare("DELETE FROM suppressed_punches WHERE user_id=?").run(id);
    }
  })();
  invalidate();
  return { restored };
}

function suppressedInfo(userId) {
  return db().prepare(`SELECT s.*, (SELECT COUNT(*) FROM suppressed_punches p WHERE p.user_id=s.user_id) AS held_punches,
    (SELECT MAX(punch_time) FROM suppressed_punches p WHERE p.user_id=s.user_id) AS last_held_punch FROM suppressed_ids s WHERE s.user_id=?`).get(String(userId)) || null;
}

// state: suppressed > linked (an employee has this code) > unlinked
const STATE_SQL = `CASE WHEN s.user_id IS NOT NULL THEN 'suppressed' WHEN e.id IS NOT NULL THEN 'linked' ELSE 'unlinked' END`;

// Mapping rows for one or all devices, with filters. Returns counts per state.
function listMappings({ deviceId, state, q, limit = 500 } = {}) {
  const d = db();
  const where = [], args = [];
  if (Number(deviceId)) { where.push("du.device_id = ?"); args.push(Number(deviceId)); }
  if (q) { where.push("(du.user_id LIKE ? OR IFNULL(du.name_on_device,'') LIKE ? OR IFNULL(e.name,'') LIKE ? OR IFNULL(s.former_name,'') LIKE ?)"); args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  const base = `FROM device_users du JOIN devices dv ON dv.id = du.device_id
    LEFT JOIN employees e ON e.enroll_no = du.user_id LEFT JOIN suppressed_ids s ON s.user_id = du.user_id`;
  const counts = { linked: 0, unlinked: 0, suppressed: 0 };
  for (const r of d.prepare(`SELECT ${STATE_SQL} st, COUNT(*) n ${base} ${where.length ? "WHERE " + where.join(" AND ") : ""} GROUP BY st`).all(...args)) counts[r.st] = r.n;
  if (["linked", "unlinked", "suppressed"].includes(state)) { where.push(`${STATE_SQL} = ?`); args.push(state); }
  const rows = d.prepare(`SELECT du.*, dv.name AS device_name, dv.brand, dv.mode, dv.status AS device_status, dv.last_seen AS device_last_seen,
      dv.last_sync AS device_last_sync, e.id AS employee_id, e.name AS employee_name, e.active AS employee_active,
      s.former_name, s.suppressed_at, s.suppressed_by, ${STATE_SQL} AS state,
      (SELECT COUNT(*) FROM suppressed_punches p WHERE p.user_id = du.user_id AND p.device_id = du.device_id) AS held_punches
    ${base} ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY CASE ${STATE_SQL} WHEN 'suppressed' THEN 0 WHEN 'unlinked' THEN 1 ELSE 2 END, CAST(du.user_id AS INTEGER), du.user_id, dv.name
    LIMIT ?`).all(...args, limit);
  const suppressed = d.prepare(`SELECT s.*, (SELECT COUNT(*) FROM suppressed_punches p WHERE p.user_id=s.user_id) AS held_punches,
      (SELECT MAX(punch_time) FROM suppressed_punches p WHERE p.user_id=s.user_id) AS last_held_punch,
      (SELECT COUNT(*) FROM device_users du WHERE du.user_id=s.user_id) AS devices
    FROM suppressed_ids s ORDER BY s.suppressed_at DESC`).all();
  return { rows, counts, suppressed };
}

function mappingsForUser(userId) {
  return new Map(db().prepare("SELECT * FROM device_users WHERE user_id=?").all(String(userId)).map((r) => [r.device_id, r]));
}

module.exports = { db, isSuppressed, recordDeviceUser, recordUpload, recordPunchSeen, holdPunch, suppress, unsuppress, suppressedInfo, listMappings, mappingsForUser };
