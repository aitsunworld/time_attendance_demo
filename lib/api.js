import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { COOKIE, getAdminByToken } from "./auth";
import { can } from "./permissions";

export async function currentAdmin() {
  const store = await cookies();
  return getAdminByToken(store.get(COOKIE)?.value);
}

// Wraps a route handler: requires a logged-in admin and turns thrown errors into JSON responses.
// perm: optional permission (see lib/permissions.js) the signed-in role must hold, e.g. "credentials:write".
export function api(handler, { auth = true, perm } = {}) {
  return async (req, ctx) => {
    try {
      if (auth) {
        const admin = await currentAdmin();
        if (!admin) return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
        if (perm && !can(admin, perm)) return NextResponse.json({ ok: false, error: `Your role (${admin.role}) can't do this (${perm})` }, { status: 403 });
      }
      const params = ctx?.params ? await ctx.params : {};
      const out = await handler(req, params);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      const status = e.status || (/UNIQUE constraint/.test(e.message) ? 409 : 500);
      const msg = /UNIQUE constraint/.test(e.message) ? "A record with the same unique value already exists" : e.message;
      return NextResponse.json({ ok: false, error: msg }, { status });
    }
  };
}

export function badRequest(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

export async function body(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

export function csvResponse(filename, headers, rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [headers.map((h) => esc(h.label)).join(",")]
    .concat(rows.map((r) => headers.map((h) => esc(r[h.key])).join(",")))
    .join("\r\n");
  return new Response("﻿" + text, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
