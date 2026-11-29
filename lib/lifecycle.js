// Personnel lifecycle (Core 2.4): ACTIVE <-> SUSPENDED -> TERMINATED, with device side effects.
// SUSPENDED: user disabled on every terminal (reversible; templates stay on the device).
// TERMINATED: disabled on every terminal, active credentials revoked and the device ID blocked so punches or user
//             imports can't re-create the person. Templates are not erased (use Delete for that).
// ACTIVE again: ID unblocked and the user re-enabled on the terminals.
const { getDb } = require("./db");
const { audit } = require("./audit");
const deviceUsers = require("./deviceUsers");

const STATES = ["ACTIVE", "SUSPENDED", "TERMINATED"];

function bad(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }

function setLifecycle(employeeId, status, { actor, req, reason } = {}) {
  const db = getDb();
  const next = String(status || "").toUpperCase();
  if (!STATES.includes(next)) throw bad(`Status must be ${STATES.join(", ")}`);
  const e = db.prepare("SELECT * FROM employees WHERE id=?").get(Number(employeeId));
  if (!e) throw bad("Employee not found", 404);
  if (e.lifecycle_status === next) return { ok: true, unchanged: true, status: next, devices: [] };

  let revoked = 0;
  db.transaction(() => {
    db.prepare("UPDATE employees SET lifecycle_status=? WHERE id=?").run(next, e.id); // trigger keeps employees.active in step
    if (next === "TERMINATED") {
      revoked = db.prepare("UPDATE credentials SET status='REVOKED' WHERE employee_id=? AND status='ACTIVE'").run(e.id).changes;
      db.prepare("UPDATE employees SET card_no=NULL WHERE id=?").run(e.id);
      deviceUsers.suppress(e, actor?.username, reason || "Employee terminated");
    }
    if (next === "ACTIVE" && deviceUsers.suppressedInfo(e.enroll_no)) deviceUsers.unsuppress(e.enroll_no);
    audit({ actor, req, action: next === "TERMINATED" ? "EMPLOYEE_TERMINATED" : next === "SUSPENDED" ? "EMPLOYEE_SUSPENDED" : "EMPLOYEE_REACTIVATED",
      entity: "employees", id: e.id, companyId: e.company_id,
      changes: { lifecycle_status: { old: e.lifecycle_status, new: next }, credentials_revoked: revoked || undefined, reason: reason || undefined } });
  })();

  // terminals: disable on suspend/terminate, re-enable on reactivation (runs in the background; results land in
  // each device's activity history; devices without an IP are skipped)
  const devices = db.prepare("SELECT id, name FROM devices WHERE enabled=1 AND IFNULL(ip,'')<>''").all();
  const flag = next === "ACTIVE" ? "1" : "0";
  const { deviceCommand } = require("./devices");
  Promise.all(devices.map((d) => deviceCommand(d.id, "enable", ["--id", String(e.enroll_no), "--flag", flag]).catch(() => null)))
    .catch(() => {});
  return { ok: true, status: next, credentialsRevoked: revoked, devices: devices.map((d) => d.name) };
}

module.exports = { STATES, setLifecycle };
