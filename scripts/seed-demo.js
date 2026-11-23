// Fills data/attendance.db with demo employees, devices and ~60 days of punches so the UI can be
// developed and demoed without real terminals.  Usage: npm run seed:demo  (add -- --force to add to a non-empty DB)
// Never run this against a live database.
const { getDb } = require("../lib/db");

const db = getDb();
const force = process.argv.includes("--force");
if (db.prepare("SELECT COUNT(*) c FROM employees").get().c > 0 && !force) {
  console.error("Database already has employees. Refusing to seed (use --force to add demo data anyway).");
  process.exit(1);
}

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2; // ~N(0, 0.4)
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const FIRST = ["Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Rohan", "Ananya", "Diya", "Priya",
  "Kavya", "Meera", "Saanvi", "Aditi", "Pooja", "Neha", "Riya", "Santosh", "Smit", "Azad", "Kiran", "Rahul", "Sneha", "Deepak", "Lakshmi",
  "Manoj", "Suresh", "Divya", "Harish", "Nisha", "Varun", "Tanvi", "Gaurav", "Pallavi", "Naveen", "Shreya", "Arun"];
const LAST = ["Sharma", "Patel", "Reddy", "Iyer", "Kumar", "Nair", "Gupta", "Desai", "Mehta", "Rao", "Shah", "Joshi", "Pillai", "Verma", "Singh", "Menon"];
const ORG = [
  { branch: "Head Office", location: "Ahmedabad", depts: ["Accounts", "HR", "Administration", "Sales"] },
  { branch: "Cambridge", location: "KR Puram", depts: ["MBA", "Library", "Engineering", "Administration"] },
  { branch: "Plant 1", location: "Sanand", depts: ["Production", "Quality", "Stores", "Maintenance"] },
];
const CATS = ["Staff", "Staff", "Staff", "Worker", "Worker", "Contract", "Management"];

const ins = db.prepare(`INSERT OR IGNORE INTO employees (enroll_no,name,branch,location,department,category,designation,gender,shift_id,join_date,active,phone)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
const shiftId = db.prepare("SELECT id FROM shifts ORDER BY id LIMIT 1").get().id;
const early = db.prepare("SELECT id FROM shifts WHERE name='Early'").get()?.id
  || db.prepare("INSERT INTO shifts (name,start_time,end_time,grace_minutes,early_minutes) VALUES ('Early','07:00','15:30',5,10)").run().lastInsertRowid;

const emps = [];
const startCode = (db.prepare("SELECT MAX(CAST(enroll_no AS INTEGER)) m FROM employees").get().m || 0) + 1;
for (let i = 0; i < 84; i++) {
  const org = ORG[i % 3];
  const code = String(startCode + i);
  const cat = pick(CATS);
  const shift = org.branch === "Plant 1" && rnd() < 0.6 ? early : shiftId;
  const name = `${pick(FIRST)} ${pick(LAST)}`;
  const join = new Date(); join.setDate(join.getDate() - Math.floor(30 + rnd() * 900));
  const active = rnd() < 0.95 ? 1 : 0;
  ins.run(code, name, org.branch, org.location, pick(org.depts), cat, cat === "Management" ? "Manager" : pick(["Executive", "Officer", "Associate", "Technician", "Assistant"]),
    rnd() < 0.5 ? "Male" : "Female", shift, ymd(join), active, `98${Math.floor(10000000 + rnd() * 89999999)}`);
  emps.push({ code, shift, punctual: 0.6 + rnd() * 0.38, reliability: 0.82 + rnd() * 0.17, active, branch: org.branch });
}
// reporting managers: first Management employee per branch
for (const org of ORG) {
  const mgr = db.prepare("SELECT id FROM employees WHERE branch=? AND category='Management' ORDER BY id LIMIT 1").get(org.branch);
  if (mgr) db.prepare("UPDATE employees SET reporting_manager_id=? WHERE branch=? AND id<>?").run(mgr.id, org.branch, mgr.id);
}

const dev = db.prepare(`INSERT INTO devices (brand,name,mode,ip,port,device_sn,location,status,last_seen,last_sync) VALUES (?,?,?,?,?,?,?,?,datetime('now','localtime'),datetime('now','localtime'))`);
const devIds = {
  "Head Office": dev.run("biomax", "HO Main Gate – Face", "push", "192.168.1.201", 5005, "BMX1001", "Ahmedabad", "online").lastInsertRowid,
  Cambridge: dev.run("biomax", "Cambridge Lobby – FP", "pull", "192.168.10.50", 5005, null, "KR Puram", "online").lastInsertRowid,
  "Plant 1": dev.run("zkteco", "Plant Gate – FP + Card", "pull", "10.0.0.40", 4370, null, "Sanand", "offline").lastInsertRowid,
};
const VERIFY = { "Head Office": [20, 20, 20, 1], Cambridge: [1, 1, 1, 3], "Plant 1": [1, 3, 3, 5] };

const log = db.prepare(`INSERT OR IGNORE INTO attendance_logs (device_id,enroll_no,punch_time,verify_mode,io_mode,source) VALUES (?,?,?,?,?,?)`);
const weeklyOff = String(db.prepare("SELECT value FROM settings WHERE key='weekly_off'").get()?.value || "0").split(",").map(Number);
const now = new Date();
let n = 0;
db.transaction(() => {
  for (let back = 60; back >= 0; back--) {
    const d = new Date(now); d.setDate(d.getDate() - back);
    if (weeklyOff.includes(d.getDay())) continue;
    const day = ymd(d);
    for (const e of emps) {
      if (!e.active) continue;
      if (rnd() > e.reliability) continue; // absent
      const startMin = e.shift === early ? 7 * 60 : 9 * 60;
      const lateBias = rnd() > e.punctual ? 8 + rnd() * 45 : -5 - rnd() * 20;
      const inMin = Math.round(startMin + lateBias + gauss() * 6);
      const outMin = Math.round(startMin + 8.5 * 60 + gauss() * 40 + (rnd() < 0.15 ? 60 + rnd() * 90 : 0));
      const t = (m) => `${day} ${pad(Math.floor(m / 60))}:${pad(m % 60)}:${pad(Math.floor(rnd() * 60))}`;
      const did = devIds[e.branch];
      const vm = () => pick(VERIFY[e.branch]);
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (back === 0 && inMin > nowMin) continue;
      n += log.run(did, e.code, t(inMin), vm(), 0, e.branch === "Head Office" ? "push" : "pull").changes;
      if (rnd() < 0.05) continue; // forgot to punch out
      if (back === 0 && outMin > nowMin) continue;
      if (rnd() < 0.08) n += log.run(did, e.code, t(startMin + 4 * 60 + Math.floor(rnd() * 30)), vm(), 0, "pull").changes;
      n += log.run(did, e.code, t(outMin), vm(), 0, e.branch === "Head Office" ? "push" : "pull").changes;
    }
  }
})();
const hol = new Date(now); hol.setDate(hol.getDate() - 20);
db.prepare("INSERT OR IGNORE INTO holidays (date,name) VALUES (?,?)").run(ymd(hol), "Demo Holiday");
db.prepare("UPDATE settings SET value='Aitsun Demo Pvt Ltd' WHERE key='company_name' AND value='My Company'").run();
console.log(`Seeded ${emps.length} employees, 3 devices and ${n} punches.`);
