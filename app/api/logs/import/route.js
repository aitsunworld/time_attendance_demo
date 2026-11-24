import ExcelJS from "exceljs";
import { api, badRequest } from "@/lib/api";
import { getDb, getSettings } from "@/lib/db";
import { startUploadJob } from "@/lib/devices";
import { readSheet } from "@/lib/excel";

export const dynamic = "force-dynamic";

const FIELDS = {
  enroll_no: ["employeecode", "empcode", "enrollno", "enrollnumber", "enroll", "code", "userid", "employeeid", "empid", "empno", "employeeno", "id"],
  name: ["name", "employeename", "empname", "fullname"],
  department: ["department", "dept"],
  datetime: ["punchtime", "punchdatetime", "datetime", "timestamp", "logtime", "attendancetime", "punch", "datetimeofpunch"],
  date: ["date", "punchdate", "attendancedate", "logdate"],
  time: ["time", "intime", "punchtimeonly", "clocktime"],
  type: ["punchtype", "type", "inout", "io", "direction", "status"],
  device: ["device", "devicename", "terminal", "machine"],
  note: ["note", "remark", "remarks", "reason"],
};

const pad = (n) => String(n).padStart(2, "0");
const validYmd = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();

// Excel serial day number -> {date, time}
function fromSerial(n) {
  const ms = Math.round((n - 25569) * 86400000); // days since 1970-01-01
  const d = new Date(ms);
  return fromUtcDate(d);
}
function fromUtcDate(d) {
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
    hasTime: d.getUTCHours() + d.getUTCMinutes() + d.getUTCSeconds() > 0,
    timeOnly: d.getUTCFullYear() < 1901, // Excel time-only cells come back as 1899-12-30
  };
}

function parseDateText(s) {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s); // yyyy-mm-dd
  if (m) return validYmd(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s); // dd-mm-yyyy (or mm-dd-yyyy when the 2nd part > 12)
  if (m) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return validYmd(+m[3], mo, d) ? `${m[3]}-${pad(mo)}-${pad(d)}` : null;
  }
  const mon = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  m = /^(\d{1,2})[-/ .]([A-Za-z]{3})[A-Za-z]*[-/ .,]+(\d{4})/.exec(s); // 24-Nov-2026
  if (m && mon[m[2].toLowerCase()]) {
    const mo = mon[m[2].toLowerCase()];
    return validYmd(+m[3], mo, +m[1]) ? `${m[3]}-${pad(mo)}-${pad(m[1])}` : null;
  }
  return null;
}

function parseTimeText(s) {
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?/.exec(s);
  if (!m) return null;
  let h = +m[1];
  const mi = +m[2], se = +(m[3] || 0);
  if (m[4]) {
    const pm = m[4].toLowerCase() === "pm";
    if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12;
  }
  if (h > 23 || mi > 59 || se > 59) return null;
  return `${pad(h)}:${pad(mi)}:${pad(se)}`;
}

// Returns "YYYY-MM-DD HH:MM:SS" or null
function punchTime(rec) {
  let date = null, time = null;
  const take = (v, wantDate, wantTime) => {
    if (v === "" || v === null || v === undefined) return;
    if (v instanceof Date) {
      const x = fromUtcDate(v);
      if (wantDate && !x.timeOnly && !date) date = x.date;
      if (wantTime && (x.hasTime || x.timeOnly) && !time) time = x.time;
      return;
    }
    if (typeof v === "number") {
      const x = fromSerial(v);
      if (wantDate && v >= 1 && !date) date = x.date;
      if (wantTime && v % 1 !== 0 && !time) time = x.time;
      return;
    }
    const s = String(v).trim();
    if (wantDate && !date) date = parseDateText(s);
    if (wantTime && !time) {
      const rest = s.replace(/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}T?|^\d{1,2}[-/.][A-Za-z0-9]{1,9}[-/., ]+\d{4}/, "");
      time = parseTimeText(rest);
    }
  };
  take(rec.datetime, true, true);
  take(rec.date, true, false);
  take(rec.time, false, true);
  if (!date || !time) return null;
  return `${date} ${time}`;
}

