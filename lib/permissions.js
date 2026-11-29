// Role-based permissions (Core 2.5). Permissions are strings like "employees:write"; "*" and "employees:*" are wildcards.
function can(subject, permission) {
  const perms = Array.isArray(subject) ? subject : subject?.permissions || [];
  if (!permission) return true;
  const [area] = String(permission).split(":");
  return perms.some((p) => p === "*" || p === permission || p === `${area}:*`);
}

function parsePermissions(json) {
  try { const p = JSON.parse(json || "[]"); return Array.isArray(p) ? p.map(String) : []; } catch { return []; }
}

module.exports = { can, parsePermissions };
