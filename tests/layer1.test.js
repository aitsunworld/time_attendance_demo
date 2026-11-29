// Layer 1 (identity & data architecture) tests. Run with: npm test
// Uses a throwaway database in a temp folder (DATA_DIR), never data/attendance.db.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "layer1-"));
process.env.DATA_DIR = tmp;
process.env.MIGRATIONS_DIR = path.join(__dirname, "..", "migrations");
const lib = (m) => require(path.join(__dirname, "..", "lib", m));
const { getDb, hashPassword } = lib("db");
const { runMigrations } = lib("migrate");
const credentials = lib("credentials");
const { setLifecycle } = lib("lifecycle");
const { resolveDevice, pathOf } = lib("topology");
const { saveLogs } = lib("devices");
const { dailyReport } = lib("reports");
const { login, getAdminByToken } = lib("auth");
const { can } = lib("permissions");
const deviceUsers = lib("deviceUsers");

const db = getDb(); // runs init + migrations
test.after(() => { try { db.close(); } catch {} fs.rmSync(tmp, { recursive: true, force: true }); });

function addEmployee(code, name, extra = {}) {
  const cols = { enroll_no: code, name, shift_id: 1, ...extra };
  const keys = Object.keys(cols);
  return db.prepare(`INSERT INTO employees (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...keys.map((k) => cols[k])).lastInsertRowid;
}

test("migrations are recorded and re-running them is a no-op", () => {
  const versions = db.prepare("SELECT version FROM schema_migrations ORDER BY version").all().map((r) => r.version);
  assert.deepEqual(versions, ["001_initial", "002_layer1", "003_layer1_backfill"]);
  assert.deepEqual(runMigrations(db), []);
  for (const t of ["tenants", "companies", "branches", "departments", "teams", "job_positions", "physical_sites", "physical_doors", "roles", "credentials", "audit_logs"]) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t), `table ${t}`);
  }
  for (const v of ["personnel", "user_accounts"]) assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='view' AND name=?").get(v), `view ${v}`);
});

test("zero regression: punches and the daily attendance calculation behave as before", () => {
  const id = addEmployee("501", "Regress Test", { department: "QA" });
  const dev = db.prepare("INSERT INTO devices (name, mode, ip) VALUES ('Gate', 'pull', '10.0.0.1')").run().lastInsertRowid;
  const inserted = saveLogs(dev, [{ id: "501", time: "2026-11-02 09:05:00" }, { id: "501", time: "2026-11-02 18:10:00" }], "pull");
  assert.equal(inserted, 2);
  assert.equal(saveLogs(dev, [{ id: "501", time: "2026-11-02 09:05:00" }], "pull"), 0, "duplicate punch from the same device ignored");
  const row = dailyReport({ from: "2026-11-02", to: "2026-11-02", employeeId: id })[0];
  assert.equal(row.status, "Present");
  assert.equal(row.first_in, "09:05");
  assert.equal(row.last_out, "18:10");
  assert.equal(row.work_minutes, 545);
  assert.equal(row.department, "QA");
  for (const k of ["date", "enroll_no", "name", "shift", "late", "early", "overtime", "work_hours", "punches"]) assert.ok(k in row, `field ${k}`);
});

test("organisation hierarchy: department text and department_id stay linked", () => {
  const id = addEmployee("502", "Org Test", { department: "Finance", branch: "North" });
  const e = db.prepare("SELECT e.department_id, d.name dept, e.branch_id, b.name branch FROM employees e LEFT JOIN departments d ON d.id=e.department_id LEFT JOIN branches b ON b.id=e.branch_id WHERE e.id=?").get(id);
  assert.equal(e.dept, "Finance");
  assert.equal(e.branch, "North");
  // a department inserted directly and then assigned
  const dep = db.prepare("INSERT INTO departments (company_id, name, code) VALUES (1, 'Logistics', 'LOG')").run().lastInsertRowid;
  db.prepare("UPDATE employees SET department='Logistics' WHERE id=?").run(id);
  assert.equal(db.prepare("SELECT department_id FROM employees WHERE id=?").get(id).department_id, dep);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM departments WHERE name='Logistics'").get().c, 1, "no duplicate department");
  const p = db.prepare("SELECT pin, first_name, last_name, department_id FROM personnel WHERE id=?").get(id);
  assert.deepEqual(p, { pin: "502", first_name: "Org", last_name: "Test", department_id: dep });
});

test("multi-credential integrity: card + PIN, revoking the card leaves the PIN active", () => {
  const id = addEmployee("503", "Cred Test");
  credentials.add(id, { credential_type: "RFID_CARD", badge_number: "1234567" });
  credentials.add(id, { credential_type: "PIN", pin: "4321" });
  credentials.add(id, { credential_type: "FINGERPRINT", hardware_slot_id: 6, format_standard: "ZK_V10" });
  let list = credentials.list(id);
  const card = list.find((c) => c.credential_type === "RFID_CARD");
  const pin = list.find((c) => c.credential_type === "PIN");
  assert.equal(card.status, "ACTIVE");
  assert.equal(pin.badge_number, "••••", "PIN is never returned");
  assert.ok(db.prepare("SELECT badge_number FROM credentials WHERE id=?").get(pin.id).badge_number.includes(":"), "PIN stored hashed");
  assert.equal(db.prepare("SELECT card_no FROM employees WHERE id=?").get(id).card_no, "1234567");

  credentials.setStatus(card.id, "REVOKED");
  list = credentials.list(id);
  assert.equal(list.find((c) => c.id === card.id).status, "REVOKED");
  assert.equal(list.find((c) => c.id === pin.id).status, "ACTIVE");
  assert.equal(db.prepare("SELECT card_no FROM employees WHERE id=?").get(id).card_no, null, "revoked card is no longer uploaded");

  // a new card rotates: one ACTIVE card per person
  credentials.add(id, { credential_type: "RFID_CARD", badge_number: "7654321" });
  db.prepare("UPDATE employees SET card_no='999' WHERE id=?").run(id); // e.g. a device user import changed it
  const cards = credentials.list(id).filter((c) => c.credential_type === "RFID_CARD");
  assert.equal(cards.filter((c) => c.status === "ACTIVE").length, 1);
  assert.equal(credentials.activeCard(id), "999");
  assert.throws(() => credentials.add(id, { credential_type: "FACE", template: "AAAA" }), /templates are not accepted/);
  const other = addEmployee("504", "Other");
  assert.throws(() => credentials.add(other, { credential_type: "RFID_CARD", badge_number: "999" }), /already active/);
});

test("physical topology: a device resolves up to its zone, floor, building and site", () => {
  const site = db.prepare("INSERT INTO physical_sites (name, city) VALUES ('Plant 9', 'Pune')").run().lastInsertRowid;
  const bld = db.prepare("INSERT INTO physical_buildings (site_id, name) VALUES (?, 'Block B')").run(site).lastInsertRowid;
  const fl = db.prepare("INSERT INTO physical_floors (building_id, floor_number, name) VALUES (?, 1, 'First')").run(bld).lastInsertRowid;
  const zone = db.prepare("INSERT INTO physical_zones (floor_id, name, security_level) VALUES (?, 'Lab', 3)").run(fl).lastInsertRowid;
  const door = db.prepare("INSERT INTO physical_doors (zone_id, name, door_type) VALUES (?, 'Lab Door', 'DOOR')").run(zone).lastInsertRowid;
  const dev = db.prepare("INSERT INTO devices (name, mode, ip, door_id) VALUES ('Lab reader', 'pull', '10.0.0.9', ?)").run(door).lastInsertRowid;
  const t = resolveDevice(dev);
  assert.equal(t.zone, "Lab");
  assert.equal(t.floor, "First");
  assert.equal(t.building, "Block B");
  assert.equal(t.site, "Plant 9");
  assert.equal(pathOf(t), "Plant 9 › Block B › First › Lab › Lab Door");
});

test("lifecycle: suspend / terminate keep active in sync, terminate revokes and blocks the ID", () => {
  const id = addEmployee("505", "Life Test", { card_no: "5550505" });
  setLifecycle(id, "SUSPENDED");
  assert.deepEqual(db.prepare("SELECT active, lifecycle_status FROM employees WHERE id=?").get(id), { active: 0, lifecycle_status: "SUSPENDED" });
  db.prepare("UPDATE employees SET active=1 WHERE id=?").run(id); // old "Mark working" path
  assert.equal(db.prepare("SELECT lifecycle_status FROM employees WHERE id=?").get(id).lifecycle_status, "ACTIVE");
  const r = setLifecycle(id, "TERMINATED");
  assert.equal(r.credentialsRevoked, 1);
  assert.equal(credentials.activeCard(id), null);
  assert.ok(deviceUsers.isSuppressed("505"), "terminated ID is blocked");
  setLifecycle(id, "ACTIVE");
  assert.ok(!deviceUsers.isSuppressed("505"), "reactivation unblocks the ID");
  const actions = db.prepare("SELECT action FROM audit_logs WHERE target_entity='employees' AND target_id=? ORDER BY id").all(id).map((a) => a.action);
  assert.deepEqual(actions, ["EMPLOYEE_SUSPENDED", "EMPLOYEE_TERMINATED", "EMPLOYEE_REACTIVATED"]);
});

test("auth: roles resolve to permissions; locked accounts can't sign in; audit log is append-only", () => {
  db.prepare("INSERT INTO admins (username, password_hash, role_id) VALUES ('hr1', ?, 2)").run(hashPassword("secret1"));
  const s = login("hr1", "secret1");
  const me = getAdminByToken(s.token);
  assert.equal(me.role, "HR_ADMIN");
  assert.ok(can(me, "employees:write"));
  assert.ok(can(me, "credentials:write"));
  assert.ok(!can(me, "users:write"));
  assert.ok(!can(me, "audit:read"));
  assert.ok(can(getAdminByToken(login("admin", "admin123").token), "anything:at-all"), "SUPER_ADMIN has *");
  db.prepare("UPDATE admins SET status='LOCKED' WHERE username='hr1'").run();
  assert.equal(getAdminByToken(s.token), null, "existing session stops working");
  assert.deepEqual(login("hr1", "secret1"), { blocked: "LOCKED" });
  assert.throws(() => db.prepare("UPDATE audit_logs SET action='X'").run(), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM audit_logs").run(), /append-only/);
});
