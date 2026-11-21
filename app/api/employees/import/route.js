import { api, body, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { employeeFields } from "@/lib/validate";

export const dynamic = "force-dynamic";

// POST {rows: [{enroll_no, name, ...}], mode: "upsert"|"insert"}
// Rows come from a CSV parsed in the browser (same columns as the export). Existing enroll numbers are updated
// in upsert mode (only the columns present in the file), skipped in insert mode.
export const POST = api(async (req) => {
  const b = await body(req);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length) throw badRequest("The file has no rows");
  if (rows.length > 20000) throw badRequest("At most 20,000 rows per import");
  const db = getDb();
  const shifts = new Map(db.prepare("SELECT id, name FROM shifts").all().map((s) => [s.name.toLowerCase(), s.id]));
  const byCode = db.prepare("SELECT * FROM employees WHERE enroll_no=?");
  const FIELDS = ["name", "card_no", "department", "designation", "phone", "email", "shift_id", "join_date", "active",
    "branch", "category", "location", "gender", "reporting_manager_id"];
  const result = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  const managerLinks = [];

  db.transaction(() => {
    rows.forEach((raw, i) => {
      const line = i + 2; // header is line 1
      try {
        const r = { ...raw };
        if (r.shift !== undefined) r.shift_id = shifts.get(String(r.shift).trim().toLowerCase()) || null;
        if (r.status !== undefined) r.active = /^(inactive|resigned|left|0|no)$/i.test(String(r.status).trim()) ? 0 : 1;
        const existing = byCode.get(String(r.enroll_no ?? "").trim());
        if (existing && b.mode === "insert") { result.skipped++; return; }
        // keep existing values for columns not present in the file
        const merged = existing ? { ...existing, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) } : r;
        const f = employeeFields(merged);
        if (existing) {
          db.prepare(`UPDATE employees SET ${FIELDS.map((k) => `${k}=@${k}`).join(",")} WHERE id=@id`).run({ ...f, id: existing.id });
          result.updated++;
        } else {
          db.prepare(`INSERT INTO employees (enroll_no,${FIELDS.join(",")}) VALUES (@enroll_no,${FIELDS.map((k) => `@${k}`).join(",")})`).run(f);
          result.inserted++;
        }
        if (r.manager_code) managerLinks.push([f.enroll_no, String(r.manager_code).trim()]);
      } catch (e) {
        result.errors.push({ line, error: e.message });
      }
    });
    // reporting managers are linked after all rows exist, so the file order doesn't matter
    const link = db.prepare(`UPDATE employees SET reporting_manager_id =
      (SELECT id FROM employees WHERE enroll_no=? AND enroll_no<>?) WHERE enroll_no=?`);
    for (const [code, mgr] of managerLinks) link.run(mgr, code, code);
  })();

  return { ok: true, ...result };
});
