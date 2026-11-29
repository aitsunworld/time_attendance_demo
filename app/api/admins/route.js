import { api, body, badRequest, currentAdmin } from "@/lib/api";
import { getDb, hashPassword } from "@/lib/db";
import { audit } from "@/lib/audit";
import { can } from "@/lib/permissions";

const STATUSES = ["ACTIVE", "LOCKED", "INACTIVE"];

// role_id / status / personnel_id checks; at least one active SUPER_ADMIN must always remain
function accountFields(db, b, { id, me } = {}) {
  const role_id = b.role_id === undefined ? undefined : Number(b.role_id);
  if (role_id !== undefined && !db.prepare("SELECT 1 FROM roles WHERE id=?").get(role_id)) throw badRequest("Unknown role");
  const status = b.status === undefined ? undefined : String(b.status).toUpperCase();
  if (status !== undefined && !STATUSES.includes(status)) throw badRequest("Status must be ACTIVE, LOCKED or INACTIVE");
  const personnel_id = b.personnel_id === undefined ? undefined : Number(b.personnel_id) || null;
  if (personnel_id && !db.prepare("SELECT 1 FROM employees WHERE id=?").get(personnel_id)) throw badRequest("Linked employee not found");
  if (personnel_id && db.prepare("SELECT 1 FROM admins WHERE personnel_id=? AND id<>?").get(personnel_id, id || 0)) throw badRequest("That employee is already linked to another login");
  if (id && me && id === me.id && status && status !== "ACTIVE") throw badRequest("You can't lock or deactivate your own account");
  if (id) {
    const cur = db.prepare("SELECT role_id, status FROM admins WHERE id=?").get(id);
    const losesSuper = cur.role_id === 1 && cur.status === "ACTIVE" && ((role_id !== undefined && role_id !== 1) || (status !== undefined && status !== "ACTIVE"));
    if (losesSuper && db.prepare("SELECT COUNT(*) c FROM admins WHERE role_id=1 AND status='ACTIVE'").get().c <= 1) throw badRequest("At least one active SUPER_ADMIN must remain");
  }
  return { role_id, status, personnel_id };
}

export const dynamic = "force-dynamic";

const USERNAME = /^[A-Za-z0-9._-]{3,32}$/;

function checkPassword(pw) {
  if (String(pw || "").length < 6) throw badRequest("Password must be at least 6 characters");
}

// Login users of this software (not device users)
export const GET = api(async () => {
  const me = await currentAdmin();
  const users = getDb().prepare(`
    SELECT a.id, a.username, a.full_name, a.role_id, r.name AS role, a.status, a.personnel_id, e.name AS personnel_name, e.enroll_no AS personnel_code,
      a.last_login, (SELECT COUNT(*) FROM sessions s WHERE s.admin_id = a.id AND s.expires_at > ?) AS active_sessions
    FROM admins a LEFT JOIN roles r ON r.id = a.role_id LEFT JOIN employees e ON e.id = a.personnel_id ORDER BY a.username`).all(Date.now());
  const roles = getDb().prepare("SELECT id, name, description FROM roles ORDER BY id").all();
  return { ok: true, users, me, roles, canManage: can(me, "users:write") };
});

export const POST = api(async (req) => {
  const b = await body(req);
  const username = String(b.username || "").trim();
  if (!USERNAME.test(username)) throw badRequest("Username must be 3-32 letters, numbers, dot, dash or underscore");
  checkPassword(b.password);
  const db = getDb();
  const me = await currentAdmin();
  if (!can(me, "users:write")) throw Object.assign(new Error(`Your role (${me.role}) can't create logins`), { status: 403 });
  const f = accountFields(db, b);
  const r = db.prepare("INSERT INTO admins (username, password_hash, full_name, role_id, status, personnel_id, created_at) VALUES (?,?,?,?,?,?, datetime('now','localtime'))")
    .run(username, hashPassword(String(b.password)), String(b.full_name || "").trim() || null, f.role_id ?? 1, f.status ?? "ACTIVE", f.personnel_id ?? null);
  audit({ actor: me, req, action: "USER_CREATED", entity: "admins", id: r.lastInsertRowid, changes: { username, role_id: f.role_id ?? 1, personnel_id: f.personnel_id ?? null } });
  return { ok: true, id: r.lastInsertRowid };
});

