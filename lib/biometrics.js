// Biometric enrollment details per employee, built only from metadata the system already has:
// devices, punch logs (which verification method each punch used) and the card number on file.
// No fingerprint/face templates are read, stored or returned.
const { getDb } = require("./db");
const { decodeVerify } = require("./punch");
const { listDevices } = require("./devices");
const deviceUsers = require("./deviceUsers");

const MODALITIES = ["Fingerprint", "Face", "Card", "Password", "Palm vein", "Finger vein", "Iris"];
const ACTIVE_DAYS = 30;

function biometrics(employeeId) {
  const db = getDb();
  const emp = db.prepare("SELECT id, enroll_no, name, card_no, active FROM employees WHERE id=?").get(Number(employeeId));
  if (!emp) {
    const e = new Error("Employee not found");
    e.status = 404;
    throw e;
  }
  const rows = db.prepare(`SELECT device_id, verify_mode, source, COUNT(*) n, MIN(punch_time) first, MAX(punch_time) last
    FROM attendance_logs WHERE enroll_no=? GROUP BY device_id, verify_mode, source`).all(emp.enroll_no);

  const perDevice = new Map();
  const overall = Object.fromEntries(MODALITIES.map((m) => [m, 0]));
  let manual = 0;
  for (const r of rows) {
    if (r.source === "manual" || !r.device_id) { manual += r.n; continue; }
    if (!perDevice.has(r.device_id)) perDevice.set(r.device_id, { punches: 0, first: r.first, last: r.last, modalities: {} });
    const x = perDevice.get(r.device_id);
    x.punches += r.n;
    if (r.first < x.first) x.first = r.first;
    if (r.last > x.last) x.last = r.last;
    // "FP + Face" counts towards both methods
    const parts = (decodeVerify(r.verify_mode) || "Unknown").split(" + ").map((p) => (p === "FP" ? "Fingerprint" : p));
    for (const p of parts) {
      const key = MODALITIES.includes(p) ? p : "Other";
      x.modalities[key] = (x.modalities[key] || 0) + r.n;
      if (overall[key] !== undefined) overall[key] += r.n;
    }
  }

  deviceUsers.db();
  const mappings = deviceUsers.mappingsForUser(emp.enroll_no);
  const cutoff = Date.now() - ACTIVE_DAYS * 86400000;
  const devices = listDevices().map((d) => {
    const x = perDevice.get(d.id);
    const lastMs = x ? new Date(x.last.replace(" ", "T")).getTime() : 0;
    const status = !x ? "not_seen" : lastMs >= cutoff ? "active" : "inactive";
    return {
      device_id: d.id, name: d.name, brand: d.brand, mode: d.mode, location: d.location,
      device_status: d.status, last_seen: d.last_seen, last_sync: d.last_sync, enabled: !!d.enabled,
      user_id_on_device: emp.enroll_no,
      // what the device itself reported for this ID (from user import / upload); metadata only
      mapping: mappings.has(d.id) ? (({ name_on_device, card_last4, privilege, enabled, source, first_seen, last_seen, last_user_sync, last_punch }) =>
        ({ name_on_device, card_last4, privilege, enabled, source, first_seen, last_seen, last_user_sync, last_punch }))(mappings.get(d.id)) : null,
      enrollment: status, punches: x?.punches || 0, first_punch: x?.first || null, last_punch: x?.last || null,
      modalities: x?.modalities || {},
      // device-wide totals reported by the SDK on the last connection test (not per user)
      device_totals: d.sdk && d.sdk.users !== undefined ? { users: d.sdk.users, fingerprints: d.sdk.fingerprints, cards: d.sdk.cards } : null,
    };
  }).sort((a, b) => b.punches - a.punches || a.name.localeCompare(b.name));

  return {
    employee: { id: emp.id, enroll_no: emp.enroll_no, name: emp.name, active: !!emp.active },
    card: { on_file: !!emp.card_no, last4: emp.card_no ? String(emp.card_no).slice(-4) : null },
    modalities: Object.entries(overall).filter(([, n]) => n > 0).map(([method, punches]) => ({ method, punches })),
    manual_punches: manual,
    devices,
    active_days: ACTIVE_DAYS,
  };
}

module.exports = { biometrics };
