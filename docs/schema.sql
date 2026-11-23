CREATE TABLE admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL
    , full_name TEXT, last_login TEXT, prev_login TEXT);

CREATE TABLE attendance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
      enroll_no TEXT NOT NULL,
      punch_time TEXT NOT NULL,                    -- 'YYYY-MM-DD HH:MM:SS' device local time
      verify_mode INTEGER,
      io_mode INTEGER,
      source TEXT DEFAULT 'pull',                  -- pull | push | manual
      note TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(device_id, enroll_no, punch_time)
    );

CREATE TABLE devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'pull',          -- pull (SDK TCP/IP) | push (device posts to server)
      ip TEXT,
      port INTEGER DEFAULT 5005,
      machine_no INTEGER DEFAULT 1,
      comm_password INTEGER DEFAULT 0,
      protocol INTEGER DEFAULT 0,                  -- 0 TCP, 1 UDP
      device_sn TEXT,                              -- serial / dev_id (used to match push devices)
      location TEXT,
      enabled INTEGER DEFAULT 1,
      auto_sync INTEGER DEFAULT 1,
      status TEXT DEFAULT 'unknown',               -- online | offline | unknown
      last_seen TEXT,
      last_sync TEXT,
      last_error TEXT,
      info_json TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    , brand TEXT NOT NULL DEFAULT 'biomax', branch TEXT, timezone TEXT, notes TEXT);

CREATE TABLE employee_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        reference_no TEXT,
        issue_date TEXT,
        expiry_date TEXT,
        notes TEXT,
        file_name TEXT,
        file_type TEXT,
        file_size INTEGER,
        storage_key TEXT,
        sha256 TEXT,
        uploaded_by TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime')),
        updated_at TEXT
      );

CREATE TABLE employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      enroll_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      department TEXT,
      designation TEXT,
      phone TEXT,
      email TEXT,
      shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL,
      join_date TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    , card_no TEXT, branch TEXT, category TEXT, location TEXT, gender TEXT, reporting_manager_id INTEGER REFERENCES employees(id) ON DELETE SET NULL);

CREATE TABLE holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );

CREATE TABLE leave_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
        from_date TEXT NOT NULL,
        to_date TEXT NOT NULL,
        half_day INTEGER DEFAULT 0,
        days REAL NOT NULL,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        decided_by TEXT,
        decided_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );

CREATE TABLE leave_types (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        paid INTEGER DEFAULT 1,
        active INTEGER DEFAULT 1
      );

CREATE TABLE regularization_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        kind TEXT NOT NULL,
        in_time TEXT,
        out_time TEXT,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        decision_note TEXT,
        decided_by TEXT,
        decided_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );

CREATE TABLE sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE shift_roster (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      shift_id INTEGER REFERENCES shifts(id) ON DELETE CASCADE,
      is_off INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(employee_id, date)
    );

CREATE TABLE shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '18:00',
      grace_minutes INTEGER DEFAULT 10,
      early_minutes INTEGER DEFAULT 10,
      half_day_hours REAL DEFAULT 4,
      full_day_hours REAL DEFAULT 8
    , break_minutes INTEGER DEFAULT 0, color TEXT);

CREATE TABLE sync_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
      action TEXT,
      ok INTEGER,
      message TEXT,
      records INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

CREATE INDEX idx_docs_emp ON employee_documents(employee_id);

CREATE INDEX idx_docs_expiry ON employee_documents(expiry_date);

CREATE INDEX idx_leave_emp ON leave_requests(employee_id, from_date);

CREATE INDEX idx_leave_status ON leave_requests(status);

CREATE INDEX idx_logs_enroll ON attendance_logs(enroll_no, punch_time);

CREATE INDEX idx_logs_time ON attendance_logs(punch_time);

CREATE INDEX idx_reg_status ON regularization_requests(status);

CREATE INDEX idx_roster_date ON shift_roster(date);