// PUT {id, username, full_name, password?} - password only changes when given
export const PUT = api(async (req) => {
  const b = await body(req);
  const id = Number(b.id);
  const db = getDb();
  const before = db.prepare("SELECT * FROM admins WHERE id=?").get(id);
  if (!before) throw badRequest("User not found");
  const username = String(b.username || "").trim();
  if (!USERNAME.test(username)) throw badRequest("Username must be 3-32 letters, numbers, dot, dash or underscore");
  const me = await currentAdmin();
  const wantsAccess = ["role_id", "status", "personnel_id"].some((k) => b[k] !== undefined);
  if (wantsAccess && !can(me, "users:write")) throw Object.assign(new Error(`Your role (${me.role}) can't change roles or status`), { status: 403 });
  const f = accountFields(db, b, { id, me });
  db.prepare(`UPDATE admins SET username=?, full_name=?, role_id=COALESCE(?, role_id), status=COALESCE(?, status),
    personnel_id=CASE WHEN ? THEN ? ELSE personnel_id END WHERE id=?`)
    .run(username, String(b.full_name || "").trim() || null, f.role_id ?? null, f.status ?? null, f.personnel_id !== undefined ? 1 : 0, f.personnel_id ?? null, id);
  const after = db.prepare("SELECT * FROM admins WHERE id=?").get(id);
  if (before.role_id !== after.role_id) audit({ actor: me, req, action: "ROLE_CHANGED", entity: "admins", id, changes: { role_id: { old: before.role_id, new: after.role_id } } });
  if (before.status !== after.status) {
    audit({ actor: me, req, action: "USER_STATUS_CHANGED", entity: "admins", id, changes: { status: { old: before.status, new: after.status } } });
    if (after.status !== "ACTIVE") db.prepare("DELETE FROM sessions WHERE admin_id=?").run(id);
  }
  if (before.personnel_id !== after.personnel_id) audit({ actor: me, req, action: "USER_PERSONNEL_LINKED", entity: "admins", id, changes: { personnel_id: { old: before.personnel_id, new: after.personnel_id } } });
  if (b.password) {
    checkPassword(b.password);
    db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(String(b.password)), id);
    // sign the user out everywhere except this browser when it's your own account
    audit({ actor: me, req, action: "PASSWORD_CHANGED", entity: "admins", id });
    if (me.id !== id) db.prepare("DELETE FROM sessions WHERE admin_id=?").run(id);
  }
  return { ok: true };
});

export const DELETE = api(async (req) => {
  const id = Number(new URL(req.url).searchParams.get("id"));
  const me = await currentAdmin();
  const db = getDb();
  if (id === me.id) throw badRequest("You cannot delete the account you are signed in with");
  if (db.prepare("SELECT COUNT(*) c FROM admins").get().c <= 1) throw badRequest("At least one login user must remain");
  if (!can(me, "users:write")) throw Object.assign(new Error(`Your role (${me.role}) can't delete logins`), { status: 403 });
  const target = db.prepare("SELECT username, role_id, status FROM admins WHERE id=?").get(id);
  if (target && target.role_id === 1 && target.status === "ACTIVE" && db.prepare("SELECT COUNT(*) c FROM admins WHERE role_id=1 AND status='ACTIVE'").get().c <= 1) throw badRequest("At least one active SUPER_ADMIN must remain");
  db.prepare("DELETE FROM sessions WHERE admin_id=?").run(id);
  db.prepare("DELETE FROM admins WHERE id=?").run(id);
  audit({ actor: me, req, action: "USER_DELETED", entity: "admins", id, changes: { username: target?.username } });
  return { ok: true };
});
