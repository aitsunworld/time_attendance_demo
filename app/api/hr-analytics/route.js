import { api, badRequest, csvResponse } from "@/lib/api";
import { getDb } from "@/lib/db";
import { dailyReport, ymd, fmtHM, dateRange } from "@/lib/reports";
import { workforceSignals, rowMetrics } from "@/lib/workforce";
import { employeeWhere, dimensionOptions } from "@/lib/employeeFilter";
import { db as requestsDb } from "@/lib/requests";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GROUPS = ["department", "branch", "location", "category", "shift"];
const PRESENT = new Set(["Present", "Half Day", "Missing Out"]);
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return ymd(x); };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const hm = (m) => fmtHM(Math.round(m || 0));
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

// Attendance + punctuality + hours totals for a set of day rows
function totals(rows) {
  const t = { expected: 0, attended: 0, absent: 0, measured: 0, onTime: 0, late: 0, lateMin: 0, extraMin: 0, workedMin: 0,
    scheduledMin: 0, leaveDays: 0, missingOut: 0 };
  for (const r of rows) {
    if (r.day_type === "work" && (PRESENT.has(r.status) || r.status === "Absent")) {
      t.expected++;
      if (PRESENT.has(r.status)) t.attended++; else t.absent++;
    }
    if (r.day_type === "work" && r.status === "Half Leave") { t.expected += 0.5; t.absent += 0.5; }
    if (r.status === "Missing Out") t.missingOut++;
    t.leaveDays += r.leave || 0;
    const m = rowMetrics(r);
    t.measured += m.measured; t.onTime += m.onTime; t.late += m.late; t.lateMin += m.lateMin;
    t.extraMin += m.extraMin + m.offDayMin; t.workedMin += m.workedMin; t.scheduledMin += m.scheduledMin;
  }
  return { ...t, attendanceRate: pct(t.attended, t.expected), punctuality: pct(t.onTime, t.measured), utilisation: pct(t.workedMin, t.scheduledMin) };
}

// Leave / regularization volume created in a period (tables are created on first use, so this is safe on old DBs)
function requestVolume(from, to) {
  const db = requestsDb();
  const q = (table) => {
    const out = { total: 0, pending: 0, approved: 0, rejected: 0, cancelled: 0 };
    for (const r of db.prepare(`SELECT status, COUNT(*) n FROM ${table} WHERE created_at BETWEEN ? AND ? GROUP BY status`).all(`${from} 00:00:00`, `${to} 23:59:59`)) {
      out[r.status] = r.n; out.total += r.n;
    }
    return out;
  };
  return { leave: q("leave_requests"), regularization: q("regularization_requests") };
}

const dayCode = (r) => {
  if (r.status === "Leave") return "L";
  if (r.status === "Half Leave") return "HL";
  if (r.status === "Absent") return "A";
  if (r.status === "Weekly Off") return "WO";
  if (r.status.startsWith("Holiday")) return "H";
  if (r.status === "Half Day") return "HD";
  if (r.status === "Missing Out") return "MO";
  if (r.status === "Present") return r.day_type === "work" ? "P" : "OP"; // OP = worked on an off day
  return "-";
};

