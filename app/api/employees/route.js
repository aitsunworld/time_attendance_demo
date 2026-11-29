import { api, currentAdmin, body, csvResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { NextResponse } from "next/server";
import { suppressedInfo, unsuppress } from "@/lib/deviceUsers";
import { audit } from "@/lib/audit";
import credentials from "@/lib/credentials";
import { employeeFields, devicePin } from "@/lib/validate";
import { uploadEmployee } from "@/lib/devices";
import { employeeWhere, dimensionOptions } from "@/lib/employeeFilter";

export const dynamic = "force-dynamic";

const SORTS = {
  code: "CAST(e.enroll_no AS INTEGER), e.enroll_no",
  name: "e.name COLLATE NOCASE",
  branch: "IFNULL(e.branch,'~'), e.name",
  department: "IFNULL(e.department,'~'), e.name",
  category: "IFNULL(e.category,'~'), e.name",
  location: "IFNULL(e.location,'~'), e.name",
  last_punch: "last_punch",
  join_date: "IFNULL(e.join_date,'9999')",
};

export const CSV_COLUMNS = [
  { key: "enroll_no", label: "Enroll No" }, { key: "name", label: "Name" }, { key: "card_no", label: "Card No" },
  { key: "branch", label: "Branch" }, { key: "department", label: "Department" }, { key: "category", label: "Category" },
  { key: "location", label: "Location" }, { key: "designation", label: "Designation" }, { key: "gender", label: "Gender" },
  { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "shift_name", label: "Shift" },
  { key: "manager_code", label: "Reporting Manager Code" }, { key: "join_date", label: "Join Date" }, { key: "status", label: "Status" },
];

// GET filters: q, code, name, branch, department, category, location, status (working|inactive|all), managerId
// Paging only when ?page= is given (older pages fetch the full list).
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const db = getDb();
  const w = employeeWhere(p);
  const base = `FROM employees e
    LEFT JOIN shifts s ON s.id = e.shift_id
    LEFT JOIN employees m ON m.id = e.reporting_manager_id
    WHERE ${w.sql}`;
  const cols = `e.*, s.name AS shift_name, m.name AS manager_name, m.enroll_no AS manager_code,
    CASE WHEN e.active=1 THEN 'Working' ELSE 'Inactive' END AS status,
    (SELECT MAX(punch_time) FROM attendance_logs l WHERE l.enroll_no = e.enroll_no) AS last_punch,
    (SELECT COUNT(*) FROM employees r WHERE r.reporting_manager_id = e.id) AS reportees`;
  const dir = p.get("dir") === "desc" ? "DESC" : "ASC";
  const order = `${SORTS[p.get("sort")] || SORTS.code} ${dir}`.replace(/, /g, ` ${dir}, `);

  if (p.get("format") === "csv") {
    const rows = db.prepare(`SELECT ${cols} ${base} ORDER BY ${order}`).all(...w.args);
    return csvResponse("employees.csv", CSV_COLUMNS, rows);
  }

  const departments = db.prepare("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL AND department<>'' ORDER BY 1").all().map((r) => r.department);
  if (!p.get("page")) {
    const employees = db.prepare(`SELECT ${cols} ${base} ORDER BY ${order}`).all(...w.args);
    return { ok: true, employees, departments };
  }
  const pageSize = Math.min(200, Math.max(5, Number(p.get("pageSize")) || 25));
  const total = db.prepare(`SELECT COUNT(*) c ${base}`).get(...w.args).c;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Number(p.get("page")) || 1));
  const employees = db.prepare(`SELECT ${cols} ${base} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...w.args, pageSize, (page - 1) * pageSize);
  const counts = db.prepare("SELECT SUM(active=1) working, SUM(active=0) inactive, COUNT(*) total FROM employees").get();
  const managers = db.prepare(`SELECT DISTINCT m.id, m.enroll_no, m.name FROM employees m
    JOIN employees r ON r.reporting_manager_id = m.id ORDER BY m.name`).all();
  return { ok: true, employees, departments, total, page, pages, pageSize, options: dimensionOptions(db), counts, managers };
});

// Body may include deviceIds: [..] and device_password to also create the user on those devices.
export const POST = api(async (req) => {
  const b = await body(req);
  const f = employeeFields(b);
  const pin = devicePin(b);
  // a deleted employee's ID stays blocked until someone deliberately re-enrolls it
  const blocked = suppressedInfo(f.enroll_no);
  if (blocked && !b.reenroll) {
    return NextResponse.json({ ok: false, code: "suppressed", suppressed: blocked,
      error: `Code ${f.enroll_no} belonged to ${blocked.former_name || "a deleted employee"} and is blocked. Confirm re-enrollment to reuse it.` }, { status: 409 });
  }
  if (blocked) unsuppress(f.enroll_no, { restore: !!b.restore_punches });
  const r = getDb().prepare(`INSERT INTO employees (enroll_no,name,card_no,department,designation,phone,email,shift_id,join_date,active,
      branch,category,location,gender,reporting_manager_id)
    VALUES (@enroll_no,@name,@card_no,@department,@designation,@phone,@email,@shift_id,@join_date,@active,
      @branch,@category,@location,@gender,@reporting_manager_id)`).run(f);
  const actor = await currentAdmin();
  audit({ actor, req, action: blocked ? "EMPLOYEE_REENROLLED" : "EMPLOYEE_CREATED", entity: "employees", id: r.lastInsertRowid,
    changes: { enroll_no: f.enroll_no, name: f.name, department: f.department, branch: f.branch, card: f.card_no ? "set" : undefined } });
  // credentials: the card number becomes an RFID_CARD credential automatically (DB trigger); a PIN is stored hashed
  if (pin) credentials.add(r.lastInsertRowid, { credential_type: "PIN", pin }, { actor, req });
  const ids = (Array.isArray(b.deviceIds) ? b.deviceIds : []).map(Number).filter(Boolean);
  const devices = ids.length ? await uploadEmployee(ids, f, pin) : [];
  return { ok: true, id: r.lastInsertRowid, devices };
});
