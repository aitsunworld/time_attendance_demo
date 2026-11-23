// Employee documents: metadata in SQLite, files on disk under data/documents/<employeeId>/.
// The table is created on first use. Stored file names are random; the original name is kept only as metadata.
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { getDb, nowLocal } = require("./db");

const ROOT = path.join(process.cwd(), "data", "documents");
const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
const CATEGORIES = ["Identity proof", "Address proof", "Educational", "Offer / appointment", "Contract", "Bank / payroll", "Medical", "Visa / work permit", "Other"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function db() {
  const d = getDb();
  if (!globalThis.__documentTables) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS employee_documents (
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
      CREATE INDEX IF NOT EXISTS idx_docs_emp ON employee_documents(employee_id);
      CREATE INDEX IF NOT EXISTS idx_docs_expiry ON employee_documents(expiry_date);
    `);
    globalThis.__documentTables = true;
  }
  return d;
}

function bad(msg, status = 400) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

function fields(b) {
  const s = (v) => String(v ?? "").trim();
  const category = s(b.category);
  if (!CATEGORIES.includes(category)) throw bad("Pick a document category");
  const title = s(b.title);
  if (!title) throw bad("Give the document a title");
  if (title.length > 200) throw bad("Title is too long");
  const issue = s(b.issue_date), expiry = s(b.expiry_date);
  if (issue && !DATE.test(issue)) throw bad("Issue date must be YYYY-MM-DD");
  if (expiry && !DATE.test(expiry)) throw bad("Expiry date must be YYYY-MM-DD");
  if (issue && expiry && expiry < issue) throw bad("Expiry date is before the issue date");
  return {
    category, title, reference_no: s(b.reference_no).slice(0, 100) || null,
    issue_date: issue || null, expiry_date: expiry || null, notes: s(b.notes).slice(0, 1000) || null,
  };
}

function ensureEmployee(employeeId) {
  const e = db().prepare("SELECT id FROM employees WHERE id=?").get(Number(employeeId));
  if (!e) throw bad("Employee not found", 404);
  return e.id;
}

function list(employeeId) {
  const empId = ensureEmployee(employeeId);
  // storage_key and sha256 stay server-side
  return db().prepare(`SELECT id, employee_id, category, title, reference_no, issue_date, expiry_date, notes,
      file_name, file_type, file_size, uploaded_by, created_at, updated_at
    FROM employee_documents WHERE employee_id=? ORDER BY COALESCE(updated_at, created_at) DESC, id DESC`).all(empId);
}

// file: {name, type, buffer} or null (metadata-only record, e.g. a reference number for a physical document)
function create(employeeId, b, file, by) {
  const empId = ensureEmployee(employeeId);
  const f = fields(b);
  let meta = { file_name: null, file_type: null, file_size: null, storage_key: null, sha256: null };
  if (file) meta = saveFile(empId, file);
  try {
    const r = db().prepare(`INSERT INTO employee_documents (employee_id, category, title, reference_no, issue_date, expiry_date, notes,
        file_name, file_type, file_size, storage_key, sha256, uploaded_by)
      VALUES (@employee_id, @category, @title, @reference_no, @issue_date, @expiry_date, @notes,
        @file_name, @file_type, @file_size, @storage_key, @sha256, @uploaded_by)`).run({ employee_id: empId, ...f, ...meta, uploaded_by: by });
    return r.lastInsertRowid;
  } catch (e) {
    if (meta.storage_key) removeFile(meta.storage_key);
    throw e;
  }
}

function update(employeeId, docId, b) {
  const doc = get(employeeId, docId);
  const f = fields({ ...doc, ...b });
  db().prepare(`UPDATE employee_documents SET category=@category, title=@title, reference_no=@reference_no, issue_date=@issue_date,
    expiry_date=@expiry_date, notes=@notes, updated_at=@updated_at WHERE id=@id`).run({ ...f, updated_at: nowLocal(), id: doc.id });
}

function remove(employeeId, docId) {
  const doc = get(employeeId, docId);
  db().prepare("DELETE FROM employee_documents WHERE id=?").run(doc.id);
  if (doc.storage_key) removeFile(doc.storage_key);
}

function get(employeeId, docId) {
  const doc = db().prepare("SELECT * FROM employee_documents WHERE id=? AND employee_id=?").get(Number(docId), Number(employeeId));
  if (!doc) throw bad("Document not found", 404);
  return doc;
}

function readFile(employeeId, docId) {
  const doc = get(employeeId, docId);
  if (!doc.storage_key) throw bad("This document has no file attached", 404);
  const p = resolveKey(doc.storage_key);
  if (!fs.existsSync(p)) throw bad("The stored file is missing", 404);
  return { doc, data: fs.readFileSync(p) };
}

function saveFile(empId, file) {
  const ext = TYPES[file.type];
  if (!ext) throw bad("Only PDF, JPG, PNG, WEBP, Word or Excel files can be uploaded");
  if (!file.buffer.length) throw bad("The file is empty");
  if (file.buffer.length > MAX_BYTES) throw bad("Files must be 10 MB or smaller");
  const dir = path.join(ROOT, String(empId));
  fs.mkdirSync(dir, { recursive: true });
  const key = `${empId}/${crypto.randomBytes(16).toString("hex")}.${ext}`;
  fs.writeFileSync(path.join(ROOT, key), file.buffer, { flag: "wx" });
  const name = path.basename(String(file.name || `document.${ext}`)).replace(/[^\w.\- ()]/g, "_").slice(0, 150);
  return { file_name: name, file_type: file.type, file_size: file.buffer.length, storage_key: key, sha256: crypto.createHash("sha256").update(file.buffer).digest("hex") };
}

// keys are generated server-side, but never let one escape the documents folder
function resolveKey(key) {
  const p = path.resolve(ROOT, key);
  if (!p.startsWith(path.resolve(ROOT) + path.sep)) throw bad("Invalid file reference");
  return p;
}

function removeFile(key) {
  try { fs.unlinkSync(resolveKey(key)); } catch { /* already gone */ }
}

module.exports = { CATEGORIES, MAX_BYTES, TYPES, list, create, update, remove, readFile };
