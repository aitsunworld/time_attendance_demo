// Leave and attendance-regularization requests: tables, rules and approval side effects.
// Tables are created on first use so existing databases need no manual migration.
const { getDb, getSettings, nowLocal } = require("./db");

const STATUSES = ["pending", "approved", "rejected", "cancelled"];
const REG_KINDS = {
  missed_in: "Missed punch-in",
  missed_out: "Missed punch-out",
  missed_both: "Missed both punches",
  wrong_time: "Wrong punch time",
  on_duty: "On duty / field work",
};

function db() {
  const d = getDb();
  if (!globalThis.__requestTables) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS leave_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        paid INTEGER DEFAULT 1,
        active INTEGER DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS leave_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
        from_date TEXT NOT NULL,
        to_date TEXT NOT NULL,
        half_day INTEGER DEFAULT 0,
        days REAL NOT NULL,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        decided_by TEXT,
        decided_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );
      CREATE INDEX IF NOT EXISTS idx_leave_emp ON leave_requests(employee_id, from_date);
      CREATE INDEX IF NOT EXISTS idx_leave_status ON leave_requests(status);
      CREATE TABLE IF NOT EXISTS regularization_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        kind TEXT NOT NULL,
        in_time TEXT,
        out_time TEXT,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        decided_by TEXT,
        decided_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );
      CREATE INDEX IF NOT EXISTS idx_reg_status ON regularization_requests(status);
    `);
    if (!d.prepare("SELECT 1 FROM leave_types LIMIT 1").get()) {
      const ins = d.prepare("INSERT INTO leave_types (code, name, paid) VALUES (?,?,?)");
      for (const [c, n, p] of [["CL", "Casual leave", 1], ["SL", "Sick leave", 1], ["EL", "Earned leave", 1], ["CO", "Comp-off", 1], ["LOP", "Leave without pay", 0]]) ins.run(c, n, p);
    }
    globalThis.__requestTables = true;
  }
  return d;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function bad(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

// Working days in a range: weekly offs and holidays are not counted.
function leaveDays(from, to, halfDay) {
  const weekly = String(getSettings().weekly_off || "").split(",").filter((x) => x !== "").map(Number);
  const hol = new Set(db().prepare("SELECT date FROM holidays WHERE date BETWEEN ? AND ?").all(from, to).map((h) => h.date));
  let n = 0;
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  for (let guard = 0; d <= end && guard < 400; guard++, d.setDate(d.getDate() + 1)) {
    if (!weekly.includes(d.getDay()) && !hol.has(ymd(d))) n++;
  }
  return halfDay ? Math.min(n, 1) * 0.5 : n;
}

function createLeave(b, by) {
  const d = db();
  const emp = d.prepare("SELECT id, active FROM employees WHERE id=?").get(Number(b.employee_id));
  if (!emp) throw bad("Select an employee");
  const type = d.prepare("SELECT id FROM leave_types WHERE id=? AND active=1").get(Number(b.leave_type_id));
  if (!type) throw bad("Select a leave type");
  const from = String(b.from_date || ""), to = String(b.to_date || b.from_date || "");
  if (!DATE.test(from) || !DATE.test(to)) throw bad("Pick the leave dates");
  if (to < from) throw bad("'To' date must be on or after 'From' date");
  const half = b.half_day && from === to ? 1 : 0;
  const days = leaveDays(from, to, half);
  if (!days) throw bad("These dates are all weekly offs or holidays");
  const clash = d.prepare(`SELECT id, from_date, to_date FROM leave_requests WHERE employee_id=? AND status IN ('pending','approved')
    AND from_date <= ? AND to_date >= ?`).get(emp.id, to, from);
  if (clash) throw bad(`Overlaps leave request #${clash.id} (${clash.from_date} – ${clash.to_date})`);
  const r = d.prepare(`INSERT INTO leave_requests (employee_id, leave_type_id, from_date, to_date, half_day, days, reason, created_by)
    VALUES (?,?,?,?,?,?,?,?)`).run(emp.id, type.id, from, to, half, days, String(b.reason || "").trim() || null, by);
  return { id: r.lastInsertRowid, days };
}

function createRegularization(b, by) {
  const d = db();
  const emp = d.prepare("SELECT id FROM employees WHERE id=?").get(Number(b.employee_id));
  if (!emp) throw bad("Select an employee");
  const date = String(b.date || "");
  if (!DATE.test(date)) throw bad("Pick the date to correct");
  if (date > ymd(new Date())) throw bad("You can't regularize a future date");
  if (!REG_KINDS[b.kind]) throw bad("Pick what needs correcting");
  const inT = String(b.in_time || "").trim(), outT = String(b.out_time || "").trim();
  const needIn = ["missed_in", "missed_both", "wrong_time", "on_duty"].includes(b.kind);
  const needOut = ["missed_out", "missed_both", "on_duty"].includes(b.kind);
  if (needIn && !TIME.test(inT)) throw bad("Enter the in time (HH:MM)");
  if (needOut && !TIME.test(outT)) throw bad("Enter the out time (HH:MM)");
  if (inT && outT && TIME.test(inT) && TIME.test(outT) && outT <= inT) throw bad("Out time must be after in time");
  if (!String(b.reason || "").trim()) throw bad("A reason is required");
  const dup = d.prepare("SELECT id FROM regularization_requests WHERE employee_id=? AND date=? AND status='pending'").get(emp.id, date);
  if (dup) throw bad(`There is already a pending request (#${dup.id}) for this date`);
  const r = d.prepare(`INSERT INTO regularization_requests (employee_id, date, kind, in_time, out_time, reason, created_by)
    VALUES (?,?,?,?,?,?,?)`).run(emp.id, date, b.kind, TIME.test(inT) ? inT : null, TIME.test(outT) ? outT : null, String(b.reason).trim(), by);
  return { id: r.lastInsertRowid };
}

