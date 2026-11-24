import { api } from "@/lib/api";
import { getDb } from "@/lib/db";
import { listDevices } from "@/lib/devices";
import { seqCte, decorate } from "@/lib/punch";
import { dailyReport, ymd } from "@/lib/reports";
import { workforceSignals } from "@/lib/workforce";

export const dynamic = "force-dynamic";

export const GET = api(async () => {
  const db = getDb();
  const today = ymd(new Date());
  const devices = listDevices();
  const daily = dailyReport({ from: today, to: today });
  const count = (fn) => daily.filter(fn).length;
  // number punches per employee-day only over the days the latest 15 punches cover
  const oldest = db.prepare(`SELECT MIN(substr(punch_time,1,10)) d FROM
    (SELECT punch_time FROM attendance_logs ORDER BY punch_time DESC, id DESC LIMIT 15)`).get().d;
  const cte = seqCte(oldest, null);
  const recent = db.prepare(`${cte.sql}
    SELECT l.*, e.name AS employee_name, d.name AS device_name
    FROM lseq l
    LEFT JOIN employees e ON e.enroll_no = l.enroll_no
    LEFT JOIN devices d ON d.id = l.device_id
    ORDER BY l.punch_time DESC, l.id DESC LIMIT 15`).all(...cte.args).map(decorate);

  // last 7 days present counts
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const day = ymd(d);
    const r = db.prepare("SELECT COUNT(DISTINCT enroll_no) c FROM attendance_logs WHERE punch_time BETWEEN ? AND ?")
      .get(`${day} 00:00:00`, `${day} 23:59:59`);
    week.push({ date: day, present: r.c });
  }

  // month-to-date signals through yesterday (today is still in progress); first of the month falls back to last month
  const y = new Date(); y.setDate(y.getDate() - 1);
  const sigTo = ymd(y);
  const sigFrom = sigTo.slice(0, 8) + "01";
  const signals = { from: sigFrom, to: sigTo, ...workforceSignals(dailyReport({ from: sigFrom, to: sigTo }), { top: 5, minDays: 3 }) };

  return {
    ok: true,
    today,
    signals,
    stats: {
      devices: devices.length,
      online: devices.filter((d) => d.status === "online").length,
      employees: db.prepare("SELECT COUNT(*) c FROM employees WHERE active=1").get().c,
      present: count((r) => ["Present", "Half Day", "Missing Out"].includes(r.status)),
      absent: count((r) => r.status === "Absent"),
      late: count((r) => r.late_minutes > 0),
      punchesToday: db.prepare("SELECT COUNT(*) c FROM attendance_logs WHERE punch_time >= ?").get(`${today} 00:00:00`).c,
    },
    devices: devices.map((d) => ({ id: d.id, name: d.name, mode: d.mode, status: d.status, last_sync: d.last_sync, last_seen: d.last_seen, ip: d.ip, location: d.location })),
    recent,
    week,
  };
});
