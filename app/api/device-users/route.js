import { api, body, badRequest, currentAdmin } from "@/lib/api";
import { getDb } from "@/lib/db";
import { employeeFields } from "@/lib/validate";
import { listMappings, suppress, unsuppress, suppressedInfo } from "@/lib/deviceUsers";

export const dynamic = "force-dynamic";

// GET ?deviceId&state=linked|unlinked|suppressed&q — device user ID mappings across devices (metadata only)
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  return { ok: true, ...listMappings({ deviceId: p.get("deviceId"), state: p.get("state"), q: (p.get("q") || "").trim() }) };
});

// POST {action: "unsuppress", user_id, restore_punches?}
//      {action: "suppress", user_id, reason?}            — block an unlinked ID (no employee with that code)
//      {action: "reenroll", user_id, name?, restore_punches?} — clear suppression and create the employee again
export const POST = api(async (req) => {
  const b = await body(req);
  const id = String(b.user_id ?? "").trim();
  if (!/^\d{1,16}$/.test(id)) throw badRequest("A numeric device user ID is required");
  const db = getDb();
  const admin = await currentAdmin();
  const existing = db.prepare("SELECT id, name FROM employees WHERE enroll_no=?").get(id);

  if (b.action === "suppress") {
    if (existing) throw badRequest(`${existing.name} currently uses ${id}. Delete the employee instead.`);
    suppress({ enroll_no: id, name: null }, admin?.username, String(b.reason || "Blocked manually").slice(0, 200));
    return { ok: true, message: `ID ${id} is now blocked` };
  }
  const info = suppressedInfo(id);
  if (!info) throw badRequest(`ID ${id} is not blocked`);
  if (b.action === "unsuppress") {
    const r = unsuppress(id, { restore: !!b.restore_punches });
    return { ok: true, message: `ID ${id} unblocked${r.restored ? `, ${r.restored} held punch(es) restored` : ""}. The next punch or user import can create the employee again.`, ...r };
  }
  if (b.action === "reenroll") {
    if (existing) throw badRequest(`${existing.name} already uses ${id}`);
    const f = employeeFields({ enroll_no: id, name: String(b.name || info.former_name || `User ${id}`), department: info.former_department || "" });
    const shift = Number((db.prepare("SELECT value FROM settings WHERE key='default_shift_id'").get() || {}).value) || null;
    let empId, restored = 0;
    db.transaction(() => {
      restored = unsuppress(id, { restore: !!b.restore_punches }).restored;
      empId = db.prepare("INSERT INTO employees (enroll_no, name, department, shift_id) VALUES (?,?,?,?)").run(f.enroll_no, f.name, f.department, shift).lastInsertRowid;
    })();
    return { ok: true, id: empId, restored, message: `${f.name} re-enrolled with ID ${id}${restored ? `, ${restored} held punch(es) restored` : ""}` };
  }
  throw badRequest("Unknown action");
});
