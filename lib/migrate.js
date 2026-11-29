// Versioned schema migrations, recorded in schema_migrations. Runs on startup (lib/db.js) and via `npm run migrate`.
// SQL migrations live in migrations/NNN_name.sql; steps that need logic (data backfill, triggers) are JS below.
const fs = require("fs");
const path = require("path");

const dir = () => process.env.MIGRATIONS_DIR || path.join(process.cwd(), "migrations");

// Strip "--" comments and split into statements (migration SQL files contain no triggers or semicolons in strings).
function statements(sql) {
  return sql.replace(/--[^\n]*/g, "").split(/;\s*(?:\n|$)/).map((x) => x.trim()).filter(Boolean);
}

function runSql(db, file) {
  const sql = fs.readFileSync(path.join(dir(), file), "utf8");
  for (const st of statements(sql)) {
    try {
      db.prepare(st).run();
    } catch (e) {
      // ADD COLUMN for a column that an older lazy migration already created: nothing to do
      if (/duplicate column name/i.test(e.message)) continue;
      throw new Error(`${file}: ${e.message}\n  in: ${st.slice(0, 160)}`);
    }
  }
}

const slug = (s) => String(s).trim();

// 003: move existing text fields into the new tables, link devices to the physical topology, provision credentials,
// and install triggers that keep the new keys in step with every existing write path.
function layer1Backfill(db) {
  const companyName = (db.prepare("SELECT value FROM settings WHERE key='company_name'").get() || {}).value;
  if (companyName) db.prepare("UPDATE companies SET name=? WHERE id=1 AND name='My Company'").run(companyName);

  // organisation: harvest departments and branches from the text columns
  for (const { v } of db.prepare("SELECT DISTINCT trim(department) v FROM employees WHERE IFNULL(trim(department),'')<>''").all()) {
    if (!db.prepare("SELECT 1 FROM departments WHERE company_id=1 AND name=?").get(v)) {
      db.prepare("INSERT INTO departments (company_id, name, code) VALUES (1, ?, ?)").run(v, slug(v));
    }
  }
  for (const { v } of db.prepare("SELECT DISTINCT trim(branch) v FROM employees WHERE IFNULL(trim(branch),'')<>''").all()) {
    db.prepare("INSERT OR IGNORE INTO branches (company_id, name, code) VALUES (1, ?, ?)").run(v, slug(v));
  }
  db.exec(`
    UPDATE employees SET
      department_id = (SELECT id FROM departments d WHERE d.company_id = employees.company_id AND d.name = trim(employees.department) ORDER BY id LIMIT 1),
      branch_id = (SELECT id FROM branches b WHERE b.company_id = employees.company_id AND b.name = trim(employees.branch) ORDER BY id LIMIT 1);
    UPDATE employees SET lifecycle_status = 'SUSPENDED' WHERE active = 0 AND lifecycle_status = 'ACTIVE';
    UPDATE admins SET created_at = COALESCE(created_at, datetime('now','localtime'));
  `);

  // physical topology: a default "Head Office" site plus one site per distinct device location, each with
  // Main Building > Ground Floor > General zone > Main Entrance door; devices are linked to their site's door
  const ensureSite = (name, tz) => {
    const found = db.prepare("SELECT d.id FROM physical_doors d JOIN physical_zones z ON z.id=d.zone_id JOIN physical_floors f ON f.id=z.floor_id JOIN physical_buildings b ON b.id=f.building_id JOIN physical_sites s ON s.id=b.site_id WHERE s.name=? AND s.company_id=1 ORDER BY d.id LIMIT 1").get(name);
    if (found) return found.id;
    const site = db.prepare("INSERT INTO physical_sites (company_id, name, timezone) VALUES (1, ?, ?)").run(name, tz || "UTC").lastInsertRowid;
    const bld = db.prepare("INSERT INTO physical_buildings (site_id, name) VALUES (?, 'Main Building')").run(site).lastInsertRowid;
    const fl = db.prepare("INSERT INTO physical_floors (building_id, floor_number, name) VALUES (?, 0, 'Ground Floor')").run(bld).lastInsertRowid;
    const zone = db.prepare("INSERT INTO physical_zones (floor_id, name) VALUES (?, 'General')").run(fl).lastInsertRowid;
    return db.prepare("INSERT INTO physical_doors (zone_id, name) VALUES (?, 'Main Entrance')").run(zone).lastInsertRowid;
  };
  const headOffice = ensureSite("Head Office");
  const cols = db.prepare("PRAGMA table_info(devices)").all().map((c) => c.name);
  const tzCol = cols.includes("timezone");
  for (const d of db.prepare(`SELECT id, location${tzCol ? ", timezone" : ""} FROM devices WHERE door_id IS NULL`).all()) {
    const door = d.location && d.location.trim() ? ensureSite(d.location.trim(), d.timezone) : headOffice;
    db.prepare("UPDATE devices SET door_id=? WHERE id=?").run(door, d.id);
  }

  // credentials: every card number on an employee row becomes an ACTIVE RFID_CARD credential
  db.exec(`
    INSERT INTO credentials (tenant_id, company_id, employee_id, credential_type, badge_number, format_standard, status)
    SELECT e.tenant_id, e.company_id, e.id, 'RFID_CARD', e.card_no, 'CARD_NUMBER', 'ACTIVE' FROM employees e
    WHERE IFNULL(e.card_no,'') <> '' AND NOT EXISTS (
      SELECT 1 FROM credentials c WHERE c.employee_id = e.id AND c.credential_type = 'RFID_CARD' AND c.badge_number = e.card_no AND c.status = 'ACTIVE');
  `);

  installTriggers(db);
}

