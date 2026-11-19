import { api, badRequest, csvResponse, currentAdmin } from "@/lib/api";
import { dailyReport, monthlySummary, monthlyDetail } from "@/lib/reports";
import { getSettings } from "@/lib/db";
import { DETAILED_COLUMNS, detailedValue, MATRIX_COLUMNS, CUSTOMIZE_MEASURES, customizeCell } from "@/lib/reportColumns";

function generatedOn() {
  const d = new Date();
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}-${mon}-${d.getFullYear()} ${p(h)}:${p(d.getMinutes())} ${ampm}`;
}

// Biomax-style monthly reports: format = period | summary | duration
async function detailReport(p) {
  const month = p.get("month");
  if (!/^\d{4}-\d{2}$/.test(month || "")) throw badRequest("month must be YYYY-MM");
  const format = p.get("format") || "json";
  const view = p.get("view") || "summary";
  const r = monthlyDetail({ month, department: p.get("department") || undefined, employeeId: Number(p.get("employeeId")) || undefined });
  const admin = await currentAdmin();

  if (format === "csv") {
    if (view === "matrix") {
      const rows = r.rows.map((e) => ({
        department: e.department, ...Object.fromEntries(MATRIX_COLUMNS.map((c) => [c.key, detailedValue(e, c)])),
      }));
      return csvResponse(`monthly-matrix-${month}.csv`, [{ key: "department", label: "Department" }, ...MATRIX_COLUMNS], rows);
    }
    if (view === "customize") {
      const monthStart = r.from.split("-").reverse().join("-");
      const rows = r.rows.flatMap((e) => CUSTOMIZE_MEASURES.map((m) => ({
        code: e.enroll_no, name: e.name, date: monthStart, department: e.department, measure: m,
        ...Object.fromEntries(e.days.map((d) => [d.date, customizeCell(d, m)])),
      })));
      return csvResponse(`monthly-customize-${month}.csv`, [
        { key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "date", label: "Date" },
        { key: "department", label: "Department" }, { key: "measure", label: "Type" },
        ...r.days.map((d) => ({ key: d.date, label: `${d.label} ${d.dow}` })),
      ], rows);
    }
    if (view === "detailed") {
      const rows = r.rows.map((e) => Object.fromEntries(DETAILED_COLUMNS.map((c) => [c.key, detailedValue(e, c)])));
      return csvResponse(`monthly-detailed-${month}.csv`, DETAILED_COLUMNS, rows);
    }
    if (view === "summary") {
      return csvResponse(`monthly-summary-${month}.csv`, [
        { key: "department", label: "Department" }, { key: "enroll_no", label: "Employee Code" }, { key: "name", label: "Employee Name" },
        { key: "P", label: "P" }, { key: "A", label: "A" }, { key: "H", label: "H" }, { key: "HP", label: "HP" },
        { key: "WO", label: "WO" }, { key: "WOP", label: "WOP" }, { key: "HD", label: "HD" },
        { key: "total_ot", label: "Total OT" }, { key: "t_duration", label: "T Duration" },
        { key: "early_days", label: "Early By" }, { key: "late_days", label: "Late By" },
        { key: "total_present", label: "Total Present" }, { key: "pay_days", label: "PayDays" },
      ], r.rows);
    }
    if (view === "period") {
      const rows = r.rows.map((e) => ({ ...e, ...Object.fromEntries(e.days.map((d) => [d.date, d.code])) }));
      return csvResponse(`monthly-period-${month}.csv`, [
        { key: "department", label: "Department" }, { key: "enroll_no", label: "Employee Code" }, { key: "name", label: "Employee Name" },
        ...r.days.map((d) => ({ key: d.date, label: d.label })),
      ], rows);
    }
    // duration: one line per employee per day
    const rows = r.rows.flatMap((e) => e.days.map((d) => ({
      department: e.department, enroll_no: e.enroll_no, name: e.name, date: d.date, status: d.code,
      in: d.in, out: d.out + (d.se ? " (SE)" : ""), duration: d.duration, ot: d.ot, total: d.total,
    })));
    return csvResponse(`monthly-workduration-${month}.csv`, [
      { key: "department", label: "Department" }, { key: "enroll_no", label: "Employee Code" }, { key: "name", label: "Employee Name" },
      { key: "date", label: "Date" }, { key: "status", label: "Status" }, { key: "in", label: "In Time" }, { key: "out", label: "Out Time" },
      { key: "duration", label: "Duration" }, { key: "ot", label: "OT" }, { key: "total", label: "T Duration" },
    ], rows);
  }

  const d = (s) => {
    const [yy, mm, dd] = s.split("-");
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(mm) - 1];
    return `${dd}-${mon}-${yy}`;
  };
  return {
    ok: true, ...r,
    period: `${d(r.from)} To ${d(r.to)}`,
    generated_on: generatedOn(),
    generated_by: admin?.username || "",
    company: getSettings().company_name || "",
  };
}

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const type = p.get("type") || "daily";
  const department = p.get("department") || undefined;
  const employeeId = Number(p.get("employeeId")) || undefined;
  const csv = p.get("format") === "csv";

  if (type === "detail") return detailReport(p);

  if (type === "monthly") {
    const month = p.get("month");
    if (!/^\d{4}-\d{2}$/.test(month || "")) throw badRequest("month must be YYYY-MM");
    const r = monthlySummary({ month, department, employeeId });
    if (csv) {
      const dayCols = r.rows[0]?.days.map((d) => ({ key: d.date, label: d.date.slice(8) })) || [];
      const rows = r.rows.map((s) => ({ ...s, ...Object.fromEntries(s.days.map((d) => [d.date, d.code])) }));
      return csvResponse(`monthly-${month}.csv`, [
        { key: "enroll_no", label: "Enroll No" }, { key: "name", label: "Name" }, { key: "department", label: "Department" },
        ...dayCols,
        { key: "present", label: "Present" }, { key: "half_day", label: "Half Day" }, { key: "missing_out", label: "Missing Out" },
        { key: "absent", label: "Absent" }, { key: "holidays", label: "Holidays" }, { key: "weekly_off", label: "Weekly Off" },
        { key: "late_days", label: "Late Days" }, { key: "total_late", label: "Total Late" }, { key: "total_hours", label: "Work Hours" },
        { key: "total_overtime", label: "Overtime" }, { key: "payable_days", label: "Payable Days" },
      ], rows);
    }
    return { ok: true, ...r };
  }

  const from = p.get("from");
  const to = p.get("to") || from;
  if (!DATE.test(from || "") || !DATE.test(to || "")) throw badRequest("from/to must be YYYY-MM-DD");
  if (to < from) throw badRequest("'to' must be after 'from'");
  let rows = dailyReport({ from, to, department, employeeId, deviceId: Number(p.get("deviceId")) || undefined });
  const status = p.get("status");
  if (status === "late") rows = rows.filter((r) => r.late_minutes > 0);
  else if (status) rows = rows.filter((r) => r.status.startsWith(status));
  if (csv) {
    return csvResponse(`daily-${from}_to_${to}.csv`, [
      { key: "date", label: "Date" }, { key: "enroll_no", label: "Enroll No" }, { key: "name", label: "Name" },
      { key: "department", label: "Department" }, { key: "shift", label: "Shift" }, { key: "first_in", label: "In" },
      { key: "last_out", label: "Out" }, { key: "work_hours", label: "Work Hours" }, { key: "late", label: "Late" },
      { key: "early", label: "Early Out" }, { key: "overtime", label: "Overtime" }, { key: "status", label: "Status" },
      { key: "punches", label: "All Punches" },
    ], rows);
  }
  return { ok: true, rows };
});
