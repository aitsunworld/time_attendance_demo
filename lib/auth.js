const crypto = require("crypto");
const { getDb, verifyPassword } = require("./db");

const COOKIE = "biomax_session";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

function login(username, password) {
  const db = getDb();
  const admin = db.prepare("SELECT * FROM admins WHERE username=?").get(String(username || ""));
  if (!admin || !verifyPassword(String(password || ""), admin.password_hash)) return null;
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("UPDATE admins SET prev_login=last_login, last_login=datetime('now','localtime') WHERE id=?").run(admin.id);
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token, admin_id, expires_at) VALUES (?,?,?)").run(token, admin.id, Date.now() + TTL_MS);
  return { token, admin: { id: admin.id, username: admin.username } };
}

function getAdminByToken(token) {
  if (!token) return null;
  const row = getDb().prepare(
    "SELECT a.id, a.username, a.prev_login, s.expires_at FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token=?"
  ).get(String(token));
  if (!row || row.expires_at < Date.now()) return null;
  return { id: row.id, username: row.username, prev_login: row.prev_login };
}

function logout(token) {
  if (token) getDb().prepare("DELETE FROM sessions WHERE token=?").run(String(token));
}

module.exports = { COOKIE, TTL_MS, login, getAdminByToken, logout };
