// Attendance calculation: turns raw punches into daily records and monthly summaries.
const { getDb, getSettings } = require("./db");
const { ensureRoster, rosterMap } = require("./roster");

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
// minutes -> hours.minutes number, e.g. 11138 -> 185.38, 430 -> 7.1 (7 h 10 min, as Excel shows it)
const hDotM = (mins) => {
  const m = Math.max(0, Math.round(mins || 0));
  return Number(`${Math.floor(m / 60)}.${pad(m % 60)}`);
};
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Approved leave per employee-day: Map "employeeId|YYYY-MM-DD" -> {code, name, paid, half}.
// Safe when the leave tables have not been created yet (no leave module used): returns an empty map.
function approvedLeave(db, from, to) {
  const out = new Map();
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('leave_requests','leave_types')").all().length === 2;
  if (!has) return out;
  const rows = db.prepare(`SELECT r.employee_id, r.from_date, r.to_date, r.half_day, t.code, t.name, t.paid
    FROM leave_requests r JOIN leave_types t ON t.id = r.leave_type_id
    WHERE r.status = 'approved' AND r.from_date <= ? AND r.to_date >= ?`).all(to, from);
  for (const r of rows) {
    const start = r.from_date < from ? from : r.from_date;
    const end = r.to_date > to ? to : r.to_date;
    for (const d of dateRange(start, end)) {
      out.set(`${r.employee_id}|${d}`, { code: r.code, name: r.name, paid: r.paid ? 1 : 0, half: r.half_day ? 1 : 0 });
    }
  }
  return out;
}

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

