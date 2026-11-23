// Shift roster: per-employee, per-date shift (or day off) that overrides the employee's default shift.
// Tables/columns are added on first use, so older databases keep working.
const { getDb } = require("./db");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;
const MAX_CELLS = 20000;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return ymd(x); };

function bad(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

function ensureRoster() {
  const db = getDb();
  if (globalThis.__rosterSchema) return db;
  const cols = db.prepare("PRAGMA table_info(shifts)").all().map((c) => c.name);
  if (!cols.includes("break_minutes")) db.exec("ALTER TABLE shifts ADD COLUMN break_minutes INTEGER DEFAULT 0");
  if (!cols.includes("color")) db.exec("ALTER TABLE shifts ADD COLUMN color TEXT");
  db.exec(`
    CREATE TABLE IF NOT EXISTS shift_roster (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      shift_id INTEGER REFERENCES shifts(id) ON DELETE CASCADE,
      is_off INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(employee_id, date)
    );
    CREATE INDEX IF NOT EXISTS idx_roster_date ON shift_roster(date);
  `);
  globalThis.__rosterSchema = true;
  return db;
}

function dateRange(from, to) {
  const out = [];
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) out.push(d);
  return out;
}

function checkRange(from, to) {
  if (!DATE.test(from || "") || !DATE.test(to || "")) throw bad("Pick a from and to date");
  if (to < from) throw bad("'To' must be on or after 'From'");
  const days = dateRange(from, to).length;
  if (days > MAX_DAYS) throw bad(`Pick at most ${MAX_DAYS} days at a time`);
  return days;
}

// Map "employeeId|date" -> {shift_id, is_off} for the range (empty map if nothing rostered)
function rosterMap(from, to, employeeIds) {
  const db = ensureRoster();
  const args = [from, to];
  let sql = "SELECT employee_id, date, shift_id, is_off FROM shift_roster WHERE date BETWEEN ? AND ?";
  if (employeeIds?.length) { sql += ` AND employee_id IN (${employeeIds.map(() => "?").join(",")})`; args.push(...employeeIds); }
  return new Map(db.prepare(sql).all(...args).map((r) => [`${r.employee_id}|${r.date}`, r]));
}

// Absolute minutes window of a shift on a given day (overnight shifts end the next day).
function window(shift, date) {
  const base = (new Date(`${date}T00:00:00`).getTime() / 60000);
  const start = base + toMin(shift.start_time);
  let end = base + toMin(shift.end_time);
  if (end <= start) end += 1440;
  return [start, end];
}

/**
 * Assign a shift (or day off) to employees over a date range.
 * opts: {employee_ids, from, to, shift_id | off, weekdays?: [0-6], overwrite?: bool}
 * Guardrails: range/size limits, existing entries kept unless overwrite, and no assignment that would
 * overlap the employee's previous or next day's shift (e.g. a night shift followed by an early shift).
 */
function assign(opts, by) {
  const db = ensureRoster();
  const ids = [...new Set((opts.employee_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) throw bad("Select at least one employee");
  checkRange(opts.from, opts.to);
  const off = !!opts.off;
  const shifts = new Map(db.prepare("SELECT * FROM shifts").all().map((s) => [s.id, s]));
  const shift = off ? null : shifts.get(Number(opts.shift_id));
  if (!off && !shift) throw bad("Pick a shift (or Day off)");
  const weekdays = Array.isArray(opts.weekdays) && opts.weekdays.length ? opts.weekdays.map(Number) : [0, 1, 2, 3, 4, 5, 6];
  const dates = dateRange(opts.from, opts.to).filter((d) => weekdays.includes(new Date(`${d}T00:00:00`).getDay()));
  if (!dates.length) throw bad("No dates match the selected weekdays");
  if (ids.length * dates.length > MAX_CELLS) throw bad(`That is ${ids.length * dates.length} roster cells; assign at most ${MAX_CELLS} at a time`);

  const emps = new Map(db.prepare(`SELECT id, name, shift_id FROM employees WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids).map((e) => [e.id, e]));
  if (emps.size !== ids.length) throw bad("Some selected employees no longer exist");
  const existing = rosterMap(addDays(opts.from, -1), addDays(opts.to, 1), ids);
  const planned = new Map();
  for (const id of ids) for (const d of dates) planned.set(`${id}|${d}`, off ? { is_off: 1, shift_id: null } : { is_off: 0, shift_id: shift.id });

  const effective = (empId, d) => {
    const k = `${empId}|${d}`;
    const r = planned.get(k) || existing.get(k);
    if (r) return r.is_off ? null : shifts.get(r.shift_id) || null;
    return shifts.get(emps.get(empId).shift_id) || null;
  };

  const result = { created: 0, updated: 0, skipped: 0, conflicts: [] };
  const upsert = db.prepare(`INSERT INTO shift_roster (employee_id, date, shift_id, is_off, created_by) VALUES (?,?,?,?,?)
    ON CONFLICT(employee_id, date) DO UPDATE SET shift_id=excluded.shift_id, is_off=excluded.is_off, created_by=excluded.created_by, created_at=datetime('now','localtime')`);

  db.transaction(() => {
    for (const id of ids) {
      for (const d of dates) {
        const k = `${id}|${d}`;
        const had = existing.get(k);
        if (had && !opts.overwrite) { result.skipped++; planned.delete(k); continue; }
        if (shift) {
          const [s, e] = window(shift, d);
          const prev = effective(id, addDays(d, -1));
          const next = effective(id, addDays(d, 1));
          const clash = (prev && window(prev, addDays(d, -1))[1] > s && `overlaps ${prev.name} on the previous day`)
            || (next && window(next, addDays(d, 1))[0] < e && `overlaps ${next.name} on the next day`);
          if (clash) {
            planned.delete(k);
            result.skipped++;
            if (result.conflicts.length < 50) result.conflicts.push({ employee: emps.get(id).name, date: d, reason: clash });
            continue;
          }
        }
        upsert.run(id, d, off ? null : shift.id, off ? 1 : 0, by);
        had ? result.updated++ : result.created++;
      }
    }
  })();
  return result;
}

function clear(opts) {
  const db = ensureRoster();
  const ids = [...new Set((opts.employee_ids || []).map(Number).filter(Boolean))];
  if (!ids.length) throw bad("Select at least one employee");
  checkRange(opts.from, opts.to);
  const r = db.prepare(`DELETE FROM shift_roster WHERE date BETWEEN ? AND ? AND employee_id IN (${ids.map(() => "?").join(",")})`)
    .run(opts.from, opts.to, ...ids);
  return { removed: r.changes };
}

module.exports = { ensureRoster, rosterMap, assign, clear, checkRange, dateRange, addDays, window, MAX_DAYS };
