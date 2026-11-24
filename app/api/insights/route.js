import { api, badRequest } from "@/lib/api";
import { getDb } from "@/lib/db";
import { dailyReport, ymd, toMin, fmtHM, dateRange } from "@/lib/reports";
import { decodeVerify } from "@/lib/punch";
import { employeeWhere, dimensionOptions } from "@/lib/employeeFilter";
import { listDevices } from "@/lib/devices";
import { workforceSignals } from "@/lib/workforce";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GROUPS = ["department", "branch", "location", "category"];
const PRESENT = new Set(["Present", "Half Day", "Missing Out"]);

const addDays = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return ymd(x); };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const hhmm = (mins) => (mins === null || mins === undefined || isNaN(mins) ? "" : fmtHM(mins));

// Summary numbers over a set of daily rows (one row = one employee-day)
function summarize(rows) {
  let expected = 0, attended = 0, late = 0, absent = 0, halfDay = 0, missingOut = 0, offDayWork = 0, leaveDays = 0, onLeave = 0;
  let workMin = 0, workDays = 0, otMin = 0, inSum = 0, inN = 0, outSum = 0, outN = 0, lateMin = 0;
  for (const r of rows) {
    const here = PRESENT.has(r.status);
    if (r.day_type === "work" && (here || r.status === "Absent")) {
      expected++;
      if (here) attended++;
      if (r.status === "Absent") absent++;
    }
    // Approved leave is not absence: a full leave day is not a scheduled day at all,
    // a half leave with no punches leaves half a day scheduled (and missed).
    if (r.day_type === "work" && r.status === "Half Leave") { expected += 0.5; absent += 0.5; }
    if (r.leave) { leaveDays += r.leave; onLeave++; }
    if (r.day_type !== "work" && r.punch_count) offDayWork++;
    if (!r.punch_count) continue;
    if (r.late_minutes) { late++; lateMin += r.late_minutes; }
    if (r.status === "Half Day") halfDay++;
    if (r.status === "Missing Out") missingOut++;
    if (r.first_in) { inSum += toMin(r.first_in); inN++; }
    if (r.last_out) { outSum += toMin(r.last_out); outN++; workMin += r.work_minutes; workDays++; }
    otMin += r.overtime_minutes || 0;
  }
  const presentDays = rows.filter((r) => r.punch_count).length;
  return {
    expected, attended, absent, late, halfDay, missingOut, offDayWork, presentDays, leaveDays, onLeave,
    attendanceRate: pct(attended, expected),
    punctuality: presentDays ? pct(presentDays - late, presentDays) : null,
    avgWorkMinutes: workDays ? Math.round(workMin / workDays) : null,
    avgLateMinutes: late ? Math.round(lateMin / late) : null,
    overtimeMinutes: otMin,
    avgIn: inN ? hhmm(inSum / inN) : "",
    avgOut: outN ? hhmm(outSum / outN) : "",
  };
}

