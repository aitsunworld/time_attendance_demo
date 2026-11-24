"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch, today, setQuery, initials } from "@/components/ui";
import { MetricTrend } from "@/components/charts";
import { avatarColor } from "@/components/Topbar";
import Icon from "@/components/icons";

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const back = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const PRESETS = {
  "30d": { label: "30 days", range: () => [back(30), back(1)] },
  month: { label: "This month", range: () => [today().slice(0, 8) + "01", back(1)] },
  last: { label: "Last month", range: () => { const d = new Date(); return [ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), ymd(new Date(d.getFullYear(), d.getMonth(), 0))]; } },
  "90d": { label: "Quarter", range: () => [back(90), back(1)] },
};
const DIMS = [["branch", "branches"], ["department", "departments"], ["location", "locations"], ["category", "categories"]];
const METRICS = [
  { key: "punctuality", label: "Punctuality", kind: "line", max: 100, color: "var(--series-1)", format: (v) => `${v}%` },
  { key: "attendance", label: "Attendance", kind: "line", max: 100, color: "var(--series-3)", format: (v) => `${v}%` },
  { key: "late", label: "Late arrivals", kind: "bar", color: "var(--series-2)" },
  { key: "extraHours", label: "Extra hours", kind: "bar", color: "var(--series-4)", format: (v) => `${v}h` },
  { key: "onLeave", label: "On leave", kind: "bar", color: "var(--series-1)" },
  { key: "absent", label: "Absent", kind: "bar", color: "var(--series-2)" },
];
const BOARDS = {
  late: { label: "Repeatedly late", icon: "clock", tone: "red", filter: (x) => x.lateDays >= 2,
    sorts: [["lateDays", "Late days"], ["lateMinutes", "Total late"], ["avgLate", "Avg late"]], empty: "Nobody was late more than once in this period." },
  extra: { label: "Overtime leaders", icon: "insights", tone: "amber", filter: (x) => x.totalExtra >= 30,
    sorts: [["totalExtra", "Extra hours"], ["utilisation", "% of scheduled"], ["offDayMinutes", "Off-day work"]], empty: "No extra hours in this period." },
  punctual: { label: "Most punctual", icon: "check", tone: "green", filter: (x, min) => x.workedDays >= min,
    sorts: [["onTimeRate", "On-time %"], ["bestStreak", "Best streak"], ["onTimeDays", "On-time days"]], empty: "Not enough worked days to rank anyone yet." },
  watch: { label: "Leave & regularization", icon: "calendar", tone: "violet",
    filter: (x) => x.pendingLeave || x.pendingReg || x.regInPeriod || x.leaveDays || x.docsExpired || x.docsExpiring,
    sorts: [["pendingTotal", "Pending"], ["leaveDays", "Leave days"], ["regInPeriod", "Regularizations"], ["docsTotal", "Document alerts"]], empty: "No pending requests, leave or document alerts." },
};
const EXC_TONE = { Absent: "red", Late: "amber", "Early out": "amber", "Missed punch-out": "violet", "Off-day work": "blue", "Extra hours": "blue", Leave: "green" };
const CODE_TITLE = { P: "Present", HD: "Half day", MO: "Missed punch-out", A: "Absent", L: "Leave", HL: "Half leave", WO: "Off day", H: "Holiday", OP: "Worked on off day", "-": "Not applicable" };