function ioMode(v) {
  const s = String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const map = {
    in: 1, checkin: 1, cin: 1, i: 1, entry: 1, clockin: 1,
    out: 2, checkout: 2, cout: 2, o: 2, exit: 2, clockout: 2,
    breakin: 3, breakout: 4, otin: 5, overtimein: 5, otout: 6, overtimeout: 6,
  };
  return map[s] ?? null;
}

// POST multipart: file, createEmployees ("1"/"0"), uploadNew ("1"/"0"), deviceIds (JSON)
export const POST = api(async (req) => {
  const form = await req.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Choose a file to import");
  const createEmployees = form.get("createEmployees") !== "0";
  const uploadNew = form.get("uploadNew") !== "0";
  let deviceIds = [];
  try { deviceIds = JSON.parse(form.get("deviceIds") || "[]").map(Number).filter(Boolean); } catch {}

  // header needs the employee code and either a combined date-time or a date column
  let sheet = await readSheet(file, FIELDS, ["enroll_no", "datetime"]);
  if (!sheet.rows) sheet = await readSheet(file, FIELDS, ["enroll_no", "date"]);
  if (!sheet.rows) throw badRequest("Could not find the header row. Needed columns: 'Employee Code' and either 'Punch Time' (date and time) or 'Date' + 'Time'. Download the sample file for the layout.");
  if (!sheet.rows.length) throw badRequest("No punch rows found under the header");

  const db = getDb();
  const devices = Object.fromEntries(db.prepare("SELECT id, name, device_sn FROM devices").all()
    .flatMap((d) => [[d.name.toLowerCase(), d.id], ...(d.device_sn ? [[String(d.device_sn).toLowerCase(), d.id]] : [])]));
  const defaultShift = Number(getSettings().default_shift_id) || null;
  const findEmp = db.prepare("SELECT id, name FROM employees WHERE enroll_no=?");
  const addEmp = db.prepare("INSERT INTO employees (enroll_no, name, department, shift_id, active) VALUES (?,?,?,?,1)");
  const fixName = db.prepare("UPDATE employees SET name=? WHERE id=?");
  const exists = db.prepare("SELECT 1 FROM attendance_logs WHERE enroll_no=? AND punch_time=? LIMIT 1");
  const addLog = db.prepare(`INSERT INTO attendance_logs (device_id, enroll_no, punch_time, verify_mode, io_mode, source, note)
    VALUES (?,?,?,NULL,?, 'import', ?)`);

  let imported = 0, duplicates = 0;
  const errors = [];
  const newEmployees = new Map(); // enroll -> {enroll_no, name}
  const skippedUnknown = new Set();
  db.transaction(() => {
    for (const r of sheet.rows) {
      const enroll = String(r.enroll_no ?? "").trim().replace(/\.0+$/, "");
      if (!/^[A-Za-z0-9]{1,16}$/.test(enroll)) { errors.push({ line: r.line, error: `Invalid employee code '${r.enroll_no}'` }); continue; }
      const t = punchTime(r);
      if (!t) { errors.push({ line: r.line, error: `Could not read the date/time for ${enroll}` }); continue; }
      const name = String(r.name ?? "").trim();

      let emp = findEmp.get(enroll);
      if (!emp) {
        if (!createEmployees) { skippedUnknown.add(enroll); continue; }
        addEmp.run(enroll, name || `User ${enroll}`, String(r.department ?? "").trim() || null, defaultShift);
        emp = findEmp.get(enroll);
        newEmployees.set(enroll, { enroll_no: enroll, name: name || `User ${enroll}` });
      } else if (name && /^User [A-Za-z0-9]+$/.test(emp.name)) {
        fixName.run(name, emp.id); // replace a placeholder name with the real one from the file
      }

      if (exists.get(enroll, t)) { duplicates++; continue; }
      const devName = String(r.device ?? "").trim().toLowerCase();
      const deviceId = devName ? devices[devName] ?? null : null;
      const io = ioMode(r.type);
      if (r.type !== "" && r.type !== undefined && io === null) errors.push({ line: r.line, error: `Unknown punch type '${r.type}' for ${enroll}; imported without type` });
      addLog.run(deviceId, enroll, t, io, String(r.note ?? "").trim() || null);
      imported++;
    }
  })();

  let job = null;
  if (newEmployees.size && uploadNew && deviceIds.length) {
    const started = startUploadJob([...newEmployees.values()], deviceIds, `New employees from ${file.name}`);
    job = started.ok ? started.job : null;
    if (!started.ok) errors.push({ line: "-", error: `${started.error}; auto-sync will add the new employees to the devices later` });
  }
  if (skippedUnknown.size) {
    errors.push({ line: "-", error: `Skipped punches of ${skippedUnknown.size} unknown employee code(s): ${[...skippedUnknown].slice(0, 15).join(", ")}${skippedUnknown.size > 15 ? "…" : ""}` });
  }
  return {
    ok: true, total: sheet.rows.length, imported, duplicates,
    created: newEmployees.size, created_list: [...newEmployees.values()].slice(0, 50),
    errors: errors.slice(0, 300), error_count: errors.length, columns: sheet.columns, job,
  };
});

