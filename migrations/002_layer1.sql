-- 002_layer1: Core identity & data architecture (Layer 1)
-- Core 2.2 organisation, 2.3 physical topology, 2.4 personnel, 2.5 user accounts, 2.6 credentials, 2.15 audit.
-- Every new table carries tenant_id / company_id (default 1) so multi-tenancy needs no rewrite later.
-- Re-running is safe: CREATE ... IF NOT EXISTS, INSERT OR IGNORE, and the runner skips columns that already exist.

-- ---------- A. Organisation tree (Core 2.2) ----------
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  status TEXT DEFAULT 'ACTIVE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO tenants (id, name, code) VALUES (1, 'Default tenant', 'DEFAULT');

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1 REFERENCES tenants(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id, code)
);
INSERT OR IGNORE INTO companies (id, tenant_id, name, code) VALUES (1, 1, 'My Company', 'MAIN');

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1 REFERENCES companies(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id, code)
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1 REFERENCES companies(id),
  branch_id INTEGER REFERENCES branches(id),
  parent_dept_id INTEGER REFERENCES departments(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_departments_name ON departments(company_id, name);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS job_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1 REFERENCES companies(id),
  title TEXT NOT NULL,
  code TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- B. Physical topology (Core 2.3) ----------
CREATE TABLE IF NOT EXISTS physical_sites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  city TEXT,
  country TEXT,
  timezone TEXT DEFAULT 'UTC',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS physical_buildings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  site_id INTEGER NOT NULL REFERENCES physical_sites(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS physical_floors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  building_id INTEGER NOT NULL REFERENCES physical_buildings(id) ON DELETE CASCADE,
  floor_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS physical_zones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  floor_id INTEGER NOT NULL REFERENCES physical_floors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  security_level INTEGER DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS physical_doors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  zone_id INTEGER NOT NULL REFERENCES physical_zones(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  door_type TEXT DEFAULT 'DOOR',
  entry_exit_direction TEXT DEFAULT 'IN_OUT',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE devices ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE devices ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE devices ADD COLUMN door_id INTEGER REFERENCES physical_doors(id);

-- ---------- C. Personnel = employees, extended in place (Core 2.4) ----------
ALTER TABLE employees ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE employees ADD COLUMN company_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE employees ADD COLUMN branch_id INTEGER REFERENCES branches(id);
ALTER TABLE employees ADD COLUMN department_id INTEGER REFERENCES departments(id);
ALTER TABLE employees ADD COLUMN team_id INTEGER REFERENCES teams(id);
ALTER TABLE employees ADD COLUMN position_id INTEGER REFERENCES job_positions(id);
ALTER TABLE employees ADD COLUMN person_type TEXT NOT NULL DEFAULT 'EMPLOYEE';
ALTER TABLE employees ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE employees ADD COLUMN custom_attributes JSON;
-- The manager link already exists as employees.reporting_manager_id; the view exposes it as manager_id.

CREATE VIEW IF NOT EXISTS personnel AS
SELECT
  id, tenant_id, company_id,
  enroll_no AS pin,
  name AS full_name,
  CASE WHEN instr(trim(name), ' ') > 0 THEN substr(trim(name), 1, instr(trim(name), ' ') - 1) ELSE trim(name) END AS first_name,
  CASE WHEN instr(trim(name), ' ') > 0 THEN trim(substr(trim(name), instr(trim(name), ' ') + 1)) ELSE '' END AS last_name,
  person_type, branch_id, department_id, team_id, position_id,
  reporting_manager_id AS manager_id,
  lifecycle_status AS status,
  join_date AS hire_date,
  created_at
FROM employees;

-- ---------- D. User accounts = admins, extended in place + roles (Core 2.5 / 2.15) ----------
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  description TEXT,
  permissions JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id, name)
);
INSERT OR IGNORE INTO roles (id, tenant_id, name, description, permissions) VALUES
  (1, 1, 'SUPER_ADMIN', 'Full platform administration', '["*"]'),
  (2, 1, 'HR_ADMIN', 'HR and attendance operations', '["attendance:*", "employees:*", "reports:*", "shifts:*", "approvals:*", "credentials:*"]'),
  (3, 1, 'LINE_MANAGER', 'Approvals and team attendance', '["attendance:read", "approvals:*", "roster:read"]'),
  (4, 1, 'EMPLOYEE', 'Employee self-service', '["self:*"]');

ALTER TABLE admins ADD COLUMN tenant_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admins ADD COLUMN personnel_id INTEGER REFERENCES employees(id);
-- SQLite can't add a REFERENCES column with a non-NULL default, so role_id is a plain column defaulting to SUPER_ADMIN (1)
ALTER TABLE admins ADD COLUMN role_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admins ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE admins ADD COLUMN email TEXT;
ALTER TABLE admins ADD COLUMN created_at TEXT;

CREATE VIEW IF NOT EXISTS user_accounts AS
SELECT id, tenant_id, personnel_id, username, full_name, email, password_hash, role_id, status, last_login, created_at
FROM admins;

-- ---------- E. Universal credential repository (Core 2.6) ----------
-- No biometric templates: only type, number/reference, device slot and format.
CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  credential_type TEXT NOT NULL,
  badge_number TEXT,
  hardware_slot_id INTEGER,
  format_standard TEXT,
  enrolled_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  expires_at TIMESTAMP,
  enrolled_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cred_lookup ON credentials(company_id, credential_type, badge_number);
CREATE INDEX IF NOT EXISTS idx_cred_employee ON credentials(employee_id);

-- ---------- F. Audit log (Core 2.15) ----------
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id INTEGER NOT NULL DEFAULT 1,
  company_id INTEGER NOT NULL DEFAULT 1,
  -- no foreign key: audit rows are immutable and must survive the user being deleted
  actor_user_id INTEGER,
  actor_username TEXT,
  action TEXT NOT NULL,
  target_entity TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  ip_address TEXT,
  changes JSON,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs(target_entity, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_logs(created_at);
