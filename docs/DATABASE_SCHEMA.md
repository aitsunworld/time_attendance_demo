# Database schema (SQLite: `data/attendance.db`)

Branch: **`feature/insights-ui`**, pull request #1. These changes are **not on `main` yet**.

**No manual migration is needed.** Every new table and column is created automatically the first time the app starts, or the first time the feature is used, on an existing database. Existing data is not changed.

Legend: 🆕 new table · ➕ new column on an existing table · (unmarked) unchanged from `main`

## Tables at a glance

| Table | Status | Purpose |
|---|---|---|
| `employees` | ➕ `branch`, `category`, `location`, `gender`, `reporting_manager_id` | Employee master |
| `devices` | ➕ `branch`, `timezone`, `notes` | Biomax / ZKTeco terminals |
| `shifts` | ➕ `break_minutes`, `color` | Shift timings and rules |
| `admins` | ➕ `last_login`, `prev_login` | Login users |
| `attendance_logs` | — | Raw punches (pull / push / manual) |
| `holidays`, `settings`, `sessions`, `sync_history` | — | Unchanged |
| `leave_types` | 🆕 | CL, SL, EL, CO, LOP (seeded) |
| `leave_requests` | 🆕 | Leave applications and approvals |
| `regularization_requests` | 🆕 | Missed or wrong punch corrections |
| `shift_roster` | 🆕 | Per-employee, per-date shift or day off |
| `employee_documents` | 🆕 | Document metadata (files are in `data/documents/<employee_id>/`) |

## Relationships

```
employees ──< attendance_logs        (by enroll_no)
employees ──< leave_requests >── leave_types
employees ──< regularization_requests
employees ──< shift_roster >── shifts
employees ──< employee_documents
employees >── shifts                 (default shift: employees.shift_id)
employees >── employees              (reporting_manager_id)
devices   ──< attendance_logs, sync_history
```

## New tables

```sql
-- 🆕 Leave
CREATE TABLE leave_types (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  code   TEXT NOT NULL UNIQUE,          -- CL, SL, EL, CO, LOP
  name   TEXT NOT NULL,
  paid   INTEGER DEFAULT 1,             -- 0 = unpaid (not counted in payable days)
  active INTEGER DEFAULT 1
);

CREATE TABLE leave_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
  from_date     TEXT NOT NULL,          -- YYYY-MM-DD
  to_date       TEXT NOT NULL,
  half_day      INTEGER DEFAULT 0,      -- only when from_date = to_date
  days          REAL NOT NULL,          -- working days (weekly offs and holidays excluded)
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected | cancelled
  decision_note TEXT,
  decided_by    TEXT,
  decided_at    TEXT,
  created_by    TEXT,
  created_at    TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_leave_emp    ON leave_requests(employee_id, from_date);
CREATE INDEX idx_leave_status ON leave_requests(status);

-- 🆕 Attendance regularization
CREATE TABLE regularization_requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,          -- attendance date being corrected
  kind          TEXT NOT NULL,          -- missed_in | missed_out | missed_both | wrong_time | on_duty
  in_time       TEXT,                   -- HH:MM
  out_time      TEXT,
  reason        TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected | cancelled
  decision_note TEXT,
  decided_by    TEXT,
  decided_at    TEXT,
  created_by    TEXT,
  created_at    TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX idx_reg_status ON regularization_requests(status);
-- Approving inserts attendance_logs rows with source='manual', note='Regularization #<id>'.
-- Cancelling an approved request deletes those rows.

-- 🆕 Shift roster (overrides employees.shift_id for a given day)
CREATE TABLE shift_roster (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  shift_id    INTEGER REFERENCES shifts(id) ON DELETE CASCADE,  -- NULL when is_off = 1
  is_off      INTEGER NOT NULL DEFAULT 0,                       -- 1 = rostered day off
  created_by  TEXT,
  created_at  TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(employee_id, date)
);
CREATE INDEX idx_roster_date ON shift_roster(date);

-- 🆕 Employee documents (no file content in the DB; storage_key/sha256 are never sent to the browser)
CREATE TABLE employee_documents (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id  INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category     TEXT NOT NULL,           -- Identity proof, Address proof, Educational, Contract, ...
  title        TEXT NOT NULL,
  reference_no TEXT,
  issue_date   TEXT,
  expiry_date  TEXT,
  notes        TEXT,
  file_name    TEXT,                    -- original name (display only)
  file_type    TEXT,                    -- MIME type
  file_size    INTEGER,
  storage_key  TEXT,                    -- <employee_id>/<random>.<ext> under data/documents/
  sha256       TEXT,
  uploaded_by  TEXT,
  created_at   TEXT DEFAULT (datetime('now','localtime')),
  updated_at   TEXT
);
CREATE INDEX idx_docs_emp    ON employee_documents(employee_id);
CREATE INDEX idx_docs_expiry ON employee_documents(expiry_date);
```