// GET ?from&to&groupBy=department|branch|location|category + employee filters (branch, department, category, location, ...)
export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const today = ymd(new Date());
  const to = p.get("to") || today;
  const from = p.get("from") || addDays(to, -29);
  if (!DATE.test(from) || !DATE.test(to)) throw badRequest("from/to must be YYYY-MM-DD");
  if (to < from) throw badRequest("'to' must be after 'from'");
  const days = dateRange(from, to).length;
  if (days > 366) throw badRequest("Pick a range of at most one year");
  const groupBy = GROUPS.includes(p.get("groupBy")) ? p.get("groupBy") : "department";

  const db = getDb();
  const filter = employeeWhere({ get: (k) => (k === "status" ? "working" : p.get(k)) });
  // Today is still in progress (people not in yet would show as absent), so insights run through yesterday
  // unless the range is today alone. Future days are never counted.
  const yesterday = addDays(today, -1);
  const excludesToday = to >= today && from < today;
  const effTo = excludesToday ? yesterday : to > today ? today : to;
  const rows = effTo >= from ? dailyReport({ from, to: effTo, empFilter: filter }) : [];
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  const prevRows = dailyReport({ from: prevFrom, to: prevTo, empFilter: filter });

  // --- trend per day
  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }
  const trend = [...byDate.entries()].map(([date, rs]) => {
    const s = summarize(rs);
    return {
      date, dayType: rs[0]?.day_type || "work",
      present: s.attended + (rs[0]?.day_type !== "work" ? s.offDayWork : 0),
      absent: s.absent, late: s.late, halfDay: s.halfDay, missingOut: s.missingOut,
      expected: s.expected, rate: s.attendanceRate, onLeave: s.onLeave,
    };
  });

  // --- breakdown by group
  const groups = new Map();
  for (const r of rows) {
    const k = r[groupBy] || "Unassigned";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const breakdown = [...groups.entries()].map(([name, rs]) => {
    const s = summarize(rs);
    return {
      name, employees: new Set(rs.map((r) => r.employee_id)).size,
      rate: s.attendanceRate, punctuality: s.punctuality, lateRate: s.presentDays ? pct(s.late, s.presentDays) : null,
      absent: s.absent, leaveDays: s.leaveDays, avgWorkMinutes: s.avgWorkMinutes, avgWork: hhmm(s.avgWorkMinutes),
    };
  }).sort((a, b) => (b.employees - a.employees) || a.name.localeCompare(b.name));

  // --- arrival distribution (first punch of the day), 15-minute buckets from 06:00 to 12:00
  const arrivals = [];
  for (let m = 6 * 60; m < 12 * 60; m += 15) arrivals.push({ from: hhmm(m), to: hhmm(m + 15), start: m, count: 0, late: 0 });
  let earlier = 0, later = 0;
  const shiftStarts = new Map();
  for (const r of rows) {
    if (!r.first_in) continue;
    const m = toMin(r.first_in);
    if (r.shift_start) shiftStarts.set(r.shift_start, (shiftStarts.get(r.shift_start) || 0) + 1);
    if (m < 6 * 60) { earlier++; continue; }
    if (m >= 12 * 60) { later++; continue; }
    const b = arrivals[Math.floor((m - 6 * 60) / 15)];
    b.count++;
    if (r.late_minutes) b.late++;
  }
  const commonShiftStart = [...shiftStarts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";

  // --- punch logs in range for the filtered employees (heatmap, verification mix, devices)
  const logTo = effTo;
  const logs = db.prepare(`SELECT l.punch_time, l.verify_mode, l.source, l.device_id FROM attendance_logs l
    JOIN employees e ON e.enroll_no = l.enroll_no
    WHERE l.punch_time BETWEEN ? AND ? AND (${filter.sql})`).all(`${from} 00:00:00`, `${logTo} 23:59:59`, ...filter.args);
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const methods = new Map();
  const perDevice = new Map();
  for (const l of logs) {
    const d = new Date(l.punch_time.replace(" ", "T"));
    heat[d.getDay()][d.getHours()]++;
    let m = l.source === "manual" ? "Manual entry" : decodeVerify(l.verify_mode) || "Other";
    if (/\+/.test(m)) m = "Multi-factor";
    else if (/^Mode|^M\d/.test(m)) m = "Other";
    methods.set(m, (methods.get(m) || 0) + 1);
    if (l.device_id) perDevice.set(l.device_id, (perDevice.get(l.device_id) || 0) + 1);
  }
  const verification = [...methods.entries()].map(([method, count]) => ({ method, count })).sort((a, b) => b.count - a.count);
  const devices = listDevices().map((d) => ({
    id: d.id, name: d.name, brand: d.brand, mode: d.mode, status: d.status, location: d.location,
    last_seen: d.last_seen, last_sync: d.last_sync, punches: perDevice.get(d.id) || 0,
  })).sort((a, b) => b.punches - a.punches);

  // --- people lists
  const people = new Map();
  for (const r of rows) {
    if (!people.has(r.employee_id)) {
      people.set(r.employee_id, { id: r.employee_id, enroll_no: r.enroll_no, name: r.name, department: r.department,
        branch: r.branch, expected: 0, attended: 0, absent: 0, leaveDays: 0, late: 0, lateMinutes: 0, otMinutes: 0, missingOut: 0, lastAbsentStreak: 0, streak: 0 });
    }
    const x = people.get(r.employee_id);
    if (r.day_type === "work" && (PRESENT.has(r.status) || r.status === "Absent")) {
      x.expected++;
      if (r.status === "Absent") { x.absent++; x.streak++; } else { x.attended++; x.streak = 0; }
    }
    // leave neither counts as absence nor breaks/extends an absence streak
    if (r.status === "Half Leave" && r.day_type === "work") { x.expected += 0.5; x.absent += 0.5; }
    x.leaveDays += r.leave || 0;
    if (r.late_minutes) { x.late++; x.lateMinutes += r.late_minutes; }
    if (r.status === "Missing Out") x.missingOut++;
    x.otMinutes += r.overtime_minutes || 0;
  }
  const list = [...people.values()].map((x) => ({ ...x, rate: pct(x.attended, x.expected), currentAbsentStreak: x.streak }));
  const top = (arr, n = 8) => arr.slice(0, n);
  const lists = {
    late: top(list.filter((x) => x.late).sort((a, b) => b.late - a.late || b.lateMinutes - a.lateMinutes))
      .map((x) => ({ ...x, avgLate: hhmm(Math.round(x.lateMinutes / x.late)) })),
    absent: top(list.filter((x) => x.absent).sort((a, b) => b.absent - a.absent)),
    overtime: top(list.filter((x) => x.otMinutes).sort((a, b) => b.otMinutes - a.otMinutes)).map((x) => ({ ...x, ot: hhmm(x.otMinutes) })),
    perfect: list.filter((x) => x.expected && !x.absent && !x.late && !x.missingOut).sort((a, b) => b.expected - a.expected).slice(0, 12),
    streaks: top(list.filter((x) => x.currentAbsentStreak >= 2).sort((a, b) => b.currentAbsentStreak - a.currentAbsentStreak)),
  };
  // employees active in the filter but with no punch at all in range (possible leavers / not enrolled)
  const noPunch = list.filter((x) => x.expected && !x.attended).length;

  const cur = summarize(rows);
  const prev = summarize(prevRows);
  return {
    ok: true,
    range: { from, to, effTo, days, prevFrom, prevTo, excludesToday },
    groupBy,
    headcount: people.size,
    noPunch,
    kpis: { current: cur, previous: prev },
    trend, breakdown, arrivals, arrivalsOutside: { earlier, later }, commonShiftStart,
    heatmap: heat, totalPunches: logs.length, verification, devices, lists,
    signals: workforceSignals(rows, { minDays: Math.min(5, Math.max(2, Math.ceil(days / 6))) }),
    options: dimensionOptions(db),
  };
});
