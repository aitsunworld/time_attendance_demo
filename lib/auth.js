const crypto = require("crypto");
const { getDb, verifyPassword } = require("./db");
const { parsePermissions } = require("./permissions");

const COOKIE = "biomax_session";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

function login(username, password) {
  const db = getDb();
  const admin = db.prepare("SELECT * FROM admins WHERE username=?").get(String(username || ""));
  if (!admin || !verifyPassword(String(password || ""), admin.password_hash)) return null;
  // locked or deactivated accounts can't sign in (checked after the password so it doesn't reveal which users exist)
  if (admin.status && admin.status !== "ACTIVE") return { blocked: admin.status };
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("UPDATE admins SET prev_login=last_login, last_login=datetime('now','localtime') WHERE id=?").run(admin.id);
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token, admin_id, expires_at) VALUES (?,?,?)").run(token, admin.id, Date.now() + TTL_MS);
  return { token, admin: { id: admin.id, username: admin.username } };
}

function getAdminByToken(token) {
  if (!token) return null;
  const row = getDb().prepare(
    `SELECT a.id, a.username, a.prev_login, a.status, a.tenant_id, a.personnel_id, s.expires_at,
       r.id AS role_id, r.name AS role, r.permissions, e.name AS personnel_name, e.enroll_no AS personnel_code
     FROM sessions s JOIN admins a ON a.id=s.admin_id LEFT JOIN roles r ON r.id=a.role_id LEFT JOIN employees e ON e.id=a.personnel_id
     WHERE s.token=?`
  ).get(String(token));
  if (!row || row.expires_at < Date.now()) return null;
  if (row.status && row.status !== "ACTIVE") return null; // locked after signing in: session stops working
  return {
    id: row.id, username: row.username, prev_login: row.prev_login, tenant_id: row.tenant_id || 1,
    role_id: row.role_id, role: row.role || "SUPER_ADMIN", permissions: row.permissions ? parsePermissions(row.permissions) : ["*"],
    // a login linked to a person also gets employee self-service on top of its admin role
    personnel: row.personnel_id ? { id: row.personnel_id, name: row.personnel_name, enroll_no: row.personnel_code } : null,
    selfService: !!row.personnel_id,
  };
}

function logout(token) {
  if (token) getDb().prepare("DELETE FROM sessions WHERE token=?").run(String(token));
}

module.exports = { COOKIE, TTL_MS, login, getAdminByToken, logout };
