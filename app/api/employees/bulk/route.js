import { api, currentAdmin, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { suppress } from "@/lib/deviceUsers";
import { audit } from "@/lib/audit";
import { deviceCommand, startUploadJob } from "@/lib/devices";

export const dynamic = "force-dynamic";

// POST {action: delete|upload|enable|disable|activate|deactivate, ids: [employeeIds], deviceIds: [..]}
// Device work runs per employee; calls to the same device are queued, different devices run in parallel.
export const POST = api(async (req) => {
  const b = await body(req);
  const db = getDb();
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Boolean);
  if (!ids.length) throw badRequest("No employees selected");
  const deviceIds = (Array.isArray(b.deviceIds) ? b.deviceIds : []).map(Number).filter(Boolean);
  const emps = db.prepare(`SELECT * FROM employees WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids);

  // Assign organisation fields / reporting manager to many employees at once.
  // {action: "assign", ids, fields: {branch?, department?, category?, location?, shift_id?, reporting_manager_id?}}
  if (b.action === "assign") {
    const ALLOWED = ["branch", "department", "category", "location", "shift_id", "reporting_manager_id"];
    const f = b.fields || {};
    const keys = ALLOWED.filter((k) => f[k] !== undefined);
    if (!keys.length) throw badRequest("Nothing to assign");
    const val = (k) => (k.endsWith("_id") ? Number(f[k]) || null : String(f[k] ?? "").trim() || null);
    const stmt = db.prepare(`UPDATE employees SET ${keys.map((k) => `${k}=@${k}`).join(", ")} WHERE id=@id`);
    const run = db.transaction(() => {
      let n = 0;
      for (const id of ids) {
        const row = Object.fromEntries(keys.map((k) => [k, val(k)]));
        if (row.reporting_manager_id === id) row.reporting_manager_id = null; // nobody reports to themselves
        n += stmt.run({ ...row, id }).changes;
      }
      return n;
    });
    return { ok: true, done: run(), failed: [] };
  }

  if (b.action === "activate" || b.action === "deactivate") {
    const r = db.prepare(`UPDATE employees SET active=? WHERE id IN (${ids.map(() => "?").join(",")})`)
      .run(b.action === "activate" ? 1 : 0, ...ids);
    return { ok: true, done: r.changes, failed: [] };
  }

  const deviceNames = Object.fromEntries(db.prepare("SELECT id, name FROM devices").all().map((d) => [d.id, d.name]));
  if (b.action !== "delete" && !deviceIds.length) throw badRequest("Select at least one device");

  // Uploads run as one background batch per device (fast; progress via /api/employees/upload-job)
  if (b.action === "upload") {
    const started = startUploadJob(emps.map((e) => ({ enroll_no: e.enroll_no, name: e.name, card_no: e.card_no })), deviceIds,
      `Upload of ${emps.length} employee(s)`);
    if (!started.ok) throw badRequest(started.error);
    return { ok: true, background: true, job: started.job };
  }

  const admin = await currentAdmin();
  const results = await Promise.all(emps.map(async (e) => {
    let per;
    if (b.action === "enable" || b.action === "disable" || b.action === "delete") {
      const cmd = b.action === "delete"
        ? ["deluser", ["--id", e.enroll_no]]
        : ["enable", ["--id", e.enroll_no, "--flag", b.action === "enable" ? "1" : "0"]];
      per = await Promise.all(deviceIds.map(async (did) => {
        const r = await deviceCommand(did, cmd[0], cmd[1]);
        // deleting a user that isn't on the device counts as done
        const ok = !!r.ok || (b.action === "delete" && r.code === -8);
        return { deviceId: did, device: deviceNames[did], ok, error: ok ? undefined : r.error };
      }));
    } else {
      throw badRequest("Unknown action");
    }
    const failed = per.filter((p) => !p.ok);
    if (b.action === "delete" && !failed.length) {
      // block the deleted IDs from being re-created by devices unless explicitly turned off
      if (b.suppress !== false) suppress(e, admin?.username);
      audit({ actor: admin, req, action: "EMPLOYEE_DELETED", entity: "employees", id: e.id, companyId: e.company_id,
        changes: { enroll_no: e.enroll_no, name: e.name, id_blocked: b.suppress !== false, bulk: true } });
      db.prepare("DELETE FROM employees WHERE id=?").run(e.id);
    }
    return { id: e.id, enroll_no: e.enroll_no, name: e.name, ok: !failed.length, errors: failed.map((f) => `${f.device}: ${f.error}`) };
  }));

  const failed = results.filter((r) => !r.ok);
  return { ok: !failed.length, done: results.length - failed.length, failed };
});
