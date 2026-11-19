import { api, body, csvResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { employeeFields, devicePin } from "@/lib/validate";
import { uploadEmployee } from "@/lib/devices";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const q = `%${p.get("q") || ""}%`;
  const rows = getDb().prepare(`
    SELECT e.*, s.name AS shift_name,
      (SELECT MAX(punch_time) FROM attendance_logs l WHERE l.enroll_no = e.enroll_no) AS last_punch
    FROM employees e LEFT JOIN shifts s ON s.id = e.shift_id
    WHERE (e.name LIKE ? OR e.enroll_no LIKE ? OR IFNULL(e.department,'') LIKE ? OR IFNULL(e.card_no,'') LIKE ?)
    ORDER BY CAST(e.enroll_no AS INTEGER), e.enroll_no`).all(q, q, q, q);
  if (p.get("format") === "csv") {
    return csvResponse("employees.csv", [
      { key: "enroll_no", label: "Enroll No" }, { key: "name", label: "Name" }, { key: "card_no", label: "Card No" }, { key: "department", label: "Department" },
      { key: "designation", label: "Designation" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" },
      { key: "shift_name", label: "Shift" }, { key: "join_date", label: "Join Date" }, { key: "active", label: "Active" },
    ], rows);
  }
  const departments = getDb().prepare("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL AND department<>'' ORDER BY 1").all().map((r) => r.department);
  return { ok: true, employees: rows, departments };
});

// Body may include deviceIds: [..] and device_password to also create the user on those devices.
export const POST = api(async (req) => {
  const b = await body(req);
  const f = employeeFields(b);
  const pin = devicePin(b);
  const r = getDb().prepare(`INSERT INTO employees (enroll_no,name,card_no,department,designation,phone,email,shift_id,join_date,active)
    VALUES (@enroll_no,@name,@card_no,@department,@designation,@phone,@email,@shift_id,@join_date,@active)`).run(f);
  const ids = (Array.isArray(b.deviceIds) ? b.deviceIds : []).map(Number).filter(Boolean);
  const devices = ids.length ? await uploadEmployee(ids, f, pin) : [];
  return { ok: true, id: r.lastInsertRowid, devices };
});
