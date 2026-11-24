"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, PunchType } from "@/components/ui";
import SignalPanels from "@/components/SignalPanels";

export default function Dashboard() {
  const [d, setD] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await apiFetch("/api/dashboard");
      if (alive && r.ok) setD(r);
    };
    load();
    const t = setInterval(load, 10000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!d) return <div className="muted">Loading dashboard…</div>;
  const s = d.stats;
  const maxWeek = Math.max(1, ...d.week.map((w) => w.present));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p>Today, {d.today} · refreshes every 10 seconds</p>
        </div>
        <Link className="btn" href="/reports">Open today’s report</Link>
      </div>

      <div className="grid stats">
        <Stat label="Employees" value={s.employees} />
        <Stat label="Present today" value={s.present} color="var(--green)" />
        <Stat label="Absent today" value={s.absent} color="var(--red)" />
        <Stat label="Late today" value={s.late} color="var(--amber)" />
        <Stat label="Punches today" value={s.punchesToday} />
        <Stat label="Devices online" value={`${s.online} / ${s.devices}`} />
      </div>

      {d.signals && (
        <>
          <div className="section-head" style={{ marginBottom: 12 }}>
            <div><h2 style={{ margin: 0 }}>This month so far</h2><p>{fmtD(d.signals.from)} – {fmtD(d.signals.to)} · on-time {d.signals.summary.onTimeRate ?? "–"}% · {d.signals.summary.lateDays} late arrivals · {d.signals.summary.extraTotal} extra hours</p></div>
            <Link className="btn sm" href="/insights?preset=month">Full insights</Link>
          </div>
          <SignalPanels signals={d.signals} compact />
        </>
      )}

      <div className="grid two">
        <div className="card">
          <h2>Recent punches</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Enroll</th><th>Employee</th><th>Punch type</th><th>Verified by</th><th>Device</th></tr></thead>
              <tbody>
                {d.recent.length === 0 && <tr><td colSpan={6} className="empty">No punches yet. Add a device and sync it.</td></tr>}
                {d.recent.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.punch_time}</td>
                    <td>{r.enroll_no}</td>
                    <td>{r.employee_name || <span className="muted">Unknown</span>}</td>
                    <td><PunchType t={r.punch_type} /></td>
                    <td>{r.verify || <span className="muted">{r.source}</span>}</td>
                    <td>{r.device_name || <span className="muted">{r.source === "manual" ? "Manual" : "-"}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid" style={{ alignContent: "start" }}>
          <div className="card">
            <h2>Devices</h2>
            {d.devices.length === 0 && <p className="muted">No devices yet. <Link href="/devices">Add one</Link>.</p>}
            {d.devices.map((dv) => (
              <div key={dv.id} className="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
                <span><span className={`dot ${dv.status}`} />{dv.name}</span>
                <span className="muted small">{dv.mode === "push" ? "push" : dv.ip}</span>
              </div>
            ))}
          </div>
          <div className="card">
            <h2>Attendance – last 7 days</h2>
            <div className="bars">
              {d.week.map((w) => (
                <div className="bar" key={w.date}>
                  <b>{w.present}</b>
                  <div className="fill" style={{ height: `${(w.present / maxWeek) * 100}%` }} />
                  <span>{w.date.slice(5)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, color }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

const fmtD = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
