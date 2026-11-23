"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, Modal, Field, useToast, setQuery, today } from "@/components/ui";
import Icon from "@/components/icons";

const EMPTY = { name: "", start_time: "09:00", end_time: "18:00", grace_minutes: 10, early_minutes: 10, break_minutes: 0, half_day_hours: 4, full_day_hours: 8, color: "" };
const PALETTE = ["#2a78d6", "#1baf7a", "#eb6834", "#6250d6", "#e87ba4", "#eda100", "#008300", "#e34948"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TABS = [["shifts", "Shifts"], ["roster", "Roster"], ["holidays", "Holidays"]];
const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + m; };
const span = (s) => (toMin(s.end_time) - toMin(s.start_time) + 1440) % 1440 || 1440;
const hm = (m) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
const shiftColor = (s) => s?.color || PALETTE[(s?.id || 0) % PALETTE.length];

export default function ShiftsPage() {
  const toast = useToast();
  const [tab, setTab] = useState(null);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/shifts");
    if (r.ok) setData(r); else toast(r.error, "error");
  }, [toast]);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    setTab(TABS.some(([k]) => k === t) ? t : "shifts");
    load();
  }, [load]);
  const choose = (k) => { setTab(k); setQuery(k === "shifts" ? {} : { tab: k }); };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Shifts &amp; roster</h1>
          <p>Shift rules drive late, early-out, overtime and half-day calculation. The roster overrides an employee's default shift on specific days.</p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => choose(k)}>{l}</button>)}
      </div>
      {tab === "shifts" && <ShiftsTab data={data} reload={load} />}
      {tab === "roster" && data && <RosterTab shifts={data.shifts} />}
      {tab === "holidays" && <HolidaysTab data={data} reload={load} />}
    </>
  );
}

/* ---------------- Shifts ---------------- */

