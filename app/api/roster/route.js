import { api, body, currentAdmin } from "@/lib/api";
import { ensureRoster, rosterMap, assign, clear, checkRange, dateRange } from "@/lib/roster";
import { employeeWhere, dimensionOptions } from "@/lib/employeeFilter";

export const dynamic = "force-dynamic";

// GET ?from&to&page&pageSize + employee filters (q, branch, department, category, location)
// -> employees (paged) with their default shift and roster entries for each date
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const from = p.get("from"), to = p.get("to");
  checkRange(from, to);
  const db = ensureRoster();
  const w = employeeWhere({ get: (k) => (k === "status" ? "working" : p.get(k)) });
  const total = db.prepare(`SELECT COUNT(*) c FROM employees e WHERE ${w.sql}`).get(...w.args).c;
  const pageSize = Math.min(100, Math.max(5, Number(p.get("pageSize")) || 25));
  const page = Math.max(1, Number(p.get("page")) || 1);
  const employees = db.prepare(`SELECT e.id, e.enroll_no, e.name, e.department, e.branch, e.designation, e.shift_id FROM employees e
    WHERE ${w.sql} ORDER BY e.name COLLATE NOCASE LIMIT ? OFFSET ?`).all(...w.args, pageSize, (page - 1) * pageSize);
  const map = rosterMap(from, to, employees.map((e) => e.id));
  const days = dateRange(from, to);
  const rows = employees.map((e) => ({
    ...e,
    cells: Object.fromEntries(days.map((d) => {
      const r = map.get(`${e.id}|${d}`);
      return [d, r ? (r.is_off ? { off: 1 } : { shift_id: r.shift_id }) : null];
    })),
  }));
  return { ok: true, from, to, days, rows, total, page, pageSize, options: dimensionOptions(db),
    weekly_off: String((db.prepare("SELECT value FROM settings WHERE key='weekly_off'").get() || {}).value || "").split(",").filter(Boolean).map(Number),
    holidays: db.prepare("SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?").all(from, to) };
});

// POST {action: "assign", employee_ids, from, to, shift_id | off, weekdays?, overwrite?}
//      {action: "clear", employee_ids, from, to}
export const POST = api(async (req) => {
  const b = await body(req);
  const admin = await currentAdmin();
  if (b.action === "clear") return { ok: true, ...clear(b) };
  return { ok: true, ...assign(b, admin.username) };
});
