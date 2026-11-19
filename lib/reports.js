// Attendance calculation: turns raw punches into daily records and monthly summaries.
const { getDb, getSettings } = require("./db");

const toMin = (hhmm) => {
  const [h, m] = String(hhmm || "0:0").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const fmtHM = (mins) => {
  if (mins === null || mins === undefined) return "";
  const sign = mins < 0 ? "-" : "";
  const a = Math.abs(Math.round(mins));
  return `${sign}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dateRange(from, to) {
  const out = [];
  const d = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  if (isNaN(d) || isNaN(end)) return out;
  let guard = 0;
  while (d <= end && guard++ < 400) {
    out.push(ymd(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function dailyReport({ from, to, employeeId, department, deviceId }) {
  const db = getDb();
  const settings = getSettings();
  const weeklyOff = String(settings.weekly_off || "").split(",").filter((x) => x !== "").map(Number);
  const today = ymd(new Date());

  let empSql = `SELECT e.*, s.name AS shift_name, s.start_time, s.end_time, s.grace_minutes, s.early_minutes,
                       s.half_day_hours, s.full_day_hours
                FROM employees e LEFT JOIN shifts s ON s.id = e.shift_id WHERE e.active = 1`;
  const empArgs = [];
  if (employeeId) { empSql += " AND e.id = ?"; empArgs.push(employeeId); }
  if (department) { empSql += " AND e.department = ?"; empArgs.push(department); }
  empSql += " ORDER BY CAST(e.enroll_no AS INTEGER), e.enroll_no";
  const employees = db.prepare(empSql).all(...empArgs);

  let logSql = "SELECT enroll_no, punch_time FROM attendance_logs WHERE punch_time >= ? AND punch_time <= ?";
  const logArgs = [`${from} 00:00:00`, `${to} 23:59:59`];
  if (deviceId) { logSql += " AND device_id = ?"; logArgs.push(deviceId); }
  logSql += " ORDER BY punch_time";
  const punches = new Map(); // enroll|date -> [times]
  for (const l of db.prepare(logSql).all(...logArgs)) {
    const key = `${l.enroll_no}|${l.punch_time.slice(0, 10)}`;
    if (!punches.has(key)) punches.set(key, []);
    punches.get(key).push(l.punch_time.slice(11, 16));
  }
  const holidays = new Map(db.prepare("SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?").all(from, to).map((h) => [h.date, h.name]));

  const rows = [];
  for (const date of dateRange(from, to)) {
    const dow = new Date(`${date}T00:00:00`).getDay();
    for (const e of employees) {
      const times = punches.get(`${e.enroll_no}|${date}`) || [];
      const unique = [...new Set(times)];
      const row = {
        date, employee_id: e.id, enroll_no: e.enroll_no, name: e.name, department: e.department || "",
        shift: e.shift_name || "-", first_in: "", last_out: "", punches: unique.join(" "), punch_count: unique.length,
        work_minutes: 0, late_minutes: 0, early_minutes: 0, overtime_minutes: 0, status: "",
      };
      if (unique.length) {
        row.first_in = unique[0];
        row.last_out = unique.length > 1 ? unique[unique.length - 1] : "";
        if (row.last_out) row.work_minutes = toMin(row.last_out) - toMin(row.first_in);
        if (e.start_time) {
          const late = toMin(row.first_in) - toMin(e.start_time);
          if (late > (e.grace_minutes || 0)) row.late_minutes = late;
        }
        if (e.end_time && row.last_out) {
          const early = toMin(e.end_time) - toMin(row.last_out);
          if (early > (e.early_minutes || 0)) row.early_minutes = early;
          const ot = toMin(row.last_out) - toMin(e.end_time);
          if (ot > 0) row.overtime_minutes = ot;
        }
        if (unique.length === 1) row.status = "Missing Out";
        else if (row.work_minutes < (e.half_day_hours || 4) * 60) row.status = "Half Day";
        else row.status = "Present";
      } else if (holidays.has(date)) {
        row.status = `Holiday${holidays.get(date) ? ` (${holidays.get(date)})` : ""}`;
      } else if (weeklyOff.includes(dow)) {
        row.status = "Weekly Off";
      } else if (date > today) {
        row.status = "-";
      } else if (e.join_date && date < e.join_date) {
        row.status = "-";
      } else {
        row.status = "Absent";
      }
      row.work_hours = fmtHM(row.work_minutes);
      row.late = row.late_minutes ? fmtHM(row.late_minutes) : "";
      row.early = row.early_minutes ? fmtHM(row.early_minutes) : "";
      row.overtime = row.overtime_minutes ? fmtHM(row.overtime_minutes) : "";
      rows.push(row);
    }
  }
  return rows;
}

function monthlySummary({ month, department, employeeId }) {
  const [y, m] = String(month).split("-").map(Number);
  const from = `${y}-${pad(m)}-01`;
  const to = ymd(new Date(y, m, 0));
  const daily = dailyReport({ from, to, department, employeeId });
  const map = new Map();
  for (const r of daily) {
    if (!map.has(r.employee_id)) {
      map.set(r.employee_id, {
        employee_id: r.employee_id, enroll_no: r.enroll_no, name: r.name, department: r.department, shift: r.shift,
        present: 0, half_day: 0, missing_out: 0, absent: 0, holidays: 0, weekly_off: 0, late_days: 0,
        late_minutes: 0, early_days: 0, overtime_minutes: 0, work_minutes: 0, days: [],
      });
    }
    const s = map.get(r.employee_id);
    if (r.status === "Present") s.present++;
    else if (r.status === "Half Day") s.half_day++;
    else if (r.status === "Missing Out") s.missing_out++;
    else if (r.status === "Absent") s.absent++;
    else if (r.status.startsWith("Holiday")) s.holidays++;
    else if (r.status === "Weekly Off") s.weekly_off++;
    if (r.late_minutes) { s.late_days++; s.late_minutes += r.late_minutes; }
    if (r.early_minutes) s.early_days++;
    s.overtime_minutes += r.overtime_minutes;
    s.work_minutes += r.work_minutes;
    s.days.push({ date: r.date, code: statusCode(r.status) });
  }
  return {
    from, to,
    rows: [...map.values()].map((s) => ({
      ...s,
      total_hours: fmtHM(s.work_minutes),
      total_late: fmtHM(s.late_minutes),
      total_overtime: fmtHM(s.overtime_minutes),
      payable_days: s.present + s.missing_out + s.half_day * 0.5 + s.holidays + s.weekly_off,
    })),
  };
}

function statusCode(status) {
  if (status === "Present") return "P";
  if (status === "Half Day") return "HD";
  if (status === "Missing Out") return "MO";
  if (status === "Absent") return "A";
  if (status.startsWith("Holiday")) return "H";
  if (status === "Weekly Off") return "WO";
  return "-";
}

module.exports = { dailyReport, monthlySummary, fmtHM, ymd };
