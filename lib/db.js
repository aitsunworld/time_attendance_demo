// SQLite database (single shared instance per process).
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Database = require("better-sqlite3");

// DATA_DIR can be overridden (tests use a temporary folder)
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");

function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, "attendance.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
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
    );
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '18:00',
      grace_minutes INTEGER DEFAULT 10,
      early_minutes INTEGER DEFAULT 10,
      half_day_hours REAL DEFAULT 4,
      full_day_hours REAL DEFAULT 8
    );
    CREATE TABLE IF NOT EXISTS employees (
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
    );
    CREATE TABLE IF NOT EXISTS attendance_logs (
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
    CREATE INDEX IF NOT EXISTS idx_logs_time ON attendance_logs(punch_time);
    CREATE INDEX IF NOT EXISTS idx_logs_enroll ON attendance_logs(enroll_no, punch_time);
    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS sync_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
      action TEXT,
      ok INTEGER,
      message TEXT,
      records INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
  `);

  // Migrations for databases created by earlier versions
  const empCols = db.prepare("PRAGMA table_info(employees)").all().map((c) => c.name);
  if (!empCols.includes("card_no")) db.exec("ALTER TABLE employees ADD COLUMN card_no TEXT");
  // Organisation fields used by the employee directory filters and insights
  for (const col of ["branch", "category", "location", "gender"]) {
    if (!empCols.includes(col)) db.exec(`ALTER TABLE employees ADD COLUMN ${col} TEXT`);
  }
  if (!empCols.includes("reporting_manager_id")) {
    db.exec("ALTER TABLE employees ADD COLUMN reporting_manager_id INTEGER REFERENCES employees(id) ON DELETE SET NULL");
  }
  const admCols = db.prepare("PRAGMA table_info(admins)").all().map((c) => c.name);
  if (!admCols.includes("full_name")) db.exec("ALTER TABLE admins ADD COLUMN full_name TEXT");
  if (!admCols.includes("last_login")) db.exec("ALTER TABLE admins ADD COLUMN last_login TEXT");
  if (!admCols.includes("prev_login")) db.exec("ALTER TABLE admins ADD COLUMN prev_login TEXT");
  const devCols = db.prepare("PRAGMA table_info(devices)").all().map((c) => c.name);
  if (!devCols.includes("brand")) db.exec("ALTER TABLE devices ADD COLUMN brand TEXT NOT NULL DEFAULT 'biomax'");

  // Seed defaults
  if (!db.prepare("SELECT 1 FROM shifts LIMIT 1").get()) {
    db.prepare("INSERT INTO shifts (name,start_time,end_time,grace_minutes,early_minutes) VALUES (?,?,?,?,?)")
      .run("General", "09:00", "18:00", 10, 10);
  }
  const defaults = {
    sync_interval_minutes: "5",
    weekly_off: "0",            // comma separated weekday numbers, 0 = Sunday
    sdk_dir: "C:\\biomax",
    company_name: "My Company",
    default_shift_id: "1",
    auto_push_employees: "1",  // upload active employees that are missing on a device
  };
  const ins = db.prepare("INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)");
  for (const [k, v] of Object.entries(defaults)) ins.run(k, v);

  // One-time: push devices used to auto-register with auto-sync off; turn it on for those with an IP.
  if (!db.prepare("SELECT 1 FROM settings WHERE key='migr_push_autosync'").get()) {
    db.exec("UPDATE devices SET auto_sync=1 WHERE mode='push' AND ip IS NOT NULL AND ip<>''");
    ins.run("migr_push_autosync", "1");
  }

  if (!db.prepare("SELECT 1 FROM admins LIMIT 1").get()) {
    db.prepare("INSERT INTO admins (username,password_hash) VALUES (?,?)").run("admin", hashPassword("admin123"));
  }
  // versioned migrations (migrations/ + lib/migrate.js); pending ones are applied on startup
  require("./migrate").runMigrations(db, { log: (m) => console.log(`[migrate] ${m}`) });
  return db;
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const ref = Buffer.from(hash, "hex");
  return ref.length === test.length && crypto.timingSafeEqual(ref, test);
}

function getDb() {
  if (!globalThis.__biomaxDb) globalThis.__biomaxDb = init();
  return globalThis.__biomaxDb;
}

function getSettings() {
  const rows = getDb().prepare("SELECT key, value FROM settings").all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

function setSetting(key, value) {
  getDb().prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, String(value));
}

function nowLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

module.exports = { getDb, getSettings, setSetting, hashPassword, verifyPassword, nowLocal };
