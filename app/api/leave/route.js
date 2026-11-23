import { api, body, currentAdmin } from "@/lib/api";
import { db, listRequests, createLeave, ymd } from "@/lib/requests";

export const dynamic = "force-dynamic";

// GET ?status&q&type&from&to&page — list + per-status counts, leave types, who is on leave today
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const d = db();
  const list = listRequests("leave_requests", p);
  const today = ymd(new Date());
  const monthStart = today.slice(0, 8) + "01";
  const onLeaveToday = d.prepare(`SELECT e.id, e.name, e.enroll_no, t.code AS type_code FROM leave_requests r
    JOIN employees e ON e.id=r.employee_id JOIN leave_types t ON t.id=r.leave_type_id
    WHERE r.status='approved' AND r.from_date <= ? AND r.to_date >= ? ORDER BY e.name`).all(today, today);
  const month = d.prepare(`SELECT status, COUNT(*) n, SUM(days) days FROM leave_requests
    WHERE decided_at >= ? GROUP BY status`).all(`${monthStart} 00:00:00`);
  return {
    ok: true, ...list,
    types: d.prepare("SELECT * FROM leave_types WHERE active=1 ORDER BY id").all(),
    onLeaveToday,
    month: Object.fromEntries(month.map((m) => [m.status, { n: m.n, days: m.days }])),
  };
});

export const POST = api(async (req) => {
  const admin = await currentAdmin();
  const r = createLeave(await body(req), admin.username);
  return { ok: true, ...r };
});