export default function HrAnalytics() {
  const [f, setF] = useState(null);
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const preset = p.get("preset") || (p.get("from") ? "custom" : "30d");
    const [from, to] = preset === "custom" ? [p.get("from"), p.get("to") || back(1)] : PRESETS[preset].range();
    setF({ preset, from, to, branch: p.get("branch") || "", department: p.get("department") || "", location: p.get("location") || "",
      category: p.get("category") || "", shiftId: p.get("shiftId") || "", groupBy: p.get("groupBy") || "department" });
  }, []);

  const qs = useMemo(() => {
    if (!f) return "";
    const { preset, ...rest } = f;
    return new URLSearchParams(Object.fromEntries(Object.entries(rest).filter(([, v]) => v))).toString();
  }, [f]);

  useEffect(() => {
    if (!f) return;
    setQuery(f.preset === "custom" ? Object.fromEntries(Object.entries(f).filter(([k]) => k !== "preset")) : { ...f, from: "", to: "" });
    let alive = true;
    setLoading(true);
    apiFetch(`/api/hr-analytics?${qs}`).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (r.ok) { setD(r); setError(""); } else setError(r.error || "Could not load analytics");
    });
    return () => { alive = false; };
  }, [qs, f]);

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const usePreset = (k) => { const [from, to] = PRESETS[k].range(); set({ preset: k, from, to }); };
  const filtersOn = f && (f.branch || f.department || f.location || f.category || f.shiftId);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>HR analytics</h1>
          <p>Punctuality, overtime, leave and exceptions for HR and leadership{d ? ` · ${fmtRange(d.range.from, d.range.to)}` : ""}</p>
        </div>
        {d && <a className="btn" href={`/api/hr-analytics?${qs}&format=csv`}><Icon name="download" size={16} />Export people CSV</a>}
      </div>

      {f && (
        <div className="insight-bar">
          <div className="seg">{Object.entries(PRESETS).map(([k, p]) => <button key={k} className={f.preset === k ? "on" : ""} onClick={() => usePreset(k)}>{p.label}</button>)}</div>
          <input type="date" value={f.from} max={f.to} onChange={(e) => set({ preset: "custom", from: e.target.value })} aria-label="From" />
          <input type="date" value={f.to} min={f.from} max={back(0)} onChange={(e) => set({ preset: "custom", to: e.target.value })} aria-label="To" />
          {DIMS.map(([k, plural]) => (
            <select key={k} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} aria-label={k} className={f[k] ? "on" : ""}>
              <option value="">All {plural}</option>{(d?.options?.[k] || []).map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
          <select value={f.shiftId} onChange={(e) => set({ shiftId: e.target.value })} aria-label="Shift" className={f.shiftId ? "on" : ""}>
            <option value="">All shifts</option>{(d?.options?.shifts || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time}–{s.end_time})</option>)}
          </select>
          {filtersOn && <button className="btn sm ghost" onClick={() => set({ branch: "", department: "", location: "", category: "", shiftId: "" })}><Icon name="x" size={14} />Clear</button>}
          {loading && d && <span className="spinner" />}
        </div>
      )}

      {error && <div className="card state-card error"><Icon name="alert" size={22} /><div><b>Couldn't load HR analytics</b><p>{error}</p></div></div>}
      {!d && !error && <div className="kpis">{Array.from({ length: 8 }, (_, i) => <div key={i} className="card"><div className="skeleton" style={{ height: 70 }} /></div>)}</div>}
      {d && <Body d={d} f={f} set={set} qs={qs} />}
    </>
  );
}

function Body({ d, f, set, qs }) {
  const k = d.kpis;
  const [metric, setMetric] = useState(METRICS[0]);
  const empty = d.people.length === 0;
  return (
    <>
      <div className="kpis hr-kpis">
        <Kpi label="Punctuality" v={k.punctuality.cur} p={k.punctuality.prev} unit="%" good="up" hint="on-time arrivals on shift days" />
        <Kpi label="Attendance" v={k.attendance.cur} p={k.attendance.prev} unit="%" good="up" hint="scheduled days attended" />
        <Kpi label="Repeatedly late" v={k.repeatLate.cur} p={k.repeatLate.prev} good="down" hint="employees late 2+ times" />
        <Kpi label="Extra hours" v={k.extraHours.cur} p={k.extraHours.prev} unit="h" good="flat" hint="beyond scheduled shifts" />
        <Kpi label="Worked vs scheduled" v={k.utilisation.cur} p={k.utilisation.prev} unit="%" good="flat" hint="hours on completed days" />
        <Kpi label="Leave days taken" v={k.leaveDays.cur} p={k.leaveDays.prev} good="flat" hint="approved leave on working days" />
        <Kpi label="Leave requests" v={k.leaveRequests.cur} p={k.leaveRequests.prev} good="flat" hint={`${k.leaveRequests.pending} still pending`} link="/leave" />
        <Kpi label="Regularizations" v={k.regularizations.cur} p={k.regularizations.prev} good="down" hint={`${k.regularizations.pending} still pending`} link="/regularization" />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div><h2>Trend</h2><p>Daily {metric.label.toLowerCase()} · shaded days are weekly offs or holidays · compared period {fmtRange(d.range.prevFrom, d.range.prevTo)}</p></div>
          <div className="pills">{METRICS.map((m) => <button key={m.key} className={`pill${metric.key === m.key ? " on" : ""}`} onClick={() => setMetric(m)}>{m.label}</button>)}</div>
        </div>
        {d.trend.length ? <MetricTrend data={d.trend} metric={metric} /> : <div className="empty">No days in range</div>}
      </div>

      {empty ? (
        <div className="card state-card"><Icon name="users" size={22} /><div><b>No employees match these filters</b><p>Try another branch, department or shift.</p></div>
          <button className="btn" onClick={() => set({ branch: "", department: "", location: "", category: "", shiftId: "" })}>Clear filters</button></div>
      ) : (
        <>
          <Leaderboards people={d.people} minDays={d.summary.minDays} noShiftDays={d.summary.noShiftDays} />
          <Breakdown d={d} f={f} set={set} />
          <Exceptions d={d} qs={qs} />
        </>
      )}
    </>
  );
}