// Exceptions: things HR follows up on, one entry per employee-day and type
function exceptionsOf(rows) {
  const out = [];
  for (const r of rows) {
    const base = { date: r.date, employee_id: r.employee_id, enroll_no: r.enroll_no, name: r.name, department: r.department, shift: r.shift };
    const m = rowMetrics(r);
    if (r.status === "Absent") out.push({ ...base, type: "Absent", detail: "No punches on a working day" });
    if (m.late) out.push({ ...base, type: "Late", minutes: m.lateMin, detail: `${hm(m.lateMin)} late · in ${r.first_in} (shift ${r.shift_start})` });
    if (r.day_type === "work" && r.early_minutes > 0 && !r.leave) out.push({ ...base, type: "Early out", minutes: r.early_minutes, detail: `Left ${hm(r.early_minutes)} early · out ${r.last_out}` });
    if (r.status === "Missing Out") out.push({ ...base, type: "Missed punch-out", detail: `Only one punch at ${r.first_in}` });
    if (m.offDayMin) out.push({ ...base, type: "Off-day work", minutes: m.offDayMin, detail: `Worked ${hm(m.offDayMin)} on a ${r.day_type === "holiday" ? "holiday" : "day off"}` });
    else if (m.extraMin >= 60) out.push({ ...base, type: "Extra hours", minutes: m.extraMin, detail: `${hm(m.extraMin)} beyond the scheduled shift` });
    if (r.leave) out.push({ ...base, type: "Leave", detail: `${r.leave === 1 ? "Full day" : "Half day"} ${r.leave_code}${r.leave_paid ? "" : " (unpaid)"}` });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

// GET ?from&to&branch&department&location&category&shiftId&groupBy[&format=csv&view=people|exceptions]
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const today = ymd(new Date());
  const to0 = p.get("to") || addDays(today, -1);
  const from = p.get("from") || addDays(to0, -29);
  if (!DATE.test(from) || !DATE.test(to0)) throw badRequest("from/to must be YYYY-MM-DD");
  if (to0 < from) throw badRequest("'to' must be on or after 'from'");
  // today is still in progress, so the period ends yesterday unless only today was asked for
  const to = to0 >= today && from < today ? addDays(today, -1) : to0 > today ? today : to0;
  const days = dateRange(from, to).length;
  if (days > 186) throw badRequest("Pick a range of at most 6 months");
  const groupBy = GROUPS.includes(p.get("groupBy")) ? p.get("groupBy") : "department";

  const db = getDb();
  let filter = employeeWhere({ get: (k) => (k === "status" ? "working" : p.get(k)) });
  const shiftId = Number(p.get("shiftId"));
  if (shiftId) filter = { sql: `${filter.sql} AND e.shift_id = ?`, args: [...filter.args, shiftId] };

  const rows = dailyReport({ from, to, empFilter: filter });
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  const prevRows = dailyReport({ from: prevFrom, to: prevTo, empFilter: filter });

  // ---- people (all metrics; the page filters/sorts/searches them)
  const sig = workforceSignals(rows, { includeAll: true, minDays: Math.min(5, Math.max(2, Math.ceil(days / 6))) });
  const prevSig = workforceSignals(prevRows);

  if (p.get("format") === "csv" && p.get("view") === "exceptions") {
    return csvResponse(`hr-exceptions-${from}_to_${to}.csv`, [
      { key: "date", label: "Date" }, { key: "enroll_no", label: "Code" }, { key: "name", label: "Employee" }, { key: "department", label: "Department" },
      { key: "shift", label: "Shift" }, { key: "type", label: "Type" }, { key: "minutes", label: "Minutes" }, { key: "detail", label: "Detail" },
    ], exceptionsOf(rows));
  }

  // leave / regularization / document watch per employee
  const rq = requestsDb();
  const watch = new Map();
  const w = (id) => { if (!watch.has(id)) watch.set(id, { pendingLeave: 0, pendingReg: 0, regInPeriod: 0, docsExpiring: 0, docsExpired: 0 }); return watch.get(id); };
  for (const r of rq.prepare("SELECT employee_id, COUNT(*) n FROM leave_requests WHERE status='pending' GROUP BY employee_id").all()) w(r.employee_id).pendingLeave = r.n;
  for (const r of rq.prepare("SELECT employee_id, COUNT(*) n FROM regularization_requests WHERE status='pending' GROUP BY employee_id").all()) w(r.employee_id).pendingReg = r.n;
  for (const r of rq.prepare("SELECT employee_id, COUNT(*) n FROM regularization_requests WHERE date BETWEEN ? AND ? AND status IN ('pending','approved') GROUP BY employee_id").all(from, to)) w(r.employee_id).regInPeriod = r.n;
  if (hasTable(db, "employee_documents")) {
    for (const r of db.prepare(`SELECT employee_id, SUM(expiry_date < ?) expired, SUM(expiry_date >= ? AND expiry_date <= ?) soon
      FROM employee_documents WHERE expiry_date IS NOT NULL AND expiry_date <> '' GROUP BY employee_id`).all(today, today, addDays(today, 30))) {
      if (r.expired || r.soon) { w(r.employee_id).docsExpired = r.expired; w(r.employee_id).docsExpiring = r.soon; }
    }
  }
  const leaveByEmp = new Map();
  const shiftByEmp = new Map();
  for (const r of rows) {
    if (r.leave) leaveByEmp.set(r.employee_id, (leaveByEmp.get(r.employee_id) || 0) + r.leave);
    if (r.shift && r.shift !== "-") shiftByEmp.set(r.employee_id, r.shift);
  }
  const people = sig.people.map((x) => ({
    ...x, shift: shiftByEmp.get(x.id) || "—", leaveDays: leaveByEmp.get(x.id) || 0,
    ...(watch.get(x.id) || { pendingLeave: 0, pendingReg: 0, regInPeriod: 0, docsExpiring: 0, docsExpired: 0 }),
  }));

  if (p.get("format") === "csv") {
    return csvResponse(`hr-people-${from}_to_${to}.csv`, [
      { key: "enroll_no", label: "Code" }, { key: "name", label: "Employee" }, { key: "department", label: "Department" }, { key: "branch", label: "Branch" },
      { key: "shift", label: "Shift" }, { key: "workedDays", label: "Shift days worked" }, { key: "onTimeDays", label: "On-time days" },
      { key: "onTimeRate", label: "On-time %" }, { key: "lateDays", label: "Late days" }, { key: "lateTotal", label: "Total late" },
      { key: "avgLateHm", label: "Avg late per late day" }, { key: "bestStreak", label: "Best on-time streak" }, { key: "worked", label: "Worked hours" },
      { key: "expected", label: "Scheduled hours" }, { key: "extra", label: "Extra hours" }, { key: "utilisation", label: "Worked vs scheduled %" },
      { key: "leaveDays", label: "Leave days" }, { key: "pendingLeave", label: "Pending leave" }, { key: "regInPeriod", label: "Regularizations" },
      { key: "docsExpired", label: "Expired documents" }, { key: "docsExpiring", label: "Documents expiring ≤30d" },
    ], people);
  }

  // ---- KPIs (current vs previous period)
  const cur = totals(rows), prev = totals(prevRows);
  const vol = requestVolume(from, to), prevVol = requestVolume(prevFrom, prevTo);
  const kpis = {
    punctuality: { cur: cur.punctuality, prev: prev.punctuality },
    attendance: { cur: cur.attendanceRate, prev: prev.attendanceRate },
    repeatLate: { cur: sig.summary.repeatLateCount, prev: prevSig.summary.repeatLateCount },
    extraHours: { cur: Math.round(cur.extraMin / 6) / 10, prev: Math.round(prev.extraMin / 6) / 10 },
    leaveDays: { cur: cur.leaveDays, prev: prev.leaveDays },
    leaveRequests: { cur: vol.leave.total, prev: prevVol.leave.total, pending: vol.leave.pending },
    regularizations: { cur: vol.regularization.total, prev: prevVol.regularization.total, pending: vol.regularization.pending },
    utilisation: { cur: cur.utilisation, prev: prev.utilisation },
  };

  // ---- daily trend
  const byDate = new Map();
  for (const r of rows) { if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(r); }
  const trend = dateRange(from, to).map((d) => {
    const t = totals(byDate.get(d) || []);
    const workDay = (byDate.get(d) || []).some((r) => r.day_type === "work");
    return { date: d, workDay, punctuality: t.punctuality, attendance: t.attendanceRate, late: t.late, extraHours: Math.round(t.extraMin / 6) / 10, onLeave: t.leaveDays, absent: t.absent };
  });

  // ---- breakdown by group
  const groups = new Map();
  for (const r of rows) {
    const k = (groupBy === "shift" ? r.shift : r[groupBy]) || "Unassigned";
    if (!groups.has(k)) groups.set(k, { rows: [], emps: new Set() });
    groups.get(k).rows.push(r); groups.get(k).emps.add(r.employee_id);
  }
  const breakdown = [...groups.entries()].map(([name, g]) => {
    const t = totals(g.rows);
    return { name, employees: g.emps.size, attendance: t.attendanceRate, punctuality: t.punctuality, utilisation: t.utilisation,
      lateDays: t.late, extra: hm(t.extraMin), extraMin: t.extraMin, leaveDays: t.leaveDays, absent: t.absent };
  }).sort((a, b) => b.employees - a.employees || a.name.localeCompare(b.name));

  // ---- day-by-day strips (only for ranges up to 31 days)
  let strips = null;
  if (days <= 31) {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.employee_id)) m.set(r.employee_id, { id: r.employee_id, name: r.name, enroll_no: r.enroll_no, department: r.department || "Unassigned", days: [] });
      const mm = rowMetrics(r);
      m.get(r.employee_id).days.push({ c: dayCode(r), late: mm.late ? mm.lateMin : 0, extra: mm.extraMin + mm.offDayMin, worked: r.work_minutes });
    }
    strips = [...m.values()].sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name));
  }

  const exceptions = exceptionsOf(rows);
  const exceptionCounts = exceptions.reduce((a, x) => ((a[x.type] = (a[x.type] || 0) + 1), a), {});

  return {
    ok: true,
    range: { from, to, days, prevFrom, prevTo, requestedTo: to0 },
    groupBy, kpis, summary: sig.summary, trend, people, breakdown, strips,
    dates: dateRange(from, to),
    exceptions: exceptions.slice(0, 3000), exceptionsTotal: exceptions.length, exceptionCounts,
    options: { ...dimensionOptions(db), shifts: db.prepare("SELECT id, name, start_time, end_time FROM shifts ORDER BY start_time").all() },
  };
});
