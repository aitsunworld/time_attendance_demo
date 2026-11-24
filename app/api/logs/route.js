import { api, body, badRequest, csvResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { seqCte, decorate } from "@/lib/punch";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const where = [];
  const args = [];
  // the date range is applied inside the CTE (whole days), so seq is still correct per day
  const cte = seqCte(p.get("from"), p.get("to"));
  if (p.get("deviceId")) { where.push("l.device_id = ?"); args.push(Number(p.get("deviceId"))); }
  if (p.get("enroll")) { where.push("l.enroll_no = ?"); args.push(p.get("enroll")); }
  if (["pull", "push", "manual", "import"].includes(p.get("source"))) { where.push("l.source = ?"); args.push(p.get("source")); }
  if (p.get("unknown") === "1") where.push("e.id IS NULL");
  if (p.get("q")) { where.push("(e.name LIKE ? OR l.enroll_no LIKE ?)"); args.push(`%${p.get("q")}%`, `%${p.get("q")}%`); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const base = `FROM lseq l LEFT JOIN employees e ON e.enroll_no = l.enroll_no LEFT JOIN devices d ON d.id = l.device_id ${w}`;
  const db = getDb();
  const total = db.prepare(`${cte.sql} SELECT COUNT(*) c ${base}`).get(...cte.args, ...args).c;
  const csv = p.get("format") === "csv";
  const limit = csv ? 1000000 : Math.min(500, Number(p.get("limit")) || 50);
  const page = Math.max(1, Number(p.get("page")) || 1);
  const rows = db.prepare(`${cte.sql} SELECT l.*, e.name AS employee_name, e.department, e.card_no, d.name AS device_name ${base}
    ORDER BY l.punch_time DESC, l.id DESC LIMIT ? OFFSET ?`).all(...cte.args, ...args, limit, (page - 1) * limit)
    .map(decorate);
  if (csv) {
    return csvResponse("attendance-logs.csv", [
      { key: "enroll_no", label: "Enroll No" }, { key: "employee_name", label: "Name" }, { key: "department", label: "Department" },
      { key: "punch_time", label: "Punch Time" }, { key: "punch_type", label: "Punch Type" }, { key: "verify", label: "Verified By" },
      { key: "device_name", label: "Device" }, { key: "source", label: "Source" }, { key: "note", label: "Note" },
    ], rows);
  }
  // summary over the whole filtered set (not just this page)
  const sum = db.prepare(`${cte.sql} SELECT COUNT(DISTINCT l.enroll_no) employees,
      SUM(e.id IS NULL) unknown, SUM(l.source='manual') manual, SUM(l.source='push') push, SUM(l.source='pull') pull,
      MAX(l.punch_time) latest ${base}`).get(...cte.args, ...args);
  return { ok: true, total, page, limit, rows, summary: { total, ...sum } };
});

// Manual punch entry
export const POST = api(async (req) => {
  const b = await body(req);
  const enroll = String(b.enroll_no || "").trim();
  const t = String(b.punch_time || "").replace("T", " ");
  if (!enroll) throw badRequest("Employee is required");
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(t)) throw badRequest("Invalid date/time");
  const time = t.length === 16 ? `${t}:00` : t;
  getDb().prepare(`INSERT INTO attendance_logs (device_id, enroll_no, punch_time, verify_mode, io_mode, source, note)
    VALUES (NULL, ?, ?, NULL, ?, 'manual', ?)`).run(enroll, time, b.io_mode === "" || b.io_mode == null ? null : Number(b.io_mode), String(b.note || "") || null);
  return { ok: true };
});

export const DELETE = api(async (req) => {
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) throw badRequest("id required");
  getDb().prepare("DELETE FROM attendance_logs WHERE id=?").run(id);
  return { ok: true };
});
