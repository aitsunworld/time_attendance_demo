// Append-only audit log (Core 2.15). The table rejects UPDATE/DELETE via triggers.
const { getDb } = require("./db");

function ipOf(req) {
  if (!req || !req.headers) return null;
  const h = typeof req.headers.get === "function" ? (k) => req.headers.get(k) : (k) => req.headers[k];
  return String(h("x-forwarded-for") || h("x-real-ip") || "").split(",")[0].trim() || null;
}

// Fields whose values must never be written to the audit trail
const SECRET = new Set(["password", "password_hash", "device_password", "comm_password", "badge_number_hash"]);

// changes: object, or {old, new} pair objects -> stored as JSON
function audit({ actor, action, entity, id, changes, req, companyId = 1, tenantId = 1 }) {
  const clean = changes && typeof changes === "object"
    ? JSON.stringify(changes, (k, v) => (SECRET.has(k) ? "[redacted]" : v)) : changes ?? null;
  getDb().prepare(`INSERT INTO audit_logs (tenant_id, company_id, actor_user_id, actor_username, action, target_entity, target_id, ip_address, changes)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(tenantId, companyId, actor?.id ?? null, actor?.username ?? null, action, entity, Number(id) || 0, ipOf(req), clean);
}

// Field-level diff between two records, ignoring unchanged and secret fields
function diff(before, after, fields) {
  const out = {};
  for (const f of fields) {
    if (SECRET.has(f)) continue;
    const a = before?.[f] ?? null, b = after?.[f] ?? null;
    if (String(a) !== String(b)) out[f] = { old: a, new: b };
  }
  return out;
}

function list({ entity, id, limit = 100 } = {}) {
  const where = [], args = [];
  if (entity) { where.push("target_entity = ?"); args.push(entity); }
  if (id) { where.push("target_id = ?"); args.push(Number(id)); }
  return getDb().prepare(`SELECT * FROM audit_logs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ?`)
    .all(...args, Math.min(500, limit)).map((r) => ({ ...r, changes: r.changes ? safe(r.changes) : null }));
}
const safe = (s) => { try { return JSON.parse(s); } catch { return s; } };

module.exports = { audit, diff, list };
