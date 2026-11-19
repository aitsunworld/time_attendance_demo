import { api, badRequest, csvResponse } from "@/lib/api";
import { dailyReport, monthlySummary } from "@/lib/reports";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const GET = api(async (req) => {
  const p = new URL(req.url).searchParams;
  const type = p.get("type") || "daily";
  const department = p.get("department") || undefined;
  const employeeId = Number(p.get("employeeId")) || undefined;
  const csv = p.get("format") === "csv";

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