// Triggers keep the new keys correct no matter which code path writes the employee (forms, import, bulk assign,
// device user import), so existing write paths did not need to change.
function installTriggers(db) {
  db.exec(`
    DROP TRIGGER IF EXISTS trg_emp_org_ins;
    CREATE TRIGGER trg_emp_org_ins AFTER INSERT ON employees BEGIN
      INSERT INTO departments (tenant_id, company_id, name, code)
        SELECT NEW.tenant_id, NEW.company_id, trim(NEW.department), trim(NEW.department)
        WHERE IFNULL(trim(NEW.department),'') <> '' AND NOT EXISTS (SELECT 1 FROM departments WHERE company_id = NEW.company_id AND name = trim(NEW.department));
      INSERT OR IGNORE INTO branches (tenant_id, company_id, name, code)
        SELECT NEW.tenant_id, NEW.company_id, trim(NEW.branch), trim(NEW.branch) WHERE IFNULL(trim(NEW.branch),'') <> '';
      UPDATE employees SET
        department_id = (SELECT id FROM departments WHERE company_id = NEW.company_id AND name = trim(NEW.department) ORDER BY id LIMIT 1),
        branch_id = (SELECT id FROM branches WHERE company_id = NEW.company_id AND name = trim(NEW.branch) ORDER BY id LIMIT 1),
        lifecycle_status = CASE WHEN NEW.active = 0 AND NEW.lifecycle_status = 'ACTIVE' THEN 'SUSPENDED' ELSE NEW.lifecycle_status END
      WHERE id = NEW.id;
    END;

    DROP TRIGGER IF EXISTS trg_emp_org_upd;
    CREATE TRIGGER trg_emp_org_upd AFTER UPDATE OF department, branch ON employees BEGIN
      INSERT INTO departments (tenant_id, company_id, name, code)
        SELECT NEW.tenant_id, NEW.company_id, trim(NEW.department), trim(NEW.department)
        WHERE IFNULL(trim(NEW.department),'') <> '' AND NOT EXISTS (SELECT 1 FROM departments WHERE company_id = NEW.company_id AND name = trim(NEW.department));
      INSERT OR IGNORE INTO branches (tenant_id, company_id, name, code)
        SELECT NEW.tenant_id, NEW.company_id, trim(NEW.branch), trim(NEW.branch) WHERE IFNULL(trim(NEW.branch),'') <> '';
      UPDATE employees SET
        department_id = (SELECT id FROM departments WHERE company_id = NEW.company_id AND name = trim(NEW.department) ORDER BY id LIMIT 1),
        branch_id = (SELECT id FROM branches WHERE company_id = NEW.company_id AND name = trim(NEW.branch) ORDER BY id LIMIT 1)
      WHERE id = NEW.id;
    END;

    -- card number on the employee row <-> ACTIVE RFID_CARD credential (one active card per person, like the terminals)
    DROP TRIGGER IF EXISTS trg_emp_card_ins;
    CREATE TRIGGER trg_emp_card_ins AFTER INSERT ON employees WHEN IFNULL(NEW.card_no,'') <> '' BEGIN
      INSERT INTO credentials (tenant_id, company_id, employee_id, credential_type, badge_number, format_standard, status)
        VALUES (NEW.tenant_id, NEW.company_id, NEW.id, 'RFID_CARD', NEW.card_no, 'CARD_NUMBER', 'ACTIVE');
    END;
    DROP TRIGGER IF EXISTS trg_emp_card_upd;
    CREATE TRIGGER trg_emp_card_upd AFTER UPDATE OF card_no ON employees
      WHEN IFNULL(NEW.card_no,'') <> '' AND IFNULL(OLD.card_no,'') <> NEW.card_no BEGIN
      UPDATE credentials SET status = 'REVOKED' WHERE employee_id = NEW.id AND credential_type = 'RFID_CARD' AND status = 'ACTIVE' AND badge_number <> NEW.card_no;
      INSERT INTO credentials (tenant_id, company_id, employee_id, credential_type, badge_number, format_standard, status)
        SELECT NEW.tenant_id, NEW.company_id, NEW.id, 'RFID_CARD', NEW.card_no, 'CARD_NUMBER', 'ACTIVE'
        WHERE NOT EXISTS (SELECT 1 FROM credentials WHERE employee_id = NEW.id AND credential_type = 'RFID_CARD' AND badge_number = NEW.card_no AND status = 'ACTIVE');
    END;

    -- active flag (used by every existing screen/report) <-> lifecycle_status
    DROP TRIGGER IF EXISTS trg_emp_active_upd;
    CREATE TRIGGER trg_emp_active_upd AFTER UPDATE OF active ON employees
      WHEN (NEW.active = 1 AND NEW.lifecycle_status <> 'ACTIVE') OR (NEW.active = 0 AND NEW.lifecycle_status = 'ACTIVE') BEGIN
      UPDATE employees SET lifecycle_status = CASE WHEN NEW.active = 1 THEN 'ACTIVE' ELSE 'SUSPENDED' END WHERE id = NEW.id;
    END;
    DROP TRIGGER IF EXISTS trg_emp_lifecycle_upd;
    CREATE TRIGGER trg_emp_lifecycle_upd AFTER UPDATE OF lifecycle_status ON employees
      WHEN (NEW.lifecycle_status = 'ACTIVE') <> (NEW.active = 1) BEGIN
      UPDATE employees SET active = CASE WHEN NEW.lifecycle_status = 'ACTIVE' THEN 1 ELSE 0 END WHERE id = NEW.id;
    END;

    -- audit log is append-only
    DROP TRIGGER IF EXISTS trg_audit_no_update;
    CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
    DROP TRIGGER IF EXISTS trg_audit_no_delete;
    CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END;
  `);
}

const MIGRATIONS = [
  { version: "001_initial", sql: "001_initial.sql" },
  { version: "002_layer1", sql: "002_layer1.sql" },
  { version: "003_layer1_backfill", run: layer1Backfill },
];

function runMigrations(db, { log = () => {} } = {}) {
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)");
  const done = new Set(db.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version));
  const applied = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    db.transaction(() => {
      if (m.sql) runSql(db, m.sql);
      if (m.run) m.run(db);
      db.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(m.version);
    })();
    applied.push(m.version);
    log(`applied ${m.version}`);
  }
  return applied;
}

module.exports = { runMigrations, MIGRATIONS, statements };

// CLI: node lib/migrate.js
if (require.main === module) {
  const { getDb } = require("./db");
  getDb(); // init runs pending migrations
  const rows = getDb().prepare("SELECT version, applied_at FROM schema_migrations ORDER BY version").all();
  for (const r of rows) console.log(`${r.version}  ${r.applied_at}`);
}
