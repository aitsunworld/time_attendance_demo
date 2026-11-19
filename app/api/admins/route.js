import { api, body, badRequest, currentAdmin } from "@/lib/api";
import { getDb, hashPassword } from "@/lib/db";

export const dynamic = "force-dynamic";

const USERNAME = /^[A-Za-z0-9._-]{3,32}$/;

function checkPassword(pw) {
  if (String(pw || "").length < 6) throw badRequest("Password must be at least 6 characters");
}

// Login users of this software (not device users)
export const GET = api(async () => {
  const me = await currentAdmin();
  const users = getDb().prepare(`
    SELECT a.id, a.username, a.full_name,
      (SELECT COUNT(*) FROM sessions s WHERE s.admin_id = a.id AND s.expires_at > ?) AS active_sessions
    FROM admins a ORDER BY a.username`).all(Date.now());
  return { ok: true, users, me };
});

export const POST = api(async (req) => {
  const b = await body(req);
  const username = String(b.username || "").trim();
  if (!USERNAME.test(username)) throw badRequest("Username must be 3-32 letters, numbers, dot, dash or underscore");
  checkPassword(b.password);
  const r = getDb().prepare("INSERT INTO admins (username, password_hash, full_name) VALUES (?,?,?)")
    .run(username, hashPassword(String(b.password)), String(b.full_name || "").trim() || null);
  return { ok: true, id: r.lastInsertRowid };
});

// PUT {id, username, full_name, password?} - password only changes when given
export const PUT = api(async (req) => {
  const b = await body(req);
  const id = Number(b.id);
  const db = getDb();
  if (!db.prepare("SELECT 1 FROM admins WHERE id=?").get(id)) throw badRequest("User not found");
  const username = String(b.username || "").trim();
  if (!USERNAME.test(username)) throw badRequest("Username must be 3-32 letters, numbers, dot, dash or underscore");
  db.prepare("UPDATE admins SET username=?, full_name=? WHERE id=?").run(username, String(b.full_name || "").trim() || null, id);
  if (b.password) {
    checkPassword(b.password);
    db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(String(b.password)), id);
    // sign the user out everywhere except this browser when it's your own account
    const me = await currentAdmin();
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
  db.prepare("DELETE FROM sessions WHERE admin_id=?").run(id);
  db.prepare("DELETE FROM admins WHERE id=?").run(id);
  return { ok: true };
});
