import { api, currentAdmin, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { suppress } from "@/lib/deviceUsers";
import { deviceCommand, uploadEmployee, copyEnrollment } from "@/lib/devices";
import { employeeFields, devicePin } from "@/lib/validate";
import { decodeVerify } from "@/lib/punch";
import { monthlySummary } from "@/lib/reports";
import { audit, diff } from "@/lib/audit";
import credentials from "@/lib/credentials";
import { setLifecycle } from "@/lib/lifecycle";
import { can } from "@/lib/permissions";

const EMP_FIELDS = ["enroll_no","name","card_no","department","designation","phone","email","shift_id","join_date","active","branch","category","location","gender","reporting_manager_id"];

export const dynamic = "force-dynamic";

const getEmp = (id) => {
  const e = getDb().prepare("SELECT * FROM employees WHERE id=?").get(Number(id));
  if (!e) throw badRequest("Employee not found");
  return e;
};

// Profile: employee, manager, reportees, this month's attendance summary and recent punches
export const GET = api(async (req, { id }) => {
  const db = getDb();
  const e = db.prepare(`SELECT e.*, s.name AS shift_name, s.start_time, s.end_time, m.name AS manager_name, m.enroll_no AS manager_code
    FROM employees e LEFT JOIN shifts s ON s.id=e.shift_id LEFT JOIN employees m ON m.id=e.reporting_manager_id WHERE e.id=?`).get(Number(id));
  if (!e) throw badRequest("Employee not found");
  const reportees = db.prepare("SELECT id, enroll_no, name, designation FROM employees WHERE reporting_manager_id=? ORDER BY name").all(e.id);
  const recent = db.prepare(`SELECT l.id, l.punch_time, l.verify_mode, l.source, d.name AS device_name FROM attendance_logs l
    LEFT JOIN devices d ON d.id=l.device_id WHERE l.enroll_no=? ORDER BY l.punch_time DESC LIMIT 12`).all(e.enroll_no)
    .map((r) => ({ ...r, verify: decodeVerify(r.verify_mode) }));
  const d = new Date();
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const sum = e.active ? monthlySummary({ month, employeeId: e.id }).rows[0] || null : null;
  return { ok: true, employee: e, reportees, recent, month, summary: sum };
});

const deviceIdsOf = (b) => (Array.isArray(b.deviceIds) ? b.deviceIds : []).map(Number).filter(Boolean);

// Body may include deviceIds: [..] and device_password to also update the user on those devices.
export const PUT = api(async (req, { id }) => {
  const b = await body(req);
  const f = employeeFields(b);
  const pin = devicePin(b);
  const before = getEmp(id);
  getDb().prepare(`UPDATE employees SET enroll_no=@enroll_no, name=@name, card_no=@card_no, department=@department,
    designation=@designation, phone=@phone, email=@email, shift_id=@shift_id, join_date=@join_date, active=@active,
    branch=@branch, category=@category, location=@location, gender=@gender, reporting_manager_id=@reporting_manager_id
    WHERE id=@id`).run({ ...f, id: Number(id), reporting_manager_id: f.reporting_manager_id === Number(id) ? null : f.reporting_manager_id });
  const actor = await currentAdmin();
  const changes = diff(before, getEmp(id), EMP_FIELDS);
  if (Object.keys(changes).length) audit({ actor, req, action: "EMPLOYEE_UPDATED", entity: "employees", id, companyId: before.company_id, changes });
  if (pin) credentials.add(id, { credential_type: "PIN", pin }, { actor, req });
  const ids = deviceIdsOf(b);
  const devices = ids.length ? await uploadEmployee(ids, f, pin) : [];
  return { ok: true, devices };
});

// ?devices=1,2 also removes the user (and their fingerprints/card/PIN) from those devices.
// ?suppress=0 lets the ID come back from devices; by default the deleted employee's ID is blocked so a later
// punch or user import can't silently re-create them.
// A device that doesn't have the user counts as done.
export const DELETE = api(async (req, { id }) => {
  const e = getEmp(id);
  const ids = String(new URL(req.url).searchParams.get("devices") || "").split(",").map(Number).filter(Boolean);
  const devices = await Promise.all(ids.map(async (did) => {
    const r = await deviceCommand(did, "deluser", ["--id", e.enroll_no]);
    const d = getDb().prepare("SELECT name FROM devices WHERE id=?").get(did);
    const notThere = !r.ok && r.code === -8;
    return { deviceId: did, device: d?.name, ok: !!r.ok || notThere, error: notThere ? undefined : r.error };
  }));
  const failed = devices.filter((d) => !d.ok);
  // Keep the employee record if a device could not be cleaned, so the delete can be retried.
  if (failed.length) return { ok: false, error: `Could not delete from ${failed.map((f) => f.device).join(", ")}. Employee kept so you can retry.`, devices };
  const block = new URL(req.url).searchParams.get("suppress") !== "0";
  const actor = await currentAdmin();
  if (block) suppress(e, actor?.username);
  audit({ actor, req, action: "EMPLOYEE_DELETED", entity: "employees", id: e.id, companyId: e.company_id,
    changes: { enroll_no: e.enroll_no, name: e.name, id_blocked: block, devices_cleaned: ids.length } });
  getDb().prepare("DELETE FROM employees WHERE id=?").run(e.id);
  return { ok: true, devices, suppressed: block };
});

// Device actions: {action: upload|enable|disable|delete|copy, deviceIds: [..], device_password?, sourceId? (copy)}
export const POST = api(async (req, { id }) => {
  const b = await body(req);
  const e = getEmp(id);
  // lifecycle: {action: "lifecycle", status: ACTIVE|SUSPENDED|TERMINATED, reason?}
  if (b.action === "lifecycle") {
    const actor = await currentAdmin();
    if (!can(actor, "employees:write")) throw Object.assign(new Error(`Your role (${actor.role}) can't change employee status`), { status: 403 });
    return setLifecycle(e.id, b.status, { actor, req, reason: String(b.reason || "").slice(0, 200) || undefined });
  }
  const ids = deviceIdsOf(b);
  if (!ids.length) throw badRequest("Select at least one device");
  let results;
  if (b.action === "copy") {
    // copy card / PIN / fingerprints / face from b.sourceId to the selected devices
    const sourceId = Number(b.sourceId);
    if (!sourceId) throw badRequest("Choose the device to copy from");
    if (!ids.some((d) => d !== sourceId)) throw badRequest("Select at least one device other than the source");
    const r = await copyEnrollment(e, sourceId, ids);
    if (!r.results) return { ok: false, error: r.error };
    return r;
  }
  if (b.action === "upload") {
    results = await uploadEmployee(ids, e, devicePin(b));
  } else {
    const map = {
      enable: ["enable", ["--id", e.enroll_no, "--flag", "1"]],
      disable: ["enable", ["--id", e.enroll_no, "--flag", "0"]],
      delete: ["deluser", ["--id", e.enroll_no]],
    };
    const cmd = map[b.action];
    if (!cmd) throw badRequest("Unknown action");
    results = await Promise.all(ids.map(async (did) => {
      const r = await deviceCommand(did, cmd[0], cmd[1]);
      const d = getDb().prepare("SELECT name FROM devices WHERE id=?").get(did);
      return { deviceId: did, device: d?.name, ok: !!r.ok, error: r.error };
    }));
  }
  return { ok: results.every((r) => r.ok), results };
});
