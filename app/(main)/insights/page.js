"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch, today, setQuery, initials } from "@/components/ui";
import { TrendChart, ArrivalChart, Heatmap, BarList, Sparkline } from "@/components/charts";
import { avatarColor } from "@/components/Topbar";
import Icon from "@/components/icons";
import SignalPanels from "@/components/SignalPanels";

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const PRESETS = {
  "7d": { label: "7 days", range: () => [shift(-6), today()] },
  "30d": { label: "30 days", range: () => [shift(-29), today()] },
  month: { label: "This month", range: () => [today().slice(0, 8) + "01", today()] },
  last: { label: "Last month", range: () => { const d = new Date(); const s = new Date(d.getFullYear(), d.getMonth() - 1, 1); const e = new Date(d.getFullYear(), d.getMonth(), 0); return [ymd(s), ymd(e)]; } },
  "90d": { label: "90 days", range: () => [shift(-89), today()] },
};
const PLURAL = { branch: "branches", department: "departments", location: "locations", category: "categories" };
const DIMS = [["branch", "Branch"], ["department", "Department"], ["location", "Location"], ["category", "Category"]];
const hm = (mins) => (mins === null || mins === undefined ? "–" : `${Math.floor(mins / 60)}h ${pad(Math.round(mins % 60))}m`);

export default function InsightsPage() {
  const [f, setF] = useState(null);
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // filters live in the URL so a view can be bookmarked or shared
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const preset = p.get("preset") || (p.get("from") ? "custom" : "30d");
    const [from, to] = preset === "custom" ? [p.get("from"), p.get("to") || today()] : PRESETS[preset].range();
    setF({ preset, from, to, groupBy: p.get("groupBy") || "department", branch: p.get("branch") || "", department: p.get("department") || "", location: p.get("location") || "", category: p.get("category") || "" });
  }, []);

  useEffect(() => {
    if (!f) return;
    const { preset, ...rest } = f;
    setQuery(preset === "custom" ? { ...rest } : { preset, groupBy: f.groupBy, branch: f.branch, department: f.department, location: f.location, category: f.category });
    let alive = true;
    setLoading(true);
    apiFetch(`/api/insights?${new URLSearchParams(rest)}`).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (r.ok) { setD(r); setError(""); } else setError(r.error);
    });
    return () => { alive = false; };
  }, [f]);

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const usePreset = (k) => { const [from, to] = PRESETS[k].range(); set({ preset: k, from, to }); };
  const activeFilters = f ? DIMS.filter(([k]) => f[k]).length : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Insights</h1>
          <p>How your workforce is showing up{d ? ` · ${d.headcount} employees · ${fmtRange(d.range.from, d.range.effTo)}` : ""}{d?.range.excludesToday && <> · today is on the <Link href="/">live dashboard</Link></>}</p>
        </div>
        {f && (
          <div className="row">
            <div className="seg">
              {Object.entries(PRESETS).map(([k, p]) => (
                <button key={k} className={f.preset === k ? "on" : ""} onClick={() => usePreset(k)}>{p.label}</button>
              ))}
            </div>
            <input type="date" value={f.from} max={f.to} onChange={(e) => set({ preset: "custom", from: e.target.value })} aria-label="From" />
            <input type="date" value={f.to} min={f.from} onChange={(e) => set({ preset: "custom", to: e.target.value })} aria-label="To" />
          </div>
        )}
      </div>

      {f && (
        <div className="insight-bar">
          <Icon name="filter" size={16} style={{ color: "var(--muted)" }} />
          {DIMS.map(([k, label]) => (
            <select key={k} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} aria-label={label}>
              <option value="">All {PLURAL[k]}</option>
              {(d?.options?.[k] || []).map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ))}
          {activeFilters > 0 && <button className="btn sm ghost" onClick={() => set({ branch: "", department: "", location: "", category: "" })}>Clear filters</button>}
          <div style={{ flex: 1 }} />
          {loading && d && <span className="muted small">Updating…</span>}
        </div>
      )}

      {error && <div className="card" style={{ color: "var(--red)" }}>{error}</div>}
      {!d && !error && <Skeleton />}
      {d && <Body d={d} f={f} set={set} />}
    </>
  );
}