// empFilter: optional {sql, args} from lib/employeeFilter (alias "e") to narrow the employees
function dailyReport({ from, to, employeeId, department, deviceId, empFilter }) {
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
  if (empFilter) { empSql += ` AND (${empFilter.sql})`; empArgs.push(...empFilter.args); }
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
  const leaves = approvedLeave(db, from, to);
  // Shift rules: a roster entry for the day (shift or day off) overrides the employee's default shift.
  ensureRoster();
  const shiftsById = new Map(db.prepare("SELECT * FROM shifts").all().map((sh) => [sh.id, sh]));
  const roster = rosterMap(from, to, employees.map((e) => e.id));

  const rows = [];
  for (const date of dateRange(from, to)) {
    const dow = new Date(`${date}T00:00:00`).getDay();
    for (const e of employees) {
      const rs = roster.get(`${e.id}|${date}`);
      const sh = rs ? (rs.is_off ? null : shiftsById.get(rs.shift_id) || null) : shiftsById.get(e.shift_id) || null;
      const overnight = sh && sh.end_time <= sh.start_time;
      const times = punches.get(`${e.enroll_no}|${date}`) || [];
      const unique = [...new Set(times)];
      const row = {
        date, employee_id: e.id, enroll_no: e.enroll_no, name: e.name, department: e.department || "",
        branch: e.branch || "", category: e.category || "", location: e.location || "", shift_start: sh?.start_time || "",
        shift: rs?.is_off ? "Off (roster)" : sh?.name || "-", rostered: !!rs,
        expected_minutes: 0, shift_minutes: 0, first_in: "", last_out: "", punches: unique.join(" "), punch_count: unique.length,
        work_minutes: 0, late_minutes: 0, early_minutes: 0, overtime_minutes: 0, status: "",
        // roster day off -> off day; rostered shift on a weekly-off weekday -> working day
        day_type: holidays.has(date) ? "holiday" : rs ? (rs.is_off ? "weekoff" : "work") : weeklyOff.includes(dow) ? "weekoff" : "work",
        single_entry: unique.length === 1,
        leave: 0, leave_code: "", leave_paid: 0,
      };
      if (row.day_type === "work" && sh) {
        row.expected_minutes = Math.round((sh.full_day_hours || 8) * 60);
        // scheduled time on the clock: shift length minus its unpaid break (overnight shifts wrap past midnight)
        const len = ((toMin(sh.end_time) - toMin(sh.start_time) + 1440) % 1440) || 1440;
        row.shift_minutes = Math.max(0, len - (Number(sh.break_minutes) || 0));
      }
      // approved leave only matters on working days (leave days already exclude weekly offs and holidays)
      const lv = row.day_type === "work" ? leaves.get(`${e.id}|${date}`) : null;
      if (unique.length) {
        row.first_in = unique[0];
        row.last_out = unique.length > 1 ? unique[unique.length - 1] : "";
        if (row.last_out) {
          row.work_minutes = toMin(row.last_out) - toMin(row.first_in);
          // unpaid break from the shift is deducted once the person has been in longer than the break
          const brk = Number(sh?.break_minutes) || 0;
          if (brk && row.work_minutes > brk) row.work_minutes -= brk;
        }
        if (sh?.start_time) {
          const late = toMin(row.first_in) - toMin(sh.start_time);
          if (late > (sh.grace_minutes || 0)) row.late_minutes = late;
        }
        // overnight shifts end on the next calendar day, so early-out/overtime can't be judged from one day's punches
        if (sh?.end_time && row.last_out && !overnight) {
          const early = toMin(sh.end_time) - toMin(row.last_out);
          if (early > (sh.early_minutes || 0)) row.early_minutes = early;
          const ot = toMin(row.last_out) - toMin(sh.end_time);
          if (ot > 0) row.overtime_minutes = ot;
        }
        if (unique.length === 1) row.status = "Missing Out";
        else if (row.work_minutes < (sh?.half_day_hours || 4) * 60) row.status = "Half Day";
        else row.status = "Present";
        // half-day leave + a worked half day = a full day; punches on a full leave day are treated as worked
        if (lv && lv.half && row.status === "Half Day") { row.leave = 0.5; row.leave_code = lv.code; row.leave_paid = lv.paid; }
      } else if (lv && !(e.join_date && date < e.join_date)) {
        // no punches on an approved leave day: full leave, or half leave + half absent
        row.leave = lv.half ? 0.5 : 1;
        row.leave_code = lv.code;
        row.leave_paid = lv.paid;
        row.status = lv.half ? "Half Leave" : "Leave";
      } else if (holidays.has(date)) {
        row.status = `Holiday${holidays.get(date) ? ` (${holidays.get(date)})` : ""}`;
      } else if (row.day_type === "weekoff") {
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
        leave: 0, paid_leave: 0,
        late_minutes: 0, early_days: 0, overtime_minutes: 0, work_minutes: 0, days: [],
      });
    }
    const s = map.get(r.employee_id);
    if (r.status === "Present") s.present++;
    else if (r.status === "Half Day") s.half_day++;
    else if (r.status === "Missing Out") s.missing_out++;
    else if (r.status === "Absent") s.absent++;
    else if (r.status === "Half Leave") s.absent += 0.5;
    else if (r.status.startsWith("Holiday")) s.holidays++;
    else if (r.status === "Weekly Off") s.weekly_off++;
    if (r.late_minutes) { s.late_days++; s.late_minutes += r.late_minutes; }
    if (r.early_minutes) s.early_days++;
    s.overtime_minutes += r.overtime_minutes;
    s.work_minutes += r.work_minutes;
    s.leave += r.leave;
    if (r.leave_paid) s.paid_leave += r.leave;
    s.days.push({ date: r.date, code: statusCode(r.status) });
  }
  return {
    from, to,
    rows: [...map.values()].map((s) => ({
      ...s,
      total_hours: fmtHM(s.work_minutes),
      total_late: fmtHM(s.late_minutes),
      total_overtime: fmtHM(s.overtime_minutes),
      payable_days: s.present + s.missing_out + s.half_day * 0.5 + s.holidays + s.weekly_off + s.paid_leave,
    })),
  };
}

// Biomax-style monthly reports (Period Wise, Summary, Work Duration) from one calculation.
// Day codes: P present, A absent, H holiday, HP present on holiday, WO weekly off, WOP present on weekly off,
// HD half day, "-" not applicable (future / before joining). Single-punch days count as P with se=true.
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayCode(r) {
  if (r.punch_count) {
    if (r.day_type === "holiday") return "HP";
    if (r.day_type === "weekoff") return "WOP";
    if (r.status === "Half Day") return "HD";
    return "P";
  }
  if (r.status.startsWith("Holiday")) return "H";
  if (r.status === "Weekly Off") return "WO";
  if (r.status === "Absent") return "A";
  if (r.status === "Leave") return "L";
  if (r.status === "Half Leave") return "HL";
  return "-";
}