// GET ?format=xlsx|csv : sample file
export const GET = api(async (req) => {
  const format = new URL(req.url).searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const header = ["Employee Code", "Name", "Department", "Punch Time", "Punch Type", "Device", "Note"];
  const rows = [
    ["E50034", "Hamed Issa", "Plant Employees", "2026-11-24 08:02", "In", "", ""],
    ["E50034", "Hamed Issa", "Plant Employees", "2026-11-24 17:05", "Out", "", ""],
    ["E50046", "Mohd Nassir", "Office Misfah", "2026-11-24 07:58", "In", "", ""],
    ["E50046", "Mohd Nassir", "Office Misfah", "2026-11-24 13:00", "Break Out", "", "Lunch"],
    ["E50046", "Mohd Nassir", "Office Misfah", "2026-11-24 13:45", "Break In", "", ""],
    ["E50046", "Mohd Nassir", "Office Misfah", "2026-11-24 16:30", "Out", "", ""],
  ];
  if (format === "csv") {
    const text = [header, ...rows].map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\r\n");
    return new Response("﻿" + text + "\r\n", {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="punch-import-sample.csv"' },
    });
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Punches");
  ws.addRow(header).font = { bold: true };
  rows.forEach((r) => ws.addRow(r));
  ws.columns = [{ width: 16 }, { width: 22 }, { width: 18 }, { width: 20 }, { width: 12 }, { width: 18 }, { width: 18 }];
  // Punch Time kept as text (YYYY-MM-DD HH:MM) so Excel does not reformat it
  ws.getColumn(4).numFmt = "@";
  const help = wb.addWorksheet("How to fill");
  [
    ["Column", "Required", "Notes"],
    ["Employee Code", "Yes", "Enroll number on the device (letters and digits). Unknown codes are created as new employees."],
    ["Name", "For new employees", "Used when the employee does not exist yet."],
    ["Department", "No", "Used when the employee does not exist yet."],
    ["Punch Time", "Yes", "Date and time, e.g. 2026-11-24 08:02 or 24-11-2026 8:02 AM. Or use separate 'Date' and 'Time' columns."],
    ["Punch Type", "No", "In, Out, Break In, Break Out, OT In, OT Out. Leave empty to set it automatically per day: first punch Check In, last Check Out, the ones between Break Out / Break In."],
    ["Device", "No", "Device name as in the app, if you want the punch linked to a device."],
    ["Note", "No", "Free text, e.g. a reason."],
  ].forEach((r, i) => { const row = help.addRow(r); if (i === 0) row.font = { bold: true }; });
  help.columns = [{ width: 16 }, { width: 18 }, { width: 100 }];
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="punch-import-sample.xlsx"',
    },
  });
});
