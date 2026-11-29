import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { api, body, badRequest, currentAdmin } from "@/lib/api";
import { COOKIE, TTL_MS, login, logout } from "@/lib/auth";
import { getDb, hashPassword, verifyPassword } from "@/lib/db";

// GET: current admin
export const GET = api(async () => {
  const admin = await currentAdmin();
  return { ok: !!admin, admin };
}, { auth: false });

// POST {action: login|logout|password}
export const POST = api(async (req) => {
  const b = await body(req);
  const store = await cookies();
  if (b.action === "login") {
    const s = login(b.username, b.password);
    if (!s) return NextResponse.json({ ok: false, error: "Invalid username or password" }, { status: 401 });
    if (s.blocked) return NextResponse.json({ ok: false, error: `This account is ${s.blocked.toLowerCase()}. Ask an administrator to reactivate it.` }, { status: 403 });
    store.set(COOKIE, s.token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: TTL_MS / 1000 });
    return { ok: true, admin: s.admin };
  }
  if (b.action === "logout") {
    logout(store.get(COOKIE)?.value);
    store.delete(COOKIE);
    return { ok: true };
  }
  if (b.action === "password") {
    const admin = await currentAdmin();
    if (!admin) return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
    const row = getDb().prepare("SELECT * FROM admins WHERE id=?").get(admin.id);
    if (!verifyPassword(String(b.current || ""), row.password_hash)) throw badRequest("Current password is incorrect");
    if (String(b.next || "").length < 6) throw badRequest("New password must be at least 6 characters");
    getDb().prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(String(b.next)), admin.id);
    return { ok: true };
  }
  throw badRequest("Unknown action");
}, { auth: false });
