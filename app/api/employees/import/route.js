import { Readable } from "stream";
import ExcelJS from "exceljs";
import { api, badRequest } from "@/lib/api";
import { getDb, getSettings } from "@/lib/db";
import { startUploadJob } from "@/lib/devices";

export const dynamic = "force-dynamic";

// Accepted column headings (compared lowercase, letters/digits only)
const FIELDS = {
  enroll_no: ["enrollno", "enrollnumber", "enroll", "employeecode", "empcode", "code", "userid", "employeeid", "empid", "empno", "employeeno", "id"],
  name: ["name", "employeename", "empname", "fullname"],
  department: ["department", "dept", "departmentname"],
  designation: ["designation", "title", "jobtitle", "position"],
  card_no: ["cardno", "cardnumber", "card", "rfid"],
  pin: ["pin", "password", "devicepassword", "devicepin"],
  phone: ["phone", "mobile", "phoneno", "mobileno", "contact"],
  email: ["email", "emailid", "mail"],
  join_date: ["joindate", "joiningdate", "doj", "dateofjoining"],
  shift: ["shift", "shiftname"],
};
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const pad = (n) => String(n).padStart(2, "0");

function cellText(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return cellText(v.result);
    return "";
  }
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v);
}

async function readRows(file) {
  const buf = Buffer.from(await file.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  const name = (file.name || "").toLowerCase();
  let ws;
  if (name.endsWith(".csv")) ws = await wb.csv.read(Readable.from(buf));
  else if (name.endsWith(".xlsx")) { await wb.xlsx.load(buf); ws = wb.worksheets[0]; }
  else throw badRequest("Upload an .xlsx or .csv file (old .xls files: open in Excel and Save As .xlsx)");
  if (!ws) throw badRequest("The file has no sheets");

  // find the header row: first row (within the first 10) containing an enroll-number column
  let headerRow = 0, map = null;
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !map; r++) {
    const cols = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      const h = norm(cellText(cell.value));
      for (const [field, names] of Object.entries(FIELDS)) if (!cols[field] && names.includes(h)) cols[field] = c;
    });
    if (cols.enroll_no && cols.name) { map = cols; headerRow = r; }
  }
  if (!map) throw badRequest("Could not find the header row. The sheet needs columns for the employee code (e.g. 'Employee Code' or 'Enroll No') and 'Name'.");

  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (f) => (map[f] ? cellText(row.getCell(map[f]).value).trim() : "");
    const rec = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, get(f)]));
    if (!rec.enroll_no && !rec.name) continue; // blank line
    rows.push({ line: r, ...rec });
  }
  return { rows, columns: Object.keys(map) };
}

// POST multipart: file, upload ("1"/"0"), deviceIds (JSON array)
export const POST = api(async (req) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Choose a file to import");
  let deviceIds = [];
  try { deviceIds = JSON.parse(form.get("deviceIds") || "[]").map(Number).filter(Boolean); } catch {}
  const upload = form.get("upload") !== "0";

  const { rows, columns } = await readRows(file);
  if (!rows.length) throw badRequest("No employee rows found under the header");

  const db = getDb();
  const shifts = Object.fromEntries(db.prepare("SELECT id, name FROM shifts").all().map((s) => [s.name.toLowerCase(), s.id]));
  const defaultShift = Number(getSettings().default_shift_id) || null;
  const find = db.prepare("SELECT * FROM employees WHERE enroll_no=?");
  const ins = db.prepare(`INSERT INTO employees (enroll_no,name,card_no,department,designation,phone,email,shift_id,join_date,active)
    VALUES (@enroll_no,@name,@card_no,@department,@designation,@phone,@email,@shift_id,@join_date,1)`);
  const upd = db.prepare(`UPDATE employees SET name=@name, card_no=@card_no, department=@department, designation=@designation,
    phone=@phone, email=@email, shift_id=@shift_id, join_date=@join_date, active=1 WHERE id=@id`);

  let created = 0, updated = 0;
  const errors = [];
  const forUpload = [];
  const seen = new Set();
  db.transaction(() => {
    for (const r of rows) {
      const enroll = r.enroll_no.trim();
      if (!/^[A-Za-z0-9]{1,16}$/.test(enroll)) { errors.push({ line: r.line, error: `Invalid employee code '${r.enroll_no}' (1-16 letters/digits)` }); continue; }
      if (!r.name) { errors.push({ line: r.line, error: `Name missing for ${enroll}` }); continue; }
      if (seen.has(enroll)) { errors.push({ line: r.line, error: `Duplicate employee code ${enroll} in the file (first one used)` }); continue; }
      seen.add(enroll);
      if (r.card_no && !/^\d{1,10}$/.test(r.card_no)) { errors.push({ line: r.line, error: `Card number for ${enroll} must be digits; imported without card` }); r.card_no = ""; }
      if (r.pin && !/^\d{1,8}$/.test(r.pin)) { errors.push({ line: r.line, error: `PIN for ${enroll} must be 1-8 digits; ignored` }); r.pin = ""; }
      const shiftId = r.shift ? shifts[r.shift.toLowerCase()] : undefined;
      if (r.shift && !shiftId) errors.push({ line: r.line, error: `Unknown shift '${r.shift}' for ${enroll}; default shift used` });
      const join = /^\d{4}-\d{2}-\d{2}$/.test(r.join_date) ? r.join_date : null;
      const old = find.get(enroll);
      // keep existing values when the file leaves a column empty
      const rec = {
        enroll_no: enroll, name: r.name,
        card_no: r.card_no || old?.card_no || null,
        department: r.department || old?.department || null,
        designation: r.designation || old?.designation || null,
        phone: r.phone || old?.phone || null,
        email: r.email || old?.email || null,
        shift_id: shiftId || old?.shift_id || defaultShift,
        join_date: join || old?.join_date || null,
      };
      if (old) { upd.run({ ...rec, id: old.id }); updated++; } else { ins.run(rec); created++; }
      forUpload.push({ enroll_no: enroll, name: r.name, card_no: rec.card_no, pin: r.pin || "" });
    }
  })();

  let job = null;
  if (upload && deviceIds.length && forUpload.length) {
    const started = startUploadJob(forUpload, deviceIds, `Import of ${file.name}`);
    job = started.job;
    if (!started.ok) errors.push({ line: "-", error: started.error + "; the scheduled auto-sync will upload these employees" });
  }
  return { ok: true, created, updated, total: rows.length, errors, columns, job };
});

// GET: template CSV
export const GET = api(async () => new Response(
  "﻿Employee Code,Name,Department,Designation,Card No,PIN,Phone,Email,Join Date,Shift\r\n" +
  "E50001,Sample Employee,Office,Clerk,,,,,2026-01-01,General\r\n",
  { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="employee-import-template.csv"' } },
));
