import { api, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { shiftFields } from "@/lib/validate";

export const dynamic = "force-dynamic";

export const GET = api(async () => ({
  ok: true,
  shifts: getDb().prepare("SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id=s.id) AS employees FROM shifts s ORDER BY id").all(),
  holidays: getDb().prepare("SELECT * FROM holidays ORDER BY date DESC").all(),
}));

// {kind: shift|holiday, op: create|update|delete, ...}
export const POST = api(async (req) => {
  const b = await body(req);
  const db = getDb();
  if (b.kind === "holiday") {
    if (b.op === "delete") { db.prepare("DELETE FROM holidays WHERE id=?").run(Number(b.id)); return { ok: true }; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "") || !String(b.name || "").trim()) throw badRequest("Date and name are required");
    db.prepare("INSERT INTO holidays (date,name) VALUES (?,?) ON CONFLICT(date) DO UPDATE SET name=excluded.name").run(b.date, String(b.name).trim());
    return { ok: true };
  }
  if (b.op === "delete") {
    db.prepare("DELETE FROM shifts WHERE id=?").run(Number(b.id));
    return { ok: true };
  }
  const f = shiftFields(b);
  if (b.op === "update") {
    db.prepare(`UPDATE shifts SET name=@name,start_time=@start_time,end_time=@end_time,grace_minutes=@grace_minutes,
      early_minutes=@early_minutes,half_day_hours=@half_day_hours,full_day_hours=@full_day_hours WHERE id=@id`).run({ ...f, id: Number(b.id) });
  } else {
    db.prepare(`INSERT INTO shifts (name,start_time,end_time,grace_minutes,early_minutes,half_day_hours,full_day_hours)
      VALUES (@name,@start_time,@end_time,@grace_minutes,@early_minutes,@half_day_hours,@full_day_hours)`).run(f);
  }
  return { ok: true };
});
