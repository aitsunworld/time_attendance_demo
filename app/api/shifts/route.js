import { api, body, badRequest } from "@/lib/api";
import { getDb, getSettings } from "@/lib/db";
import { shiftFields } from "@/lib/validate";
import { ensureRoster } from "@/lib/roster";

export const dynamic = "force-dynamic";

const toMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const COLOR = /^#[0-9a-fA-F]{6}$/;

export const GET = api(async () => {
  const db = ensureRoster();
  return {
    ok: true,
    shifts: db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM employees e WHERE e.shift_id=s.id AND e.active=1) AS employees,
      (SELECT COUNT(*) FROM shift_roster r WHERE r.shift_id=s.id AND r.date >= date('now','localtime')) AS upcoming_roster
      FROM shifts s ORDER BY start_time, id`).all(),
    holidays: db.prepare("SELECT * FROM holidays ORDER BY date DESC").all(),
    default_shift_id: Number(getSettings().default_shift_id) || null,
  };
});

// {kind: shift|holiday, op: create|update|delete, ...}
export const POST = api(async (req) => {
  const b = await body(req);
  const db = ensureRoster();
  if (b.kind === "holiday") {
    if (b.op === "delete") { db.prepare("DELETE FROM holidays WHERE id=?").run(Number(b.id)); return { ok: true }; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || "") || !String(b.name || "").trim()) throw badRequest("Date and name are required");
    db.prepare("INSERT INTO holidays (date,name) VALUES (?,?) ON CONFLICT(date) DO UPDATE SET name=excluded.name").run(b.date, String(b.name).trim());
    return { ok: true };
  }
  if (b.op === "delete") {
    const id = Number(b.id);
    if (id === Number(getSettings().default_shift_id)) throw badRequest("This is the default shift for new employees. Choose another default under Settings first.");
    db.prepare("DELETE FROM shifts WHERE id=?").run(id); // employees fall back to no shift; roster entries for it are removed
    return { ok: true };
  }
  const f = shiftFields(b);
  // extra guardrails on top of the basic field checks
  const span = (toMin(f.end_time) - toMin(f.start_time) + 1440) % 1440;
  if (span === 0) throw badRequest("Start and end time can't be the same");
  const brk = Math.max(0, Math.round(Number(b.break_minutes) || 0));
  if (brk >= span) throw badRequest("Break must be shorter than the shift");
  if (f.half_day_hours > f.full_day_hours) throw badRequest("Half-day hours can't exceed full-day hours");
  if (f.full_day_hours * 60 > span) throw badRequest(`Full-day hours (${f.full_day_hours}) are longer than the shift (${Math.floor(span / 60)}h ${span % 60}m)`);
  if (f.grace_minutes < 0 || f.early_minutes < 0 || f.grace_minutes > 240 || f.early_minutes > 240) throw badRequest("Grace and early-out allowance must be 0–240 minutes");
  const dup = db.prepare("SELECT id FROM shifts WHERE lower(name)=lower(?) AND id<>?").get(f.name, Number(b.id) || 0);
  if (dup) throw badRequest("A shift with this name already exists");
  const color = COLOR.test(b.color || "") ? b.color : null;
  let id = Number(b.id);
  if (b.op === "update") {
    db.prepare(`UPDATE shifts SET name=@name,start_time=@start_time,end_time=@end_time,grace_minutes=@grace_minutes,
      early_minutes=@early_minutes,half_day_hours=@half_day_hours,full_day_hours=@full_day_hours WHERE id=@id`).run({ ...f, id });
  } else {
    id = db.prepare(`INSERT INTO shifts (name,start_time,end_time,grace_minutes,early_minutes,half_day_hours,full_day_hours)
      VALUES (@name,@start_time,@end_time,@grace_minutes,@early_minutes,@half_day_hours,@full_day_hours)`).run(f).lastInsertRowid;
  }
  db.prepare("UPDATE shifts SET break_minutes=?, color=? WHERE id=?").run(brk, color, id);
  return { ok: true, id };
});
