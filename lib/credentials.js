// Universal credential repository (Core 2.6). Credentials belong to a person (employees.id), not to a terminal.
// Stored: type, card/badge number, device slot reference, format, enrolling device, status, expiry.
// Never stored: fingerprint/face templates. PINs are stored only as a one-way hash and never returned.
const { getDb, hashPassword } = require("./db");
const { audit } = require("./audit");

const TYPES = ["RFID_CARD", "PIN", "FINGERPRINT", "FACE", "QR_CODE", "BLE"];
const STATUSES = ["ACTIVE", "REVOKED", "EXPIRED", "LOST"];
const BIO = new Set(["FINGERPRINT", "FACE"]);

function bad(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }

function employee(id) {
  const e = getDb().prepare("SELECT id, enroll_no, name, card_no, tenant_id, company_id FROM employees WHERE id=?").get(Number(id));
  if (!e) throw bad("Employee not found", 404);
  return e;
}

// Safe view of a credential: PIN hashes never leave the server
function present(c) {
  const { badge_number, ...rest } = c;
  return { ...rest, badge_number: c.credential_type === "PIN" ? (badge_number ? "••••" : null) : badge_number };
}

function list(employeeId) {
  employee(employeeId);
  return getDb().prepare(`SELECT c.*, d.name AS device_name FROM credentials c LEFT JOIN devices d ON d.id = c.enrolled_device_id
    WHERE c.employee_id = ? ORDER BY CASE c.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, c.created_at DESC, c.id DESC`).all(Number(employeeId)).map(present);
}

function activeCard(employeeId) {
  const r = getDb().prepare("SELECT badge_number FROM credentials WHERE employee_id=? AND credential_type='RFID_CARD' AND status='ACTIVE' ORDER BY id DESC LIMIT 1").get(Number(employeeId));
  return r ? r.badge_number : null;
}

/**
 * Add a credential. RFID cards go through employees.card_no (a trigger keeps exactly one ACTIVE card per person,
 * revoking the previous one), so device uploads, reports and imports keep working unchanged.
 * b: {credential_type, badge_number?, pin?, hardware_slot_id?, format_standard?, enrolled_device_id?, expires_at?}
 */
function add(employeeId, b, { actor, req } = {}) {
  const db = getDb();
  const emp = employee(employeeId);
  const type = String(b.credential_type || "").toUpperCase();
  if (!TYPES.includes(type)) throw bad(`Credential type must be one of ${TYPES.join(", ")}`);
  const slot = b.hardware_slot_id === "" || b.hardware_slot_id == null ? null : Number(b.hardware_slot_id);
  if (slot !== null && (!Number.isInteger(slot) || slot < 0 || slot > 99)) throw bad("Device slot must be a whole number 0–99");
  const exp = String(b.expires_at || "").trim() || null;
  if (exp && !/^\d{4}-\d{2}-\d{2}/.test(exp)) throw bad("Expiry must be a date (YYYY-MM-DD)");
  const device = Number(b.enrolled_device_id) || null;
  if (device && !db.prepare("SELECT 1 FROM devices WHERE id=?").get(device)) throw bad("Enrolling device not found");
  if (b.template || b.template_data || b.biometric_data) throw bad("Biometric templates are not accepted. Record the device slot instead.");

  let id;
  db.transaction(() => {
    if (type === "RFID_CARD") {
      const card = String(b.badge_number || "").trim();
      if (!/^\d{1,10}$/.test(card) || card === "0") throw bad("Card number must be 1–10 digits");
      const other = db.prepare(`SELECT e.name, e.enroll_no FROM credentials c JOIN employees e ON e.id=c.employee_id
        WHERE c.company_id=? AND c.credential_type='RFID_CARD' AND c.badge_number=? AND c.status='ACTIVE' AND c.employee_id<>?`).get(emp.company_id, card, emp.id);
      if (other) throw bad(`Card ${card} is already active for ${other.name} (${other.enroll_no})`);
      db.prepare("UPDATE employees SET card_no=? WHERE id=?").run(card, emp.id); // trigger creates/rotates the credential
      const c = db.prepare("SELECT id FROM credentials WHERE employee_id=? AND credential_type='RFID_CARD' AND badge_number=? AND status='ACTIVE' ORDER BY id DESC LIMIT 1").get(emp.id, card);
      id = c.id;
      db.prepare("UPDATE credentials SET hardware_slot_id=COALESCE(?, hardware_slot_id), format_standard=COALESCE(?, format_standard), enrolled_device_id=COALESCE(?, enrolled_device_id), expires_at=COALESCE(?, expires_at) WHERE id=?")
        .run(slot, b.format_standard || null, device, exp, id);
    } else {
      let badge = null;
      if (type === "PIN") {
        const pin = String(b.pin ?? b.badge_number ?? "").trim();
        if (!/^\d{1,8}$/.test(pin)) throw bad("PIN must be 1–8 digits");
        badge = hashPassword(pin); // one-way: the PIN itself is only ever sent to devices, never stored
        db.prepare("UPDATE credentials SET status='REVOKED' WHERE employee_id=? AND credential_type='PIN' AND status='ACTIVE'").run(emp.id);
      } else if (BIO.has(type)) {
        if (slot === null) throw bad(`${type === "FACE" ? "Face" : "Fingerprint"} needs the device slot/index (e.g. finger 0–9)`);
      } else {
        badge = String(b.badge_number || "").trim() || null;
        if (!badge) throw bad(`${type} needs a code or token ID`);
      }
      id = db.prepare(`INSERT INTO credentials (tenant_id, company_id, employee_id, credential_type, badge_number, hardware_slot_id, format_standard, enrolled_device_id, expires_at)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(emp.tenant_id, emp.company_id, emp.id, type, badge, slot, b.format_standard || null, device, exp).lastInsertRowid;
    }
    audit({ actor, req, action: "CREDENTIAL_ASSIGNED", entity: "credentials", id, companyId: emp.company_id,
      changes: { employee_id: emp.id, enroll_no: emp.enroll_no, credential_type: type, badge_number: type === "PIN" ? "[hashed]" : type === "RFID_CARD" ? String(b.badge_number) : undefined, hardware_slot_id: slot } });
  })();
  return id;
}

// Revoke / mark lost / expired. Revoking the active card also clears it from the employee so it isn't re-uploaded.
function setStatus(credentialId, status, { actor, req } = {}) {
  const db = getDb();
  const s = String(status || "").toUpperCase();
  if (!STATUSES.includes(s) || s === "ACTIVE") throw bad("Status must be REVOKED, LOST or EXPIRED");
  const c = db.prepare("SELECT * FROM credentials WHERE id=?").get(Number(credentialId));
  if (!c) throw bad("Credential not found", 404);
  if (c.status !== "ACTIVE") throw bad(`This credential is already ${c.status.toLowerCase()}`);
  db.transaction(() => {
    db.prepare("UPDATE credentials SET status=? WHERE id=?").run(s, c.id);
    if (c.credential_type === "RFID_CARD") db.prepare("UPDATE employees SET card_no=NULL WHERE id=? AND card_no=?").run(c.employee_id, c.badge_number);
    audit({ actor, req, action: `CREDENTIAL_${s}`, entity: "credentials", id: c.id, companyId: c.company_id,
      changes: { employee_id: c.employee_id, credential_type: c.credential_type, status: { old: "ACTIVE", new: s } } });
  })();
  return { ok: true, employee_id: c.employee_id, credential_type: c.credential_type };
}

module.exports = { TYPES, STATUSES, list, add, setStatus, activeCard, present };