function ShiftsTab({ data, reload }) {
  const toast = useToast();
  const [editing, setEditing] = useState(null);
  const del = async (s) => {
    const extra = [s.employees && `${s.employees} employee(s) use it as their default and will have no shift`, s.upcoming_roster && `${s.upcoming_roster} upcoming roster day(s) will be cleared`].filter(Boolean).join("; ");
    if (!confirm(`Delete shift “${s.name}”?${extra ? `\n\n${extra}.` : ""}`)) return;
    const r = await apiFetch("/api/shifts", { method: "POST", data: { kind: "shift", op: "delete", id: s.id } });
    toast(r.ok ? "Shift deleted" : r.error, r.ok ? "success" : "error");
    reload();
  };
  if (!data) return <div className="card"><div className="skeleton" style={{ height: 160 }} /></div>;
  return (
    <>
      <div className="section-head">
        <p className="muted" style={{ margin: 0 }}>{data.shifts.length} shift{data.shifts.length === 1 ? "" : "s"}. Assign a default shift per employee on the Employees page (Assign…), or plan specific days on the Roster tab.</p>
        <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}><Icon name="plus" size={16} />Add shift</button>
      </div>
      <div className="shift-grid">
        {data.shifts.map((s) => {
          const len = span(s);
          const net = len - (s.break_minutes || 0);
          const overnight = toMin(s.end_time) <= toMin(s.start_time);
          return (
            <div key={s.id} className="card shift-card" style={{ borderTopColor: shiftColor(s) }}>
              <div className="row between" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                <div>
                  <h3 style={{ fontSize: 16 }}>{s.name}</h3>
                  <span className="mono" style={{ fontSize: 15 }}>{s.start_time} – {s.end_time}</span>
                  {overnight && <span className="badge violet" style={{ marginLeft: 6 }}>Overnight</span>}
                  {s.id === data.default_shift_id && <span className="badge blue" style={{ marginLeft: 6 }}>Default</span>}
                </div>
                <div className="row" style={{ gap: 4 }}>
                  <button className="icon-btn sm" title="Edit" aria-label={`Edit ${s.name}`} onClick={() => setEditing({ ...EMPTY, ...s, color: s.color || "" })}><Icon name="edit" size={15} /></button>
                  <button className="icon-btn sm danger" title="Delete" aria-label={`Delete ${s.name}`} onClick={() => del(s)}><Icon name="trash" size={15} /></button>
                </div>
              </div>
              <ShiftBar shift={s} />
              <dl className="dev-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div><dt>Length</dt><dd>{hm(len)}</dd></div>
                <div><dt>Break</dt><dd>{s.break_minutes ? `${s.break_minutes} min` : "None"}</dd></div>
                <div><dt>Net hours</dt><dd>{hm(net)}</dd></div>
                <div><dt>Late after</dt><dd>{s.grace_minutes} min grace</dd></div>
                <div><dt>Early-out</dt><dd>{s.early_minutes} min allowed</dd></div>
                <div><dt>Half / full day</dt><dd>{s.half_day_hours}h / {s.full_day_hours}h</dd></div>
              </dl>
              <div className="muted small" style={{ marginTop: 8 }}>{s.employees} employee{s.employees === 1 ? "" : "s"} by default · {s.upcoming_roster} upcoming roster day{s.upcoming_roster === 1 ? "" : "s"}</div>
            </div>
          );
        })}
      </div>
      {editing && <ShiftForm shift={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </>
  );
}

// 24h timeline showing the shift window (wraps past midnight for overnight shifts)
function ShiftBar({ shift }) {
  const s = toMin(shift.start_time), len = span(shift);
  const parts = s + len <= 1440 ? [[s, len]] : [[s, 1440 - s], [0, s + len - 1440]];
  return (
    <div className="shift-bar" title={`${shift.start_time}–${shift.end_time}`}>
      {parts.map(([a, l], i) => <span key={i} style={{ left: `${(a / 1440) * 100}%`, width: `${(l / 1440) * 100}%`, background: shiftColor(shift) }} />)}
      {[6, 12, 18].map((h) => <i key={h} style={{ left: `${(h / 24) * 100}%` }} />)}
      <div className="shift-bar-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
    </div>
  );
}

function ShiftForm({ shift, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(shift);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const len = span(f);
  const issues = [];
  if (f.start_time === f.end_time) issues.push("Start and end can't be the same");
  if (Number(f.break_minutes) >= len) issues.push("Break is longer than the shift");
  if (Number(f.full_day_hours) * 60 > len) issues.push("Full-day hours exceed the shift length");
  if (Number(f.half_day_hours) > Number(f.full_day_hours)) issues.push("Half-day hours exceed full-day hours");
  const save = async () => {
    setBusy(true);
    const r = await apiFetch("/api/shifts", { method: "POST", data: { kind: "shift", op: f.id ? "update" : "create", ...f } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(f.id ? "Shift updated" : "Shift added", "success");
    onSaved();
  };
  return (
    <Modal title={f.id ? `Edit ${shift.name}` : "Add shift"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || issues.length > 0} onClick={save}>{busy ? "Saving…" : "Save"}</button></>}>
      <div className="form-section">Timing</div>
      <div className="form-grid">
        <Field label="Shift name"><input value={f.name} onChange={set("name")} placeholder="General, Morning, Night…" autoFocus /></Field>
        <Field label="Start"><input type="time" value={f.start_time} onChange={set("start_time")} /></Field>
        <Field label="End" hint={toMin(f.end_time) <= toMin(f.start_time) ? "Ends next day (overnight)" : undefined}><input type="time" value={f.end_time} onChange={set("end_time")} /></Field>
        <Field label="Unpaid break (min)" hint="Deducted from worked hours"><input type="number" min={0} value={f.break_minutes} onChange={set("break_minutes")} /></Field>
      </div>
      <ShiftBar shift={{ ...f, id: f.id || 0 }} />
      <div className="form-section">Rules</div>
      <div className="form-grid">
        <Field label="Grace (min)" hint="Late only after this"><input type="number" min={0} value={f.grace_minutes} onChange={set("grace_minutes")} /></Field>
        <Field label="Early-out allowance (min)"><input type="number" min={0} value={f.early_minutes} onChange={set("early_minutes")} /></Field>
        <Field label="Half day below (hours)"><input type="number" step="0.5" min={0} value={f.half_day_hours} onChange={set("half_day_hours")} /></Field>
        <Field label="Full day (hours)" hint="Expected working hours"><input type="number" step="0.5" min={0} value={f.full_day_hours} onChange={set("full_day_hours")} /></Field>
      </div>
      <div className="form-section">Colour on the roster</div>
      <div className="row" style={{ gap: 8 }}>
        {PALETTE.map((c) => (
          <button key={c} type="button" className={`swatch${(f.color || shiftColor({ id: f.id || 0 })) === c ? " on" : ""}`} style={{ background: c }}
            onClick={() => setF({ ...f, color: c })} aria-label={`Colour ${c}`} />
        ))}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>Length {hm(len)} · net {hm(Math.max(0, len - (Number(f.break_minutes) || 0)))} after break.
        Overnight shifts don't get early-out or overtime, because those depend on punches after midnight.</p>
      {issues.map((i) => <div key={i} className="err">{i}</div>)}
    </Modal>
  );
}

/* ---------------- Roster ---------------- */

const monday = (d) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (d, n) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + n); return ymd(x); };

function RosterTab({ shifts }) {
  const toast = useToast();
  const [start, setStart] = useState(monday(today()));
  const [len, setLen] = useState(7);
  const [f, setF] = useState({ q: "", branch: "", department: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [cells, setCells] = useState(() => new Set()); // "empId|date"
  const [emps, setEmps] = useState(() => new Set());
  const [bulk, setBulk] = useState(false);
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const to = plus(start, len - 1);

  const load = useCallback(async () => {
    const r = await apiFetch(`/api/roster?${new URLSearchParams({ from: start, to, ...f, page: String(page), pageSize: "25" })}`);
    if (r.ok) { setData(r); setError(""); } else setError(r.error);
  }, [start, to, f, page]);
  useEffect(() => { const t = setTimeout(load, 150); return () => clearTimeout(t); }, [load]);

  const hol = new Map((data?.holidays || []).map((h) => [h.date, h.name]));
  const toggleCell = (k) => setCells((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleEmp = (id) => setEmps((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allEmps = data && data.rows.length > 0 && data.rows.every((r) => emps.has(r.id));

  // apply to selected cells: one request per date (same shift for all selected people that day)
  const applyCells = async (choice) => {
    const byDate = new Map();
    for (const k of cells) { const [id, d] = k.split("|"); if (!byDate.has(d)) byDate.set(d, []); byDate.get(d).push(Number(id)); }
    setBusy(true);
    let done = 0, skipped = 0;
    const conflicts = [];
    for (const [d, ids] of byDate) {
      const payload = choice === "clear" ? { action: "clear", employee_ids: ids, from: d, to: d }
        : { action: "assign", employee_ids: ids, from: d, to: d, overwrite: true, ...(choice === "off" ? { off: true } : { shift_id: choice }) };
      const r = await apiFetch("/api/roster", { method: "POST", data: payload });
      if (!r.ok) { toast(r.error, "error"); continue; }
      done += (r.created || 0) + (r.updated || 0) + (r.removed || 0);
      skipped += r.skipped || 0;
      conflicts.push(...(r.conflicts || []));
    }
    setBusy(false);
    toast(`${done} day(s) updated${skipped ? `, ${skipped} skipped` : ""}`, skipped ? "error" : "success");
    conflicts.slice(0, 3).forEach((c) => toast(`${c.employee} ${c.date}: ${c.reason}`, "error"));
    setCells(new Set());
    load();
  };

  return (
    <>
      <div className="insight-bar">
        <div className="row" style={{ gap: 4 }}>
          <button className="icon-btn sm" onClick={() => { setStart(plus(start, -len)); setPage(1); }} aria-label="Previous"><Icon name="chevronLeft" size={16} /></button>
          <button className="btn sm" onClick={() => setStart(monday(today()))}>This week</button>
          <button className="icon-btn sm" onClick={() => { setStart(plus(start, len)); setPage(1); }} aria-label="Next"><Icon name="chevronRight" size={16} /></button>
        </div>
        <b className="tnum">{fmt(start)} – {fmt(to)}</b>
        <div className="seg">{[7, 14].map((n) => <button key={n} className={len === n ? "on" : ""} onClick={() => setLen(n)}>{n === 7 ? "Week" : "2 weeks"}</button>)}</div>
        <div className="input-icon"><Icon name="search" size={15} /><input placeholder="Employee or code" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} style={{ width: 170 }} /></div>
        <select value={f.branch} onChange={(e) => { setF({ ...f, branch: e.target.value }); setPage(1); }} aria-label="Branch"><option value="">All branches</option>{(data?.options?.branch || []).map((o) => <option key={o}>{o}</option>)}</select>
        <select value={f.department} onChange={(e) => { setF({ ...f, department: e.target.value }); setPage(1); }} aria-label="Department"><option value="">All departments</option>{(data?.options?.department || []).map((o) => <option key={o}>{o}</option>)}</select>
        <div style={{ flex: 1 }} />
        <button className="btn sm primary" onClick={() => setBulk(true)}><Icon name="calendar" size={14} />Bulk assign{emps.size ? ` (${emps.size})` : ""}</button>
      </div>

      {cells.size > 0 && (
        <div className="selbar">
          <b>{cells.size} day{cells.size === 1 ? "" : "s"} selected</b>
          <button className="btn sm link" onClick={() => setCells(new Set())}>Clear selection</button>
          <div style={{ flex: 1 }} />
          <span className="muted small">Set to:</span>
          {shifts.map((s) => <button key={s.id} className="btn sm" disabled={busy} onClick={() => applyCells(s.id)}><i className="sw" style={{ background: shiftColor(s) }} />{s.name}</button>)}
          <button className="btn sm" disabled={busy} onClick={() => applyCells("off")}>Day off</button>
          <button className="btn sm danger" disabled={busy} onClick={() => applyCells("clear")}>Use default</button>
        </div>
      )}

      <div className="legend" style={{ margin: "0 0 10px" }}>
        {shifts.map((s) => <span key={s.id}><i style={{ background: shiftColor(s) }} />{s.name} {s.start_time}–{s.end_time}</span>)}
        <span><i style={{ background: "var(--border-strong)" }} />Day off</span>
        <span className="muted">Faded = default shift (not rostered) · click cells to select</span>
      </div>

      {error ? <div className="card state-card error"><Icon name="alert" size={22} /><div><b>Couldn't load the roster</b><p>{error}</p></div><button className="btn" onClick={load}>Retry</button></div>
        : !data ? <div className="card"><div className="skeleton" style={{ height: 240 }} /></div>
        : data.rows.length === 0 ? <div className="card state-card"><Icon name="users" size={22} /><div><b>No employees match</b><p>Try another search or filter.</p></div></div>
        : (
          <div className="table-wrap roster-wrap">
            <table className="roster">
              <thead>
                <tr>
                  <th className="roster-emp"><label className="check"><input type="checkbox" checked={!!allEmps} onChange={() => setEmps(allEmps ? new Set() : new Set(data.rows.map((r) => r.id)))} aria-label="Select all employees" />Employee</label></th>
                  {data.days.map((d) => {
                    const dow = new Date(`${d}T00:00:00`).getDay();
                    const off = data.weekly_off.includes(dow);
                    return (
                      <th key={d} className={`roster-day${off ? " wo" : ""}${hol.has(d) ? " hol" : ""}${d === today() ? " today" : ""}`} title={hol.get(d) || ""}
                        onClick={() => setCells((s) => { const n = new Set(s); const keys = data.rows.map((r) => `${r.id}|${d}`); const all = keys.every((k) => n.has(k)); keys.forEach((k) => (all ? n.delete(k) : n.add(k))); return n; })}>
                        <span>{DOW[dow]}</span><b>{Number(d.slice(8))}</b>{hol.has(d) && <small>Holiday</small>}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="roster-emp">
                      <label className="check" style={{ fontWeight: 400 }}>
                        <input type="checkbox" checked={emps.has(r.id)} onChange={() => toggleEmp(r.id)} aria-label={`Select ${r.name}`} />
                        <span><b style={{ fontWeight: 600 }}>{r.name}</b><span className="muted small" style={{ display: "block" }}>#{r.enroll_no} · {r.department || "—"}</span></span>
                      </label>
                    </td>
                    {data.days.map((d) => {
                      const k = `${r.id}|${d}`;
                      const c = r.cells[d];
                      const dow = new Date(`${d}T00:00:00`).getDay();
                      const def = byId.get(r.shift_id);
                      const isWo = data.weekly_off.includes(dow);
                      const s = c?.shift_id ? byId.get(c.shift_id) : null;
                      return (
                        <td key={d} className={`roster-cell${cells.has(k) ? " sel" : ""}${isWo ? " wo" : ""}${hol.has(d) ? " hol" : ""}`} onClick={() => toggleCell(k)}>
                          {c?.off ? <span className="rchip off">Off</span>
                            : s ? <span className="rchip" style={{ background: shiftColor(s) }} title={`${s.name} ${s.start_time}–${s.end_time} (rostered)`}>{abbr(s.name)}</span>
                            : isWo ? <span className="rchip ghost">WO</span>
                            : def ? <span className="rchip faded" style={{ borderColor: shiftColor(def), color: shiftColor(def) }} title={`${def.name} (default shift)`}>{abbr(def.name)}</span>
                            : <span className="rchip ghost" title="No shift">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {data && data.total > data.pageSize && (
        <div className="pager-bar">
          <span className="muted">{(page - 1) * data.pageSize + 1}–{Math.min(data.total, page * data.pageSize)} of {data.total} employees</span>
          <div style={{ flex: 1 }} />
          <div className="pages">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
            <span className="muted tnum" style={{ padding: "0 8px" }}>Page {page} of {Math.ceil(data.total / data.pageSize)}</span>
            <button disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
          </div>
        </div>
      )}

      {bulk && <BulkAssign shifts={shifts} employeeIds={[...emps]} defaults={{ from: start, to }} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setEmps(new Set()); load(); }} />}
    </>
  );
}

const abbr = (n) => (n.length <= 5 ? n : n.split(/\s+/).length > 1 ? n.split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase() : n.slice(0, 3));
const fmt = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

function BulkAssign({ shifts, employeeIds, defaults, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ from: defaults.from, to: defaults.to, choice: shifts[0]?.id || "off", weekdays: [1, 2, 3, 4, 5, 6], overwrite: false });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const toggleDay = (d) => setF({ ...f, weekdays: f.weekdays.includes(d) ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d] });
  const run = async () => {
    if (!employeeIds.length) return toast("Tick employees in the roster first", "error");
    setBusy(true);
    const r = await apiFetch("/api/roster", { method: "POST", data: { action: "assign", employee_ids: employeeIds, from: f.from, to: f.to, weekdays: f.weekdays, overwrite: f.overwrite, ...(f.choice === "off" ? { off: true } : { shift_id: Number(f.choice) }) } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    setResult(r);
    toast(`${r.created + r.updated} day(s) assigned`, "success");
  };
  return (
    <Modal title={`Bulk assign · ${employeeIds.length} employee${employeeIds.length === 1 ? "" : "s"}`} onClose={result ? onDone : onClose}
      footer={result ? <button className="btn primary" onClick={onDone}>Done</button>
        : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !employeeIds.length} onClick={run}>{busy ? "Assigning…" : "Assign"}</button></>}>
      {!employeeIds.length && <div className="dev-alert amber" style={{ marginTop: 0 }}><Icon name="alert" size={15} /><span>Tick employees in the roster first (use the header checkbox for everyone on the page).</span></div>}
      <div className="form-grid">
        <Field label="From"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" hint="Up to 92 days"><input type="date" value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Shift">
          <select value={f.choice} onChange={(e) => setF({ ...f, choice: e.target.value })}>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time}–{s.end_time})</option>)}
            <option value="off">Day off</option>
          </select>
        </Field>
      </div>
      <div className="field" style={{ margin: "14px 0 6px" }}>On these weekdays</div>
      <div className="row" style={{ gap: 6 }}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" className={`day-pill${f.weekdays.includes(d) ? " on" : ""}`} onClick={() => toggleDay(d)}>{DOW[d]}</button>)}
      </div>
      <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={f.overwrite} onChange={(e) => setF({ ...f, overwrite: e.target.checked })} />Replace days that are already rostered</label>
      <p className="muted small">Days that would overlap the previous or next day's shift (e.g. a night shift followed by an early shift) are skipped and listed.</p>
      {result && (
        <div>
          <div className="row"><span className="badge green">{result.created} added</span><span className="badge blue">{result.updated} replaced</span>{result.skipped > 0 && <span className="badge amber">{result.skipped} skipped</span>}</div>
          {result.conflicts.length > 0 && <div style={{ marginTop: 8, maxHeight: 160, overflow: "auto" }}>{result.conflicts.map((c, i) => <div key={i} className="err">{c.employee} · {c.date}: {c.reason}</div>)}</div>}
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Holidays ---------------- */

function HolidaysTab({ data, reload }) {
  const toast = useToast();
  const [hol, setHol] = useState({ date: "", name: "" });
  const post = async (payload, msg) => {
    const r = await apiFetch("/api/shifts", { method: "POST", data: payload });
    toast(r.ok ? msg : r.error, r.ok ? "success" : "error");
    if (r.ok) reload();
    return r.ok;
  };
  const year = today().slice(0, 4);
  const upcoming = (data?.holidays || []).filter((h) => h.date >= today()).length;
  return (
    <div className="card">
      <div className="card-head"><div><h2>Holidays</h2><p>{upcoming} upcoming. Holidays are excluded from absence and leave-day counts.</p></div></div>
      <div className="filters">
        <Field label="Date"><input type="date" value={hol.date} onChange={(e) => setHol({ ...hol, date: e.target.value })} /></Field>
        <Field label="Holiday name"><input value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} placeholder="Independence Day" /></Field>
        <button className="btn primary" onClick={async () => (await post({ kind: "holiday", ...hol }, "Holiday saved")) && setHol({ date: "", name: "" })}><Icon name="plus" size={16} />Add holiday</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Day</th><th>Name</th><th /></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={4}><div className="skeleton" style={{ height: 24 }} /></td></tr>}
            {data?.holidays.length === 0 && <tr><td colSpan={4} className="empty">No holidays defined for {year} yet</td></tr>}
            {data?.holidays.map((h) => (
              <tr key={h.id} style={h.date < today() ? { opacity: 0.6 } : undefined}>
                <td className="mono">{h.date}</td>
                <td>{DOW[new Date(`${h.date}T00:00:00`).getDay()]}</td>
                <td>{h.name}</td>
                <td className="num"><button className="btn sm danger" onClick={() => confirm(`Remove ${h.name}?`) && post({ kind: "holiday", op: "delete", id: h.id }, "Holiday removed")}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
