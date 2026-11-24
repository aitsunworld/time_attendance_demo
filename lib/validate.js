import { badRequest } from "./api";

export const BRANDS = { biomax: "Biomax", zkteco: "ZKTeco" };

export function deviceFields(b) {
  if (!BRANDS[b.brand]) throw badRequest("Select the device brand (Biomax or ZKTeco)");
  const brand = b.brand;
  // ZKTeco devices are reached through the Standalone SDK only (pull mode)
  const mode = brand === "zkteco" ? "pull" : b.mode === "push" ? "push" : "pull";
  const name = String(b.name || "").trim();
  if (!name) throw badRequest("Device name is required");
  const ip = String(b.ip || "").trim();
  if (mode === "pull" && !/^[\w.-]+$/.test(ip)) throw badRequest("A valid IP address is required for pull (TCP/IP) devices");
  const sn = String(b.device_sn || "").trim();
  if (mode === "push" && !sn) throw badRequest("Device ID / serial number is required for push devices");
  return {
    brand, name, mode, ip: ip || null,
    port: Number(b.port) || (brand === "zkteco" ? 4370 : 5005),
    machine_no: Number(b.machine_no) || 1,
    comm_password: Number(b.comm_password) || 0,
    protocol: Number(b.protocol) === 1 ? 1 : 0,
    device_sn: sn || null,
    location: String(b.location || "").trim() || null,
    enabled: b.enabled === false || b.enabled === 0 ? 0 : 1,
    auto_sync: b.auto_sync === false || b.auto_sync === 0 ? 0 : 1,
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function employeeFields(b) {
  const enroll_no = String(b.enroll_no ?? "").trim();
  const name = String(b.name || "").trim();
  if (!/^[A-Za-z0-9]{1,16}$/.test(enroll_no)) throw badRequest("Enroll number must be 1-16 letters or digits (as on the device)");
  if (!name) throw badRequest("Name is required");
  const s = (v) => String(v ?? "").trim() || null;
  const card_no = s(b.card_no);
  if (card_no && !/^\d{1,10}$/.test(card_no)) throw badRequest("Card number must be numeric");
  return {
    enroll_no, name, card_no,
    department: s(b.department), designation: s(b.designation), phone: s(b.phone), email: s(b.email),
    branch: s(b.branch), category: s(b.category), location: s(b.location), gender: s(b.gender),
    reporting_manager_id: Number(b.reporting_manager_id) || null,
    shift_id: Number(b.shift_id) || null,
    join_date: s(b.join_date),
    active: b.active === false || b.active === 0 ? 0 : 1,
  };
}

// Optional device PIN: sent to devices only, never stored.
export function devicePin(b) {
  const pin = String(b.device_password ?? "").trim();
  if (pin && !/^\d{1,8}$/.test(pin)) throw badRequest("Device password must be 1-8 digits");
  return pin;
}

export function shiftFields(b) {
  const name = String(b.name || "").trim();
  if (!name) throw badRequest("Shift name is required");
  if (!TIME.test(b.start_time) || !TIME.test(b.end_time)) throw badRequest("Times must be HH:MM (24h)");
  return {
    name, start_time: b.start_time, end_time: b.end_time,
    grace_minutes: Number(b.grace_minutes) || 0,
    early_minutes: Number(b.early_minutes) || 0,
    half_day_hours: Number(b.half_day_hours) || 4,
    full_day_hours: Number(b.full_day_hours) || 8,
  };
}
