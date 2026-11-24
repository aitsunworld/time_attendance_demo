import { api, body, badRequest } from "@/lib/api";
import { getDb, getSettings } from "@/lib/db";
import { employeeFields } from "@/lib/validate";
import { isSuppressed } from "@/lib/deviceUsers";
import { startUploadJob } from "@/lib/devices";
import { readSheet, cellText } from "@/lib/excel";

export const dynamic = "force-dynamic";

// Two ways in, same result shape ({inserted, updated, skipped, errors, job}):
//  - JSON {rows, mode, deviceIds?}: rows parsed from CSV in the browser (same columns as the export)
//  - multipart (file .xlsx/.csv, mode, upload, deviceIds): parsed on the server, flexible column names
// Afterwards the imported employees are uploaded to the chosen devices in the background
// (default: every enabled device with an IP, when "Automatically add employees to devices" is on).

const FIELDS = ["name", "card_no", "department", "designation", "phone", "email", "shift_id", "join_date", "active",
  "branch", "category", "location", "gender", "reporting_manager_id"];

// Accepted column headings for files parsed on the server (lowercase letters/digits only)
const SHEET_FIELDS = {
  enroll_no: ["enrollno", "enrollnumber", "enroll", "employeecode", "empcode", "code", "userid", "employeeid", "empid", "empno", "employeeno", "id"],
  name: ["name", "employeename", "empname", "fullname"],
  card_no: ["cardno", "cardnumber", "card", "rfid"],
  pin: ["pin", "password", "devicepassword", "devicepin"],
  branch: ["branch"],
  department: ["department", "dept", "departmentname"],
  category: ["category"],
  location: ["location"],
  designation: ["designation", "title", "jobtitle", "position"],
  gender: ["gender", "sex"],
  phone: ["phone", "mobile", "phoneno", "mobileno", "contact"],
  email: ["email", "emailid", "mail"],
  shift: ["shift", "shiftname"],
  manager_code: ["reportingmanagercode", "managercode", "reportingmanager"],
  join_date: ["joindate", "joiningdate", "doj", "dateofjoining"],
  status: ["status"],
};

function defaultDeviceIds() {
  if (getSettings().auto_push_employees === "0") return [];
  return getDb().prepare("SELECT id FROM devices WHERE enabled=1 AND ip IS NOT NULL AND ip<>''").all().map((d) => d.id);
}

function importRows(rows, mode) {
  const db = getDb();
  const shifts = new Map(db.prepare("SELECT id, name FROM shifts").all().map((s) => [s.name.toLowerCase(), s.id]));
  const byCode = db.prepare("SELECT * FROM employees WHERE enroll_no=?");
  const result = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  const managerLinks = [];
  const forUpload = [];

  db.transaction(() => {
    rows.forEach((raw) => {
      const line = raw.line;
      try {
        const r = { ...raw };
        delete r.line;
        if (r.shift !== undefined && r.shift !== "") r.shift_id = shifts.get(String(r.shift).trim().toLowerCase()) || null;
        if (r.status !== undefined && r.status !== "") r.active = /^(inactive|resigned|left|0|no)$/i.test(String(r.status).trim()) ? 0 : 1;
        const existing = byCode.get(String(r.enroll_no ?? "").trim());
        if (existing && mode === "insert") { result.skipped++; return; }
        if (!existing && isSuppressed(String(r.enroll_no ?? "").trim())) {
          throw new Error(`Code ${String(r.enroll_no).trim()} belongs to a deleted employee and is blocked. Re-enroll it from Settings → Integrations → Device users first`);
        }
        // keep existing values for columns not present (or empty) in the file
        const given = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== ""));
        const merged = existing ? { ...existing, ...given } : given;
        const f = employeeFields(merged);
        if (existing) {
          db.prepare(`UPDATE employees SET ${FIELDS.map((k) => `${k}=@${k}`).join(",")} WHERE id=@id`).run({ ...f, id: existing.id });
          result.updated++;
        } else {
          db.prepare(`INSERT INTO employees (enroll_no,${FIELDS.join(",")}) VALUES (@enroll_no,${FIELDS.map((k) => `@${k}`).join(",")})`).run(f);
          result.inserted++;
        }
        if (r.manager_code) managerLinks.push([f.enroll_no, String(r.manager_code).trim()]);
        if (f.active) forUpload.push({ enroll_no: f.enroll_no, name: f.name, card_no: f.card_no, pin: /^\d{1,8}$/.test(String(r.pin || "")) ? String(r.pin) : "" });
      } catch (e) {
        result.errors.push({ line, error: e.message });
      }
    });
    // reporting managers are linked after all rows exist, so the file order doesn't matter
    const link = db.prepare(`UPDATE employees SET reporting_manager_id =
      (SELECT id FROM employees WHERE enroll_no=? AND enroll_no<>?) WHERE enroll_no=?`);
    for (const [code, mgr] of managerLinks) link.run(mgr, code, code);
  })();
  return { result, forUpload };
}

function startUpload(forUpload, deviceIds, label, errors) {
  if (!forUpload.length || !deviceIds.length) return null;
  const started = startUploadJob(forUpload, deviceIds, label);
  if (!started.ok) errors.push({ line: "-", error: `${started.error}; auto-sync will add these employees to the devices later` });
  return started.ok ? started.job : null;
}

export const POST = api(async (req) => {
  const multipart = (req.headers.get("content-type") || "").includes("multipart/form-data");

  if (!multipart) {
    const b = await body(req);
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) throw badRequest("The file has no rows");
    if (rows.length > 20000) throw badRequest("At most 20,000 rows per import");
    const { result, forUpload } = importRows(rows.map((r, i) => ({ ...r, line: i + 2 })), b.mode); // header is line 1
    const deviceIds = Array.isArray(b.deviceIds) ? b.deviceIds.map(Number).filter(Boolean) : defaultDeviceIds();
    const job = startUpload(forUpload, deviceIds, "Employee import", result.errors);
    return { ok: true, ...result, job };
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Choose a file to import");
  const sheet = await readSheet(file, SHEET_FIELDS, ["enroll_no", "name"]);
  if (!sheet.rows) throw badRequest("Could not find the header row. The sheet needs columns for the employee code (e.g. 'Employee Code' or 'Enroll No') and 'Name'.");
  if (!sheet.rows.length) throw badRequest("No employee rows found under the header");
  if (sheet.rows.length > 20000) throw badRequest("At most 20,000 rows per import");
  // cells to text (Excel dates -> YYYY-MM-DD, numeric codes without ".0")
  const rows = sheet.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "line" ? v : cellText(v).replace(/\.0+$/, "")])));
  const { result, forUpload } = importRows(rows, form.get("mode") === "insert" ? "insert" : "upsert");
  let deviceIds = null;
  try { deviceIds = JSON.parse(form.get("deviceIds") || "null"); } catch {}
  deviceIds = Array.isArray(deviceIds) ? deviceIds.map(Number).filter(Boolean) : defaultDeviceIds();
  const job = form.get("upload") === "0" ? null : startUpload(forUpload, deviceIds, `Import of ${file.name}`, result.errors);
  return { ok: true, ...result, columns: sheet.columns, job };
});