## New columns on existing tables

```sql
ALTER TABLE employees ADD COLUMN branch TEXT;
ALTER TABLE employees ADD COLUMN category TEXT;
ALTER TABLE employees ADD COLUMN location TEXT;
ALTER TABLE employees ADD COLUMN gender TEXT;
ALTER TABLE employees ADD COLUMN reporting_manager_id INTEGER REFERENCES employees(id) ON DELETE SET NULL;

ALTER TABLE devices ADD COLUMN branch TEXT;
ALTER TABLE devices ADD COLUMN timezone TEXT;      -- e.g. Asia/Kolkata (reference only)
ALTER TABLE devices ADD COLUMN notes TEXT;

ALTER TABLE shifts ADD COLUMN break_minutes INTEGER DEFAULT 0;   -- unpaid break, deducted from worked time
ALTER TABLE shifts ADD COLUMN color TEXT;                        -- roster colour, #RRGGBB

ALTER TABLE admins ADD COLUMN last_login TEXT;
ALTER TABLE admins ADD COLUMN prev_login TEXT;
```

## Notes

- **No biometric templates** are stored anywhere. "Bio details" are derived from `attendance_logs.verify_mode` and the `devices` table.
- **`devices.comm_password`** is unchanged: it's stored as before because the SDK bridges need the value. The API no longer returns it to the browser; it only returns `has_comm_password`.
- **Report rules:**
  - Approved leave marks days as `Leave` or `Half Leave` instead of `Absent`.
  - `shift_roster` overrides the default shift for a day.
  - `shifts.break_minutes` is deducted from worked time.
- **Full DDL** as SQLite reports it: [`schema.sql`](schema.sql). It was generated from a fresh database with every feature initialised.

---

## Layer 1: core identity & data architecture (migrations 001–003)

Versioned migrations are in `migrations/` and applied by `lib/migrate.js`. Pending migrations run automatically on startup, or manually with `npm run migrate`. Each applied version is recorded in `schema_migrations`.

| Area | Tables / views |
|---|---|
| Organisation (Core 2.2) | `tenants`, `companies`, `branches`, `departments` (nested via `parent_dept_id`), `teams`, `job_positions` |
| Physical topology (Core 2.3) | `physical_sites` → `physical_buildings` → `physical_floors` → `physical_zones` → `physical_doors`; `devices.door_id` |
| Personnel (Core 2.4) | `employees` extended in place (`tenant_id`, `company_id`, `branch_id`, `department_id`, `team_id`, `position_id`, `person_type`, `lifecycle_status`, `custom_attributes`); view **`personnel`** |
| User accounts (Core 2.5) | `admins` extended in place (`tenant_id`, `personnel_id`, `role_id`, `status`, `email`, `created_at`); `roles` (SUPER_ADMIN, HR_ADMIN, LINE_MANAGER, EMPLOYEE); view **`user_accounts`** |
| Credentials (Core 2.6) | `credentials`: type, card/badge number, device slot, format, enrolling device, status, expiry. No biometric templates are stored. PINs are stored as a one-way hash. |
| Audit (Core 2.15) | `audit_logs`: append-only; triggers reject UPDATE/DELETE. Secret fields are redacted. |

Every new table has `tenant_id` and `company_id` (default 1).

**Kept in sync automatically by triggers**, so no existing write path needed to change:
- The `employees.department` / `branch` text fields ↔ `department_id` / `branch_id`. Missing departments and branches are created.
- `employees.card_no` ↔ one ACTIVE `RFID_CARD` credential; a new card revokes the previous one.
- `employees.active` ↔ `lifecycle_status` (ACTIVE / SUSPENDED / TERMINATED).

**Lifecycle effects:**
- **SUSPENDED:** the user is disabled on every terminal.
- **TERMINATED:** disabled on every terminal, credentials revoked, and the device ID blocked.
- **Reactivated:** the ID is unblocked and the user re-enabled.

Templates are never erased by a lifecycle change.
