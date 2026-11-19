// Monthly Detailed (payroll) report: column order and headers match the Biomax export.
// Shared by the API (CSV) and the Reports page (on-screen table).
// Leave columns are always 0 until leave tracking exists in the app.
export const DETAILED_COLUMNS = [
  { key: "enroll_no", label: "Employee Code", text: true },
  { key: "name", label: "Employee Name", text: true },
  { key: "total_present", label: "Present Days" },
  { key: "A", label: "Absent Days" },
  { key: "pay_days", label: "PayDays" },
  { key: "normal_hours", label: "Normal Working Hours" },
  { key: "ot_hours", label: "OT Hours" },
  { key: "CL", label: "CL", leave: true },
  { key: "PL", label: "PL", leave: true },
  { key: "SL", label: "SL", leave: true },
  { key: "other_leave", label: "Other Leave", leave: true },
  { key: "comp_off", label: "CompOff", leave: true },
  { key: "restricted_holiday", label: "RestrictedHoliday", leave: true },
  { key: "total_leave", label: "Total Leave", leave: true },
  { key: "late_days", label: "Late Coming Days" },
  { key: "late_hours", label: "Late Coming Hours" },
  { key: "early_days", label: "Early Going Days" },
  { key: "early_hours", label: "Early Going Hours" },
  { key: "WO", label: "Weekly Off" },
  { key: "WOP", label: "Weekly Off Present" },
  { key: "H", label: "Holiday" },
  { key: "HP", label: "Holiday Present" },
];

// Monthly Customize report: four measure rows per employee.
export const CUSTOMIZE_MEASURES = ["N_HRS", "OT_HRS", "INC_HRS", "DED_HRS"];
const WORKED = new Set(["P", "HD", "HP", "WOP"]);

export function customizeCell(d, measure) {
  if (!d || d.code === "-") return "";
  const worked = WORKED.has(d.code);
  if (measure === "N_HRS") {
    if (!worked) return d.code;          // A, H, WO
    if (d.se) return "P";                // single punch: present, hours unknown
    return d.duration;
  }
  if (measure === "OT_HRS") return worked && !d.se ? d.ot : "";
  return "";                             // INC_HRS / DED_HRS: no incentive/deduction rules yet
}

// Monthly Matrix report columns
export const MATRIX_COLUMNS = [
  { key: "enroll_no", label: "Code", text: true },
  { key: "name", label: "Emp Name", text: true },
  { key: "P", label: "P" },
  { key: "A", label: "A" },
  { key: "H", label: "H" },
  { key: "WO", label: "WO" },
  { key: "total_ot", label: "OT" },
  { key: "t_duration", label: "Duration" },
  { key: "early_by", label: "EarlyBy" },
  { key: "late_by", label: "LateBy" },
  { key: "leave", label: "Leave", leave: true },
  { key: "total_present", label: "Present" },
];

export function detailedValue(row, col) {
  if (col.leave) return 0;
  const v = row[col.key];
  return v === undefined || v === null || v === "" ? (col.text ? "" : 0) : v;
}