function monthlyDetail({ month, department, employeeId }) {
  const [y, m] = String(month).split("-").map(Number);
  const from = `${y}-${pad(m)}-01`;
  const to = ymd(new Date(y, m, 0));
  const daily = dailyReport({ from, to, department, employeeId });
  const days = dateRange(from, to).map((d, i) => {
    const dt = new Date(`${d}T00:00:00`);
    return { date: d, n: i + 1, label: `${pad(dt.getDate())}-${MON[dt.getMonth()]}`, dow: DOW[dt.getDay()] };
  });

  const emps = new Map();
  for (const r of daily) {
    if (!emps.has(r.employee_id)) {
      emps.set(r.employee_id, {
        employee_id: r.employee_id, enroll_no: r.enroll_no, name: r.name, department: r.department || "Default",
        shift: r.shift, days: [],
        P: 0, A: 0, H: 0, HP: 0, WO: 0, WOP: 0, HD: 0, L: 0, HL: 0, leave: 0, paid_leave: 0, early_days: 0, late_days: 0,
        late_minutes: 0, early_minutes: 0,
        ot_minutes: 0, duration_minutes: 0, total_minutes: 0,
      });
    }
    const e = emps.get(r.employee_id);
    const code = dayCode(r);
    if (e[code] !== undefined) e[code]++;
    if (code === "HL") e.A += 0.5; // the other half of a half-leave day with no punches
    e.leave += r.leave;
    if (r.leave_paid) e.paid_leave += r.leave;
    if (r.late_minutes) { e.late_days++; e.late_minutes += r.late_minutes; }
    if (r.early_minutes) { e.early_days++; e.early_minutes += r.early_minutes; }
    // Duration = regular hours, OT = beyond shift end, T Duration = everything worked
    const total = r.work_minutes;
    const ot = Math.min(r.overtime_minutes, total);
    e.ot_minutes += ot;
    e.duration_minutes += total - ot;
    e.total_minutes += total;
    e.days.push({
      date: r.date, code, se: r.single_entry,
      in: r.first_in || "", out: r.single_entry ? r.first_in : r.last_out || "",
      duration: fmtHM(total - ot), ot: fmtHM(ot), total: fmtHM(total),
      duration_min: total - ot, ot_min: ot, total_min: total,
      late: r.late_minutes ? fmtHM(r.late_minutes) : "", early: r.early_minutes ? fmtHM(r.early_minutes) : "",
    });
  }

  const rows = [...emps.values()].map((e) => {
    const total_present = e.P + e.HP + e.WOP + e.HD * 0.5;
    return {
      ...e,
      total_present,
      pay_days: total_present + e.H + e.WO + e.paid_leave,
      total_ot: fmtHM(e.ot_minutes),
      total_duration: fmtHM(e.duration_minutes),
      t_duration: fmtHM(e.total_minutes),
      // payroll export style: hours.minutes as a number (185.38 = 185 h 38 min)
      normal_hours: hDotM(e.duration_minutes),
      ot_hours: hDotM(e.ot_minutes),
      late_hours: hDotM(e.late_minutes),
      early_hours: hDotM(e.early_minutes),
      late_by: fmtHM(e.late_minutes),
      early_by: fmtHM(e.early_minutes),
    };
  });

  // group by department, departments and employees in a stable order
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.department)) groups.set(r.department, []);
    groups.get(r.department).push(r);
  }
  const departments = [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, employees]) => ({ name, employees }));

  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = {
    P: sum("P"), A: sum("A"), H: sum("H"), HP: sum("HP"), WO: sum("WO"), WOP: sum("WOP"), HD: sum("HD"),
    early_days: sum("early_days"), late_days: sum("late_days"),
    total_ot: fmtHM(sum("ot_minutes")), t_duration: fmtHM(sum("total_minutes")),
    normal_hours: hDotM(sum("duration_minutes")), ot_hours: hDotM(sum("ot_minutes")),
    late_hours: hDotM(sum("late_minutes")), early_hours: hDotM(sum("early_minutes")),
    late_by: fmtHM(sum("late_minutes")), early_by: fmtHM(sum("early_minutes")),
    total_present: sum("total_present"), pay_days: sum("pay_days"), leave: sum("leave"), paid_leave: sum("paid_leave"),
  };
  return { from, to, days, departments, rows, totals };
}

function statusCode(status) {
  if (status === "Present") return "P";
  if (status === "Half Day") return "HD";
  if (status === "Missing Out") return "MO";
  if (status === "Absent") return "A";
  if (status.startsWith("Holiday")) return "H";
  if (status === "Weekly Off") return "WO";
  if (status === "Leave") return "L";
  if (status === "Half Leave") return "HL";
  return "-";
}

module.exports = { dailyReport, monthlySummary, monthlyDetail, fmtHM, ymd, toMin, dateRange };