// Regularization punches are stored as manual punches tagged with the request id so they can be undone.
const regTag = (id) => `Regularization #${id}`;

function decide(table, id, action, note, by) {
  const d = db();
  const row = d.prepare(`SELECT * FROM ${table} WHERE id=?`).get(Number(id));
  if (!row) throw bad("Request not found");
  const next = { approve: "approved", reject: "rejected", cancel: "cancelled" }[action];
  if (!next) throw bad("Unknown action");
  if ((action === "approve" || action === "reject") && row.status !== "pending") throw bad(`Only pending requests can be ${next}; this one is ${row.status}`);
  if (action === "cancel" && !["pending", "approved"].includes(row.status)) throw bad(`A ${row.status} request can't be cancelled`);
  if (action === "reject" && !String(note || "").trim()) throw bad("Add a reason for rejecting");

  d.transaction(() => {
    if (table === "regularization_requests") {
      const emp = d.prepare("SELECT enroll_no FROM employees WHERE id=?").get(row.employee_id);
      if (action === "approve" && emp) {
        const ins = d.prepare(`INSERT OR IGNORE INTO attendance_logs (device_id, enroll_no, punch_time, verify_mode, io_mode, source, note)
          VALUES (NULL, ?, ?, NULL, ?, 'manual', ?)`);
        if (row.in_time) ins.run(emp.enroll_no, `${row.date} ${row.in_time}:00`, 1, regTag(row.id));
        if (row.out_time) ins.run(emp.enroll_no, `${row.date} ${row.out_time}:00`, 2, regTag(row.id));
      }
      if (action === "cancel" && row.status === "approved") {
        d.prepare("DELETE FROM attendance_logs WHERE source='manual' AND note=?").run(regTag(row.id));
      }
    }
    d.prepare(`UPDATE ${table} SET status=?, decision_note=?, decided_by=?, decided_at=? WHERE id=?`)
      .run(next, String(note || "").trim() || null, by, nowLocal(), row.id);
  })();
  return { ok: true, status: next };
}

// Shared list query for both request tables.
function listRequests(table, p) {
  const d = db();
  const where = [];
  const args = [];
  const status = p.get("status");
  if (STATUSES.includes(status)) { where.push("r.status = ?"); args.push(status); }
  const q = (p.get("q") || "").trim();
  if (q) { where.push("(e.name LIKE ? OR e.enroll_no LIKE ? OR IFNULL(e.department,'') LIKE ?)"); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const from = p.get("from"), to = p.get("to");
  const dateCol = table === "leave_requests" ? ["r.to_date", "r.from_date"] : ["r.date", "r.date"];
  if (DATE.test(from || "")) { where.push(`${dateCol[0]} >= ?`); args.push(from); }
  if (DATE.test(to || "")) { where.push(`${dateCol[1]} <= ?`); args.push(to); }
  if (table === "leave_requests" && Number(p.get("type"))) { where.push("r.leave_type_id = ?"); args.push(Number(p.get("type"))); }
  if (table === "regularization_requests" && REG_KINDS[p.get("kind")]) { where.push("r.kind = ?"); args.push(p.get("kind")); }
  // counts per status ignore the status filter itself
  const baseNoStatus = where.filter((w) => w !== "r.status = ?");
  const argsNoStatus = STATUSES.includes(status) ? args.filter((_, i) => i !== 0) : args;
  const join = `FROM ${table} r JOIN employees e ON e.id = r.employee_id ${table === "leave_requests" ? "JOIN leave_types t ON t.id = r.leave_type_id" : ""}`;
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const c of d.prepare(`SELECT r.status, COUNT(*) n ${join} ${baseNoStatus.length ? "WHERE " + baseNoStatus.join(" AND ") : ""} GROUP BY r.status`).all(...argsNoStatus)) counts[c.status] = c.n;
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = d.prepare(`SELECT COUNT(*) c ${join} ${w}`).get(...args).c;
  const limit = Math.min(200, Number(p.get("limit")) || 25);
  const page = Math.max(1, Number(p.get("page")) || 1);
  const order = status === "pending" ? "r.created_at ASC, r.id ASC" : "r.created_at DESC, r.id DESC";
  const extra = table === "leave_requests" ? ", t.code AS type_code, t.name AS type_name, t.paid" : "";
  const rows = d.prepare(`SELECT r.*, e.name AS employee_name, e.enroll_no, e.department, e.designation ${extra} ${join} ${w}
    ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  return { rows, total, page, limit, counts };
}

module.exports = { db, STATUSES, REG_KINDS, leaveDays, createLeave, createRegularization, decide, listRequests, ymd };