function Kpi({ label, v, p, unit = "", good, hint, link }) {
  const has = v !== null && v !== undefined && p !== null && p !== undefined;
  const diff = has ? Math.round((v - p) * 10) / 10 : 0;
  const tone = !has || diff === 0 || good === "flat" ? "flat" : (diff > 0) === (good === "up") ? "good" : "bad";
  const body = (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{v === null || v === undefined ? "–" : v.toLocaleString()}{v !== null && v !== undefined && unit && <small>{unit}</small>}</div>
      <div className="foot">
        {has ? (diff === 0 ? <span className="delta flat">No change</span>
          : <span className={`delta ${tone}`}><Icon name={diff > 0 ? "arrowUp" : "arrowDown"} size={12} />{Math.abs(diff).toLocaleString()}{unit === "%" ? " pts" : unit}</span>) : <span className="delta flat">–</span>}
        <span>vs prev.</span>
      </div>
      <div className="kpi-hint">{hint}</div>
    </div>
  );
  return link ? <Link href={link} style={{ color: "inherit" }}>{body}</Link> : body;
}

/* ---------------- Leaderboards ---------------- */

function Leaderboards({ people, minDays, noShiftDays }) {
  const [board, setBoard] = useState("late");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({});
  const [limit, setLimit] = useState(15);
  const cfg = BOARDS[board];
  const sortKey = sort[board] || cfg.sorts[0][0];
  const enriched = useMemo(() => people.map((x) => ({ ...x, pendingTotal: x.pendingLeave + x.pendingReg, docsTotal: x.docsExpired + x.docsExpiring })), [people]);
  const counts = Object.fromEntries(Object.entries(BOARDS).map(([key, b]) => [key, enriched.filter((x) => b.filter(x, minDays)).length]));
  const list = enriched.filter((x) => cfg.filter(x, minDays))
    .filter((x) => !q || `${x.name} ${x.enroll_no} ${x.department || ""} ${x.branch || ""}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1) || a.name.localeCompare(b.name));
  useEffect(() => setLimit(15), [board, q, sortKey]);

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head" style={{ flexWrap: "wrap" }}>
        <div><h2>Leaderboards</h2><p>Measured against each person's shift for the day. Holidays, weekly offs and approved leave are excluded from lateness.</p></div>
        <div className="input-icon"><Icon name="search" size={15} /><input placeholder="Search employee, code, department" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} aria-label="Search leaderboard" /></div>
      </div>
      <div className="pills" style={{ marginBottom: 12 }}>
        {Object.entries(BOARDS).map(([key, b]) => (
          <button key={key} className={`pill big${board === key ? " on" : ""}`} onClick={() => setBoard(key)}>
            <Icon name={b.icon} size={14} />{b.label}<span className="pill-n">{counts[key]}</span>
          </button>
        ))}
      </div>
      <div className="row" style={{ gap: 6, marginBottom: 10 }}>
        <span className="muted small">Sort by</span>
        {cfg.sorts.map(([key, l]) => <button key={key} className={`chip${sortKey === key ? " on" : ""}`} onClick={() => setSort({ ...sort, [board]: key })}>{l}</button>)}
        {board === "punctual" && <span className="muted small" style={{ marginLeft: 6 }}>min. {minDays} worked shift days{noShiftDays ? ` · ${noShiftDays} day(s) without a shift not rated` : ""}</span>}
      </div>
      {list.length === 0 ? <div className="empty">{q ? `No one matches “${q}”.` : cfg.empty}</div> : (
        <div className="table-wrap" style={{ border: 0 }}>
          <table className="board">
            <thead>
              {board === "late" && <tr><th>#</th><th>Employee</th><th>Shift</th><th className="num">Late days</th><th className="num">Of shift days</th><th className="num">Total late</th><th className="num">Avg / late day</th><th className="num">Worst</th></tr>}
              {board === "extra" && <tr><th>#</th><th>Employee</th><th>Shift</th><th className="num">Extra hours</th><th className="num">Worked</th><th className="num">Scheduled</th><th style={{ width: "22%" }}>Worked vs scheduled</th><th className="num">Off-day shifts</th></tr>}
              {board === "punctual" && <tr><th>#</th><th>Employee</th><th>Shift</th><th style={{ width: "24%" }}>On-time rate</th><th className="num">On-time days</th><th className="num">Best streak</th><th className="num">Current streak</th></tr>}
              {board === "watch" && <tr><th>#</th><th>Employee</th><th className="num">Pending leave</th><th className="num">Leave days</th><th className="num">Regularizations</th><th className="num">Pending reg.</th><th>Documents</th></tr>}
            </thead>
            <tbody>
              {list.slice(0, limit).map((x, i) => (
                <tr key={x.id}>
                  <td className="rank">{i + 1}</td>
                  <td><Person x={x} /></td>
                  {board !== "watch" && <td className="muted">{x.shift}</td>}
                  {board === "late" && <>
                    <td className="num"><b>{x.lateDays}</b></td>
                    <td className="num muted">{x.workedDays} <span className="small">({x.lateRate}%)</span></td>
                    <td className="num">{x.lateTotal}</td><td className="num">{x.avgLateHm}</td><td className="num muted">{x.maxLateHm}</td>
                  </>}
                  {board === "extra" && <>
                    <td className="num"><b>{x.extra}</b></td><td className="num">{x.worked}</td><td className="num muted">{x.expected}</td>
                    <td><Bar v={x.utilisation} max={130} tone="amber" label={x.utilisation === null ? "–" : `${x.utilisation}%`} /></td>
                    <td className="num">{x.offDays || <span className="muted">0</span>}</td>
                  </>}
                  {board === "punctual" && <>
                    <td><Bar v={x.onTimeRate} max={100} tone="green" label={`${x.onTimeRate}%`} /></td>
                    <td className="num">{x.onTimeDays}/{x.workedDays}</td><td className="num"><b>{x.bestStreak}</b></td><td className="num">{x.currentStreak}</td>
                  </>}
                  {board === "watch" && <>
                    <td className="num">{x.pendingLeave ? <Link className="badge amber" href="/leave">{x.pendingLeave}</Link> : <span className="muted">0</span>}</td>
                    <td className="num">{x.leaveDays || <span className="muted">0</span>}</td>
                    <td className="num">{x.regInPeriod || <span className="muted">0</span>}</td>
                    <td className="num">{x.pendingReg ? <Link className="badge amber" href="/regularization">{x.pendingReg}</Link> : <span className="muted">0</span>}</td>
                    <td>{x.docsExpired ? <span className="badge red">{x.docsExpired} expired</span> : null} {x.docsExpiring ? <span className="badge amber">{x.docsExpiring} expiring ≤30d</span> : null}{!x.docsExpired && !x.docsExpiring && <span className="muted">—</span>}</td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > limit && <div className="row" style={{ justifyContent: "center", marginTop: 10 }}><button className="btn sm" onClick={() => setLimit(limit + 25)}>Show more ({list.length - limit} left)</button></div>}
    </div>
  );
}

function Person({ x }) {
  return (
    <Link href={`/employees?open=${x.id}`} className="person" style={{ color: "inherit" }}>
      <span className="avatar" style={{ width: 30, height: 30, fontSize: 11, background: avatarColor(x.name) }}>{initials(x.name)}</span>
      <div><b>{x.name}</b><span>#{x.enroll_no} · {x.department || "No department"}</span></div>
    </Link>
  );
}

function Bar({ v, max, tone, label }) {
  return (
    <div className="row" style={{ flexWrap: "nowrap", gap: 8 }}>
      <div className="barlist-track" style={{ flex: 1 }}><div className="barlist-fill" style={{ width: `${Math.min(100, ((v || 0) / max) * 100)}%`, background: `var(--${tone})` }} /></div>
      <span className="tnum" style={{ width: 52, textAlign: "right", fontWeight: 600 }}>{label}</span>
    </div>
  );
}

/* ---------------- Breakdown ---------------- */

function Breakdown({ d, f, set }) {
  const [view, setView] = useState("groups");
  const [q, setQ] = useState("");
  const label = { department: "Department", branch: "Branch", location: "Location", category: "Category", shift: "Shift" }[d.groupBy];
  const strips = (d.strips || []).filter((s) => !q || `${s.name} ${s.enroll_no} ${s.department}`.toLowerCase().includes(q.toLowerCase()));
  const byDept = new Map();
  for (const s of strips.slice(0, 300)) { if (!byDept.has(s.department)) byDept.set(s.department, []); byDept.get(s.department).push(s); }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="card-head" style={{ flexWrap: "wrap" }}>
        <div><h2>Period breakdown</h2><p>{view === "groups" ? `Attendance, punctuality and hours by ${label.toLowerCase()}` : "Each person's days: status, late (red dot) and extra hours (amber bar)"}</p></div>
        <div className="row">
          <div className="seg"><button className={view === "groups" ? "on" : ""} onClick={() => setView("groups")}>By group</button><button className={view === "days" ? "on" : ""} onClick={() => setView("days")}>Day by day</button></div>
          {view === "groups" ? (
            <select value={f.groupBy} onChange={(e) => set({ groupBy: e.target.value })} aria-label="Group by">
              {["department", "branch", "location", "category", "shift"].map((g) => <option key={g} value={g}>{g[0].toUpperCase() + g.slice(1)}</option>)}
            </select>
          ) : <div className="input-icon"><Icon name="search" size={15} /><input placeholder="Search employee" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} /></div>}
        </div>
      </div>

      {view === "groups" ? (
        <div className="table-wrap" style={{ border: 0 }}>
          <table>
            <thead><tr><th>{label}</th><th className="num">Staff</th><th style={{ width: "18%" }}>Attendance</th><th style={{ width: "18%" }}>Punctuality</th><th style={{ width: "16%" }}>Worked vs scheduled</th><th className="num">Late days</th><th className="num">Extra</th><th className="num">Leave days</th></tr></thead>
            <tbody>
              {d.breakdown.map((g) => (
                <tr key={g.name}>
                  <td style={{ fontWeight: 600 }}>{g.name}</td>
                  <td className="num">{g.employees}</td>
                  <td><Bar v={g.attendance} max={100} tone="series-3" label={g.attendance === null ? "–" : `${g.attendance}%`} /></td>
                  <td><Bar v={g.punctuality} max={100} tone="series-1" label={g.punctuality === null ? "–" : `${g.punctuality}%`} /></td>
                  <td><Bar v={g.utilisation} max={130} tone="series-4" label={g.utilisation === null ? "–" : `${g.utilisation}%`} /></td>
                  <td className="num">{g.lateDays}</td><td className="num">{g.extra}</td><td className="num">{g.leaveDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !d.strips ? (
        <div className="empty">Day-by-day view is available for ranges of up to 31 days. Pick a shorter range.</div>
      ) : (
        <>
          <div className="legend small" style={{ marginBottom: 10 }}>
            {[["P", "Present"], ["HD", "Half day"], ["MO", "Missed out"], ["A", "Absent"], ["L", "Leave"], ["WO", "Off / holiday"], ["OP", "Worked off day"]].map(([c, l]) => <span key={c}><i className={`dc dc-${c}`} />{l}</span>)}
          </div>
          <div className="strip-wrap">
            <div className="strip-head" style={{ gridTemplateColumns: `200px repeat(${d.dates.length}, minmax(14px, 1fr))` }}><span />{d.dates.map((x) => <span key={x} title={x}>{Number(x.slice(8))}</span>)}</div>
            {[...byDept.entries()].map(([dept, list]) => (
              <div key={dept}>
                <div className="strip-group">{dept} <span className="muted">· {list.length}</span></div>
                {list.map((s) => (
                  <div key={s.id} className="strip-row" style={{ gridTemplateColumns: `200px repeat(${d.dates.length}, minmax(14px, 1fr))` }}>
                    <Link href={`/employees?open=${s.id}`} className="strip-name">{s.name}</Link>
                    {s.days.map((x, i) => (
                      <span key={i} className={`dc dc-${x.c}`} title={`${d.dates[i]} · ${CODE_TITLE[x.c] || x.c}${x.late ? ` · ${x.late} min late` : ""}${x.extra ? ` · +${Math.round(x.extra / 6) / 10}h extra` : ""}`}>
                        {x.late > 0 && <i className="dot-late" />}
                        {x.extra >= 30 && <i className="bar-extra" style={{ height: `${Math.min(100, (x.extra / 180) * 100)}%` }} />}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {strips.length > 300 && <p className="muted small">Showing the first 300 of {strips.length} employees. Narrow with a filter or search.</p>}
          {strips.length === 0 && <div className="empty">No one matches “{q}”.</div>}
        </>
      )}
    </div>
  );
}

/* ---------------- Exceptions ---------------- */

function Exceptions({ d, qs }) {
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const PAGE = 50;
  const list = d.exceptions.filter((x) => (!type || x.type === type) && (!q || `${x.name} ${x.enroll_no} ${x.department} ${x.detail}`.toLowerCase().includes(q.toLowerCase())));
  useEffect(() => setPage(1), [type, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  return (
    <div className="card">
      <div className="card-head" style={{ flexWrap: "wrap" }}>
        <div><h2>Exceptions &amp; activity</h2><p>{d.exceptionsTotal.toLocaleString()} items in this period{d.exceptionsTotal > d.exceptions.length ? ` · latest ${d.exceptions.length.toLocaleString()} shown, full list in CSV` : ""}</p></div>
        <div className="row">
          <div className="input-icon"><Icon name="search" size={15} /><input placeholder="Search employee or detail" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} /></div>
          <a className="btn sm" href={`/api/hr-analytics?${qs}&format=csv&view=exceptions`}><Icon name="download" size={14} />CSV</a>
        </div>
      </div>
      <div className="pills" style={{ marginBottom: 12 }}>
        <button className={`pill${!type ? " on" : ""}`} onClick={() => setType("")}>All <span className="pill-n">{d.exceptionsTotal}</span></button>
        {Object.entries(d.exceptionCounts).sort((a, b) => b[1] - a[1]).map(([t, n]) => (
          <button key={t} className={`pill${type === t ? " on" : ""}`} onClick={() => setType(t)}>{t} <span className="pill-n">{n}</span></button>
        ))}
      </div>
      {list.length === 0 ? <div className="empty">{d.exceptionsTotal ? "Nothing matches this filter." : "No exceptions in this period."}</div> : (
        <div className="table-wrap" style={{ border: 0 }}>
          <table>
            <thead><tr><th>Date</th><th>Employee</th><th>Type</th><th>Detail</th><th>Shift</th></tr></thead>
            <tbody>
              {list.slice((page - 1) * PAGE, page * PAGE).map((x, i) => (
                <tr key={`${x.date}-${x.employee_id}-${x.type}-${i}`}>
                  <td className="tnum">{fmtDay(x.date)}</td>
                  <td><Person x={{ ...x, id: x.employee_id }} /></td>
                  <td><span className={`badge ${EXC_TONE[x.type] || ""}`}>{x.type}</span></td>
                  <td style={{ whiteSpace: "normal" }}>{x.detail}</td>
                  <td className="muted">{x.shift}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="pager-bar">
          <span className="muted">{(page - 1) * PAGE + 1}–{Math.min(list.length, page * PAGE)} of {list.length.toLocaleString()}</span>
          <div style={{ flex: 1 }} />
          <div className="pages">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
            <span className="muted tnum" style={{ padding: "0 8px" }}>Page {page} of {pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

const fmtDay = (s) => new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const fmtRange = (a, b) => `${new Date(`${a}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${new Date(`${b}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
