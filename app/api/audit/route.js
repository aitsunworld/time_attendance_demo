import { api } from "@/lib/api";
import { list } from "@/lib/audit";

export const dynamic = "force-dynamic";

// GET ?entity=employees&id=5&limit=100 — read-only; the table itself rejects edits and deletes
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  return { ok: true, entries: list({ entity: p.get("entity") || undefined, id: p.get("id") || undefined, limit: Number(p.get("limit")) || 100 }) };
}, { perm: "audit:read" });
