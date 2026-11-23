// Shared employee filter: builds a WHERE clause from directory / insights query parameters.
// Supported params: code, name, q, branch, department, category, location, status (working|inactive|all), managerId
const DIMENSIONS = ["branch", "department", "category", "location"];

function employeeWhere(p, alias = "e") {
  const get = (k) => (typeof p.get === "function" ? p.get(k) : p[k]) || "";
  const where = [];
  const args = [];
  const code = get("code").trim();
  if (code) { where.push(`${alias}.enroll_no LIKE ?`); args.push(`${code}%`); }
  const name = get("name").trim();
  if (name) { where.push(`${alias}.name LIKE ?`); args.push(`%${name}%`); }
  const q = get("q").trim();
  if (q) {
    where.push(`(${alias}.name LIKE ? OR ${alias}.enroll_no LIKE ? OR IFNULL(${alias}.department,'') LIKE ? OR IFNULL(${alias}.card_no,'') LIKE ?)`);
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  for (const d of DIMENSIONS) {
    const v = get(d);
    if (!v) continue;
    if (v === "__none__") where.push(`IFNULL(${alias}.${d},'') = ''`);
    else { where.push(`${alias}.${d} = ?`); args.push(v); }
  }
  const status = get("status") || "all";
  if (status === "working") where.push(`${alias}.active = 1`);
  else if (status === "inactive") where.push(`${alias}.active = 0`);
  const mgr = Number(get("managerId"));
  if (mgr) { where.push(`${alias}.reporting_manager_id = ?`); args.push(mgr); }
  return { sql: where.length ? where.join(" AND ") : "1=1", args };
}

// Distinct values for every filter dimension (for dropdowns)
function dimensionOptions(db) {
  const out = {};
  for (const d of DIMENSIONS) {
    out[d] = db.prepare(`SELECT DISTINCT ${d} v FROM employees WHERE ${d} IS NOT NULL AND ${d}<>'' ORDER BY 1`).all().map((r) => r.v);
  }
  return out;
}

module.exports = { DIMENSIONS, employeeWhere, dimensionOptions };
