// Shared reader for Excel (.xlsx) and CSV imports.
// fields: { key: [accepted heading names, compared lowercase letters/digits only] }
// Returns { rows: [{ line, <key>: value }], columns: [keys found] }. Values are raw: Date | number | string.
import { Readable } from "stream";
import ExcelJS from "exceljs";
import { badRequest } from "./api";

export const normHeading = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Unwraps exceljs cell objects (rich text, formulas, hyperlinks) to a plain value.
export function cellValue(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date || typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.result !== undefined) return cellValue(v.result);
    if (v.text !== undefined) return String(v.text);
    return "";
  }
  return String(v);
}

export function cellText(v) {
  const x = cellValue(v);
  if (x instanceof Date) {
    const p = (n) => String(n).padStart(2, "0");
    return `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())}`;
  }
  return String(x).trim();
}

export async function readSheet(file, fields, required) {
  const buf = Buffer.from(await file.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  const name = (file.name || "").toLowerCase();
  let ws;
  if (name.endsWith(".csv")) ws = await wb.csv.read(Readable.from(buf));
  else if (name.endsWith(".xlsx")) { await wb.xlsx.load(buf); ws = wb.worksheets[0]; }
  else throw badRequest("Upload an .xlsx or .csv file (old .xls files: open in Excel and Save As .xlsx)");
  if (!ws) throw badRequest("The file has no sheets");

  // header = first row (within the first 10) that has all required columns
  let headerRow = 0, map = null;
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !map; r++) {
    const cols = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      const h = normHeading(cellText(cell.value));
      for (const [key, names] of Object.entries(fields)) if (!cols[key] && names.includes(h)) cols[key] = c;
    });
    if (required.every((k) => cols[k])) { map = cols; headerRow = r; }
  }
  if (!map) return { rows: null, columns: [] };

  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rec = { line: r };
    let any = false;
    for (const key of Object.keys(fields)) {
      const v = map[key] ? cellValue(row.getCell(map[key]).value) : "";
      rec[key] = typeof v === "string" ? v.trim() : v;
      if (rec[key] !== "" && rec[key] !== null) any = true;
    }
    if (any) rows.push(rec);
  }
  return { rows, columns: Object.keys(map) };
}