function Body({ d, f, set }) {
  const c = d.kpis.current;
  const p = d.kpis.previous;
  const rates = d.trend.filter((t) => t.dayType === "work").map((t) => t.rate);
  const workTrend = d.trend.filter((t) => t.dayType === "work");
  const findings = useMemo(() => buildFindings(d), [d]);
  const [tab, setTab] = useState("absent");
  const totalVerify = d.verification.reduce((a, v) => a + v.count, 0);

  return (
    <>
      <div className="kpis">
        <Kpi label="Attendance rate" value={c.attendanceRate} unit="%" prev={p.attendanceRate} higherIsGood spark={rates}
          hint={`${c.attended} of ${c.expected} working employee-days`} />
        <Kpi label="Punctuality" value={c.punctuality} unit="%" prev={p.punctuality} higherIsGood
          spark={workTrend.map((t) => (t.present ? 100 - (t.late / t.present) * 100 : null))} hint={`${c.late} late arrivals`} />
        <Kpi label="Avg. working hours" value={c.avgWorkMinutes} format={hm} prev={p.avgWorkMinutes} higherIsGood hint="per completed day" />
        <Kpi label="Avg. arrival" value={c.avgIn || "–"} raw prevText={p.avgIn} hint={d.commonShiftStart ? `Most shifts start ${d.commonShiftStart}` : ""} />
        <Kpi label="Absent days" value={c.absent} prev={p.absent} spark={workTrend.map((t) => t.absent)} sparkColor="var(--series-2)" hint={c.leaveDays ? `excl. ${c.leaveDays} approved leave day${c.leaveDays === 1 ? "" : "s"}` : `${c.missingOut} missed punch-outs`} />
        <Kpi label="Overtime" value={c.overtimeMinutes} format={(m) => `${Math.round(m / 60)}`} unit=" h" prev={p.overtimeMinutes} neutral hint={c.offDayWork ? `${c.offDayWork} days worked on holidays/offs` : "beyond shift end"} />
      </div>

      {findings.length > 0 && (
        <div className="callouts">
          {findings.map((x, i) => (
            <div className="callout" key={i}>
              <span className="ic" style={{ background: `var(--${x.tone}-soft)`, color: `var(--${x.tone})` }}><Icon name={x.icon} size={17} /></span>
              <div><b>{x.title}</b><p>{x.text}</p></div>
            </div>
          ))}
        </div>
      )}

      <div className="grid two" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head">
            <div><h2>Daily attendance</h2><p>Share of scheduled employees who punched in. Shaded days are weekly offs or holidays.</p></div>
            <div className="legend"><span><i style={{ background: "var(--series-1)" }} />Attendance %</span><span><i className="dash" style={{ borderColor: "var(--series-2)" }} />Late %</span></div>
          </div>
          {d.trend.length ? <TrendChart data={d.trend} height={280} /> : <Empty text="No days in this range yet" />}
        </div>
        <div className="card">
          <div className="card-head"><div><h2>How people verify</h2><p>{totalVerify.toLocaleString()} punches in range</p></div></div>
          {totalVerify ? (
            <BarList items={d.verification.map((v) => ({ label: v.method, value: Math.round((v.count / totalVerify) * 1000) / 10 }))}
              max={100} format={(v) => `${v}%`} sub={(it) => `${d.verification.find((v) => v.method === it.label).count.toLocaleString()} punches`} />
          ) : <Empty text="No punches in range" />}
          <div className="sep-line" />
          <h3 style={{ marginBottom: 10 }}>Devices</h3>
          {d.devices.length === 0 && <p className="muted small">No devices added. <Link href="/devices">Add one</Link></p>}
          {d.devices.map((dv) => (
            <div key={dv.id} className="list-row">
              <span className={`dot ${dv.status}`} />
              <div className="grow"><b>{dv.name}</b><span>{dv.brand === "zkteco" ? "ZKTeco" : "Biomax"} · {dv.mode} · {dv.location || "no location"}</span></div>
              <span className="tnum" style={{ fontWeight: 600 }}>{dv.punches.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid cols-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head">
            <div><h2>By {f.groupBy}</h2><p>Attendance rate, punctuality and average hours</p></div>
            <select value={f.groupBy} onChange={(e) => set({ groupBy: e.target.value })} aria-label="Group by">
              {DIMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div className="table-wrap" style={{ border: 0 }}>
            <table>
              <thead><tr><th>{DIMS.find(([k]) => k === f.groupBy)[1]}</th><th className="num">Staff</th><th style={{ width: "34%" }}>Attendance</th><th className="num">On time</th><th className="num">Avg hrs</th></tr></thead>
              <tbody>
                {d.breakdown.length === 0 && <tr><td colSpan={5} className="empty">No data</td></tr>}
                {d.breakdown.map((g) => (
                  <tr key={g.name} style={{ cursor: g.name !== "Unassigned" ? "pointer" : "default" }}
                    onClick={() => g.name !== "Unassigned" && set({ [f.groupBy]: g.name })} title={g.name !== "Unassigned" ? `Filter to ${g.name}` : ""}>
                    <td style={{ fontWeight: 500 }}>{g.name}</td>
                    <td className="num">{g.employees}</td>
                    <td>
                      <div className="row" style={{ flexWrap: "nowrap", gap: 10 }}>
                        <div className="barlist-track" style={{ flex: 1 }}><div className="barlist-fill" style={{ width: `${g.rate || 0}%`, background: "var(--series-1)" }} /></div>
                        <span className="tnum" style={{ width: 44, textAlign: "right", fontWeight: 600 }}>{g.rate === null ? "–" : `${g.rate}%`}</span>
                      </div>
                    </td>
                    <td className="num">{g.punctuality === null ? "–" : `${g.punctuality}%`}</td>
                    <td className="num">{g.avgWork || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div><h2>Arrival times</h2><p>First punch of each day, 15-minute buckets</p></div>
            <div className="legend"><span><i style={{ background: "var(--series-1)" }} />On time</span><span><i style={{ background: "var(--series-2)" }} />Late</span></div>
          </div>
          <ArrivalChart data={d.arrivals} shiftStart={d.commonShiftStart} />
          {(d.arrivalsOutside.earlier > 0 || d.arrivalsOutside.later > 0) && (
            <p className="muted small" style={{ margin: "8px 0 0" }}>Not shown: {d.arrivalsOutside.earlier} before 06:00, {d.arrivalsOutside.later} after 12:00.</p>
          )}
        </div>
      </div>

      <div className="section-head" style={{ marginBottom: 12 }}>
        <div><h2 style={{ margin: 0 }}>Punctuality &amp; extra hours</h2><p>Measured against each person's shift for the day (roster first, then default shift)</p></div>
      </div>
      <SignalPanels signals={d.signals} />

      <div className="grid cols-2">
        <div className="card">
          <div className="card-head"><div><h2>When punches happen</h2><p>Punches by weekday and hour — spot rush hours at the gate</p></div></div>
          <Heatmap data={d.heatmap} />
        </div>
        <div className="card">
          <div className="card-head" style={{ marginBottom: 6 }}><div><h2>Attendance watchlist</h2><p>Absences and spotless records · click a name to open the employee</p></div></div>
          <div className="tabs" style={{ marginBottom: 6 }}>
            {[["absent", "Most absent"], ["streaks", `Absence streaks (${d.lists.streaks.length})`], ["perfect", "Perfect record"]].map(([k, l]) => (
              <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <PeopleList tab={tab} lists={d.lists} />
        </div>
      </div>
    </>
  );
}

function PeopleList({ tab, lists }) {
  const items = lists[tab] || [];
  const metric = {
    late: (x) => [`${x.late} days`, `avg ${x.avgLate} late`],
    absent: (x) => [`${x.absent} days`, `${x.rate ?? 0}% attendance`],
    streaks: (x) => [`${x.currentAbsentStreak} days`, "absent in a row, still out"],
    overtime: (x) => [x.ot, "overtime"],
    perfect: (x) => [`${x.expected} days`, "no absence or late"],
  }[tab];
  if (!items.length) return <Empty text={tab === "perfect" ? "Nobody has a perfect record in this range" : "Nobody to flag — nice"} />;
  return (
    <div>
      {items.map((x) => {
        const [main, sub] = metric(x);
        return (
          <Link key={x.id} href={`/employees?open=${x.id}`} className="list-row" style={{ color: "inherit" }}>
            <span className="avatar" style={{ background: avatarColor(x.name) }}>{initials(x.name)}</span>
            <div className="grow"><b>{x.name}</b><span>{x.enroll_no} · {x.department || "No department"}{x.branch ? ` · ${x.branch}` : ""}</span></div>
            <div style={{ textAlign: "right" }}><b className="tnum">{main}</b><div className="muted small">{sub}</div></div>
          </Link>
        );
      })}
    </div>
  );
}

function Kpi({ label, value, unit = "", prev, prevText, format = (v) => v, higherIsGood, neutral, raw, spark, sparkColor, hint }) {
  let delta = null;
  if (!raw && value !== null && value !== undefined && prev !== null && prev !== undefined) {
    const diff = value - prev;
    const shown = format === hm ? hm(Math.abs(diff)) : unit === "%" ? `${Math.abs(Math.round(diff * 10) / 10)} pts` : `${format(Math.abs(Math.round(diff * 10) / 10))}${unit}`;
    const tone = Math.abs(diff) < 0.05 || neutral ? "flat" : (diff > 0) === !!higherIsGood ? "good" : "bad";
    delta = { tone, up: diff > 0, zero: Math.abs(diff) < 0.05, shown };
  }
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="kpi-mid">
        <div className="value">{value === null || value === undefined ? "–" : raw ? value : format(value)}{value !== null && value !== undefined && !raw && unit && <small>{unit}</small>}</div>
        {spark && <Sparkline values={spark} color={sparkColor} width={72} />}
      </div>
      <div className="foot">
        {delta && (delta.zero ? <span className="delta flat">No change</span>
          : <span className={`delta ${delta.tone}`}><Icon name={delta.up ? "arrowUp" : "arrowDown"} size={12} />{delta.shown}</span>)}
        {delta && <span>vs prev.</span>}
        {prevText !== undefined && <span>Prev. {prevText || "–"}</span>}
      </div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}

// Plain-language findings generated from the numbers.
function buildFindings(d) {
  const out = [];
  const c = d.kpis.current, p = d.kpis.previous;
  if (c.attendanceRate !== null && p.attendanceRate !== null && Math.abs(c.attendanceRate - p.attendanceRate) >= 1) {
    const up = c.attendanceRate > p.attendanceRate;
    out.push({ tone: up ? "green" : "red", icon: up ? "arrowUp" : "arrowDown", title: `Attendance ${up ? "up" : "down"} ${Math.abs(Math.round((c.attendanceRate - p.attendanceRate) * 10) / 10)} points`,
      text: `${c.attendanceRate}% this period against ${p.attendanceRate}% in the ${d.range.days} days before.` });
  }
  const work = d.trend.filter((t) => t.dayType === "work" && t.rate !== null);
  if (work.length > 3) {
    const worst = work.reduce((a, b) => (b.rate < a.rate ? b : a));
    out.push({ tone: "amber", icon: "calendar", title: `Lowest day: ${fmtDay(worst.date)}`, text: `${worst.rate}% attendance, ${worst.absent} absent and ${worst.late} late.` });
  }
  const groups = d.breakdown.filter((g) => g.punctuality !== null && g.employees >= 3);
  if (groups.length > 1) {
    const w = groups.reduce((a, b) => (b.punctuality < a.punctuality ? b : a));
    out.push({ tone: "violet", icon: "clock", title: `${w.name} is least punctual`, text: `${w.punctuality}% on time, against ${d.kpis.current.punctuality}% overall.` });
  }
  if (d.lists.streaks.length) {
    out.push({ tone: "red", icon: "alert", title: `${d.lists.streaks.length} ${d.lists.streaks.length > 1 ? "people" : "person"} on an absence streak`, text: `${d.lists.streaks.slice(0, 2).map((x) => x.name).join(" and ")}${d.lists.streaks.length > 2 ? " and others" : ""} ${d.lists.streaks.length > 1 ? "have" : "has"} been absent 2+ working days in a row.` });
  }
  const off = d.devices.filter((x) => x.status === "offline");
  if (off.length) out.push({ tone: "red", icon: "devices", title: `${off.length} device${off.length > 1 ? "s" : ""} offline`, text: `${off.map((x) => x.name).join(", ")} — punches there are not reaching the server.` });
  if (d.noPunch) out.push({ tone: "amber", icon: "fingerprint", title: `${d.noPunch} with no punches at all`, text: "Active employees who never punched in this range — check enrollment or mark them inactive." });
  return out.slice(0, 4);
}

const fmtDay = (s) => new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const fmtRange = (a, b) => `${new Date(`${a}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${new Date(`${b}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;

function Empty({ text }) {
  return <div className="empty" style={{ padding: 28 }}>{text}</div>;
}

function Skeleton() {
  return (
    <>
      <div className="kpis">{Array.from({ length: 6 }, (_, i) => <div key={i} className="card"><div className="skeleton" style={{ height: 78 }} /></div>)}</div>
      <div className="grid two"><div className="card"><div className="skeleton" style={{ height: 260 }} /></div><div className="card"><div className="skeleton" style={{ height: 260 }} /></div></div>
    </>
  );
}
