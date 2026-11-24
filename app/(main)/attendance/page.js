"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, Modal, Field, useToast, today, PunchType, initials, setQuery, when } from "@/components/ui";
import { avatarColor } from "@/components/Topbar";
import Icon from "@/components/icons";

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const PRESETS = {
  today: { label: "Today", range: () => [today(), today()] },
  yesterday: { label: "Yesterday", range: () => [daysAgo(1), daysAgo(1)] },
  "7d": { label: "7 days", range: () => [daysAgo(6), today()] },
  "30d": { label: "30 days", range: () => [daysAgo(29), today()] },
};
const DEFAULTS = { preset: "today", from: "", to: "", deviceId: "", q: "", source: "", unknown: "" };
const PAGE = 50;
const VERIFY_ICON = (v) => (/Face/.test(v) ? "users" : /Card/.test(v) ? "key" : /Finger|FP/.test(v) ? "fingerprint" : "check");

export default function PunchMonitor() {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [devices, setDevices] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [manual, setManual] = useState(false);
  const [importing, setImporting] = useState(false);
  const [live, setLive] = useState(true);
  const [fresh, setFresh] = useState(() => new Set());
  const seen = useRef(null);

  // filters from the URL; ?enroll= (from the employee page) shows that person's last 90 days
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const x = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (p.get(k) !== null) x[k] = p.get(k);
    if (p.get("enroll")) { x.preset = "custom"; x.from = daysAgo(89); x.to = today(); x.q = p.get("enroll"); }
    if (x.preset !== "custom") [x.from, x.to] = PRESETS[x.preset]?.range() || PRESETS.today.range();
    setF(x);
    apiFetch("/api/devices").then((r) => setDevices(r.ok ? r.devices : []));
    apiFetch("/api/employees?status=working&sort=name").then((r) => r.ok && setEmployees(r.employees));
  }, []);

  const qs = f ? new URLSearchParams({ from: f.from, to: f.to, deviceId: f.deviceId, q: f.q.trim(), source: f.source, unknown: f.unknown, page: String(page), limit: String(PAGE) }).toString() : "";
  const isLiveRange = f && f.to >= today();

  const load = useCallback(async (quiet) => {
    if (!qs) return;
    if (!quiet) setLoading(true);
    const r = await apiFetch(`/api/logs?${qs}`);
    setLoading(false);
    if (!r.ok) { setError(r.error || "Could not load punches"); return; }
    setError("");
    // highlight punches that arrived since the last refresh
    if (seen.current && quiet) {
      const n = new Set(r.rows.filter((x) => !seen.current.has(x.id)).map((x) => x.id));
      if (n.size) { setFresh(n); setTimeout(() => setFresh(new Set()), 2600); }
    }
    seen.current = new Set(r.rows.map((x) => x.id));
    setData(r);
  }, [qs]);

  useEffect(() => {
    if (!f) return;
    const { from, to, ...rest } = f;
    setQuery(f.preset === "custom" ? { ...rest, from, to } : rest);
    seen.current = null;
    const t = setTimeout(() => load(false), 200);
    return () => clearTimeout(t);
  }, [load, f]);

  useEffect(() => {
    if (!live || !isLiveRange || page !== 1) return;
    const t = setInterval(() => load(true), 10000);
    return () => clearInterval(t);
  }, [live, isLiveRange, page, load]);

  const set = (patch) => { setPage(1); setF((x) => ({ ...x, ...patch })); };
  const usePreset = (k) => { const [from, to] = PRESETS[k].range(); set({ preset: k, from, to }); };
  const clear = () => { const [from, to] = PRESETS.today.range(); set({ ...DEFAULTS, from, to }); };
  const filtersOn = f && (f.deviceId || f.q || f.source || f.unknown);

  const del = async (row) => {
    if (!confirm(`Delete this ${row.source} punch for ${row.employee_name || row.enroll_no} at ${row.punch_time}?`)) return;
    const r = await apiFetch(`/api/logs?id=${row.id}`, { method: "DELETE" });
    toast(r.ok ? "Punch deleted" : r.error, r.ok ? "success" : "error");
    load(true);
  };

  if (!f) return null;
  const s = data?.summary;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const deviceName = devices?.find((d) => String(d.id) === String(f.deviceId))?.name;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Punch monitor</h1>
          <p>Every fingerprint, face, card and manual punch as it reaches the server.</p>
        </div>
        <div className="row">
          {isLiveRange && (
            <button className={`live-pill${live ? " on" : ""}`} onClick={() => setLive(!live)} title={live ? "Auto-refresh every 10 s. Click to pause." : "Paused. Click to resume."}>
              <span className="pulse" />{live ? "Live" : "Paused"}
            </button>
          )}
          <a className="btn" href={`/api/logs?${new URLSearchParams({ from: f.from, to: f.to, deviceId: f.deviceId, q: f.q, source: f.source, unknown: f.unknown, format: "csv" })}`}><Icon name="download" size={16} />Export</a>
          <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" size={16} />Import</button>
          <button className="btn primary" onClick={() => setManual(true)}><Icon name="plus" size={16} />Manual punch</button>
        </div>
      </div>

      <div className="insight-bar" style={{ alignItems: "center" }}>
        <div className="seg">
          {Object.entries(PRESETS).map(([k, p]) => <button key={k} className={f.preset === k ? "on" : ""} onClick={() => usePreset(k)}>{p.label}</button>)}
        </div>
        <input type="date" value={f.from} max={f.to} onChange={(e) => set({ preset: "custom", from: e.target.value })} aria-label="From date" />
        <span className="muted">to</span>
        <input type="date" value={f.to} min={f.from} onChange={(e) => set({ preset: "custom", to: e.target.value })} aria-label="To date" />
        <div className="input-icon">
          <Icon name="search" size={15} />
          <input placeholder="Employee name or code" value={f.q} onChange={(e) => set({ q: e.target.value })} style={{ width: 200 }} aria-label="Employee" />
        </div>
        <select value={f.deviceId} onChange={(e) => set({ deviceId: e.target.value })} aria-label="Device">
          <option value="">All devices</option>
          {(devices || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={f.source} onChange={(e) => set({ source: e.target.value })} aria-label="Source">
          <option value="">All sources</option>
          <option value="push">Push (real-time)</option>
          <option value="pull">Pull (synced)</option>
          <option value="manual">Manual entries</option>
          <option value="import">Imported</option>
        </select>
        <label className="check small"><input type="checkbox" checked={f.unknown === "1"} onChange={(e) => set({ unknown: e.target.checked ? "1" : "" })} />Unknown employees only</label>
      </div>

      {s && (
        <div className="row" style={{ marginBottom: 12, gap: 10 }}>
          <span className="badge blue">{s.total.toLocaleString()} punch{s.total === 1 ? "" : "es"}</span>
          {s.total > 0 && <>
            <span className="badge">{s.employees} employee{s.employees === 1 ? "" : "s"}</span>
            {s.push > 0 && <span className="badge">{s.push} push</span>}
            {s.pull > 0 && <span className="badge">{s.pull} synced</span>}
            {s.manual > 0 && <span className="badge amber">{s.manual} manual</span>}
            {s.unknown > 0 && <button className="badge red" style={{ border: 0, cursor: "pointer", font: "inherit", fontSize: 12, fontWeight: 600 }} onClick={() => set({ unknown: "1" })}>{s.unknown} from unknown codes</button>}
            {s.latest && <span className="muted small">Latest {when(s.latest).rel}</span>}
          </>}
          {filtersOn && (
            <>
              <span className="muted small" style={{ marginLeft: 6 }}>Filtered:</span>
              {f.q && <Chip label={`“${f.q}”`} onClear={() => set({ q: "" })} />}
              {f.deviceId && <Chip label={deviceName || "Device"} onClear={() => set({ deviceId: "" })} />}
              {f.source && <Chip label={f.source} onClear={() => set({ source: "" })} />}
              {f.unknown && <Chip label="Unknown only" onClear={() => set({ unknown: "" })} />}
            </>
          )}
          {loading && data && <span className="spinner" />}
        </div>
      )}

      {error ? (
        <div className="card state-card error">
          <Icon name="alert" size={22} />
          <div><b>Couldn't load punches</b><p>{error}</p></div>
          <button className="btn" onClick={() => load(false)}>Retry</button>
        </div>
      ) : !data ? (
        <div className="card">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton" style={{ height: 28, marginBottom: 10 }} />)}</div>
      ) : data.rows.length === 0 ? (
        <EmptyState f={f} devices={devices} filtersOn={filtersOn} onClear={clear} onWeek={() => usePreset("7d")} />
      ) : (
        <div className="table-wrap">
          <table className="punch-table">
            <thead><tr><th>Time</th><th>Employee</th><th>Punch</th><th>Verified by</th><th>Device</th><th>Source</th><th style={{ width: 44 }} /></tr></thead>
            <tbody>
              {data.rows.map((r, i) => {
                const day = r.punch_time.slice(0, 10);
                const newDay = i === 0 || data.rows[i - 1].punch_time.slice(0, 10) !== day;
                const multiDay = f.from !== f.to;
                return (
                  <Fragment key={r.id}>
                    {newDay && multiDay && <tr className="day-row"><td colSpan={7}>{fmtDay(day)}</td></tr>}
                    <tr className={fresh.has(r.id) ? "fresh" : ""}>
                      <td className="punch-time" title={r.punch_time}>
                        <b>{r.punch_time.slice(11, 19)}</b>
                        <span>{day === today() ? when(r.punch_time).rel : fmtDay(day, true)}</span>
                      </td>
                      <td>
                        {r.employee_name ? (
                          <Link href={`/employees?code=${encodeURIComponent(r.enroll_no)}&status=all`} className="person" style={{ color: "inherit" }}>
                            <span className="avatar" style={{ width: 30, height: 30, fontSize: 11, background: avatarColor(r.employee_name) }}>{initials(r.employee_name)}</span>
                            <div><b>{r.employee_name}</b><span>#{r.enroll_no}{r.department ? ` · ${r.department}` : ""}</span></div>
                          </Link>
                        ) : (
                          <div className="person">
                            <span className="avatar" style={{ width: 30, height: 30, fontSize: 11, background: "var(--border-strong)" }}>?</span>
                            <div><b>Unknown code</b><span>#{r.enroll_no} · not in employee list</span></div>
                          </div>
                        )}
                      </td>
                      <td><PunchType t={r.punch_type} /></td>
                      <td>{r.verify ? <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}><Icon name={VERIFY_ICON(r.verify)} size={15} style={{ color: "var(--muted)" }} />{r.verify}</span>
                        : <span className="muted">{r.source === "manual" ? "Entered by admin" : "—"}</span>}</td>
                      <td>{r.device_name || <span className="muted">{r.source === "manual" || r.source === "import" ? "—" : "Removed device"}</span>}</td>
                      <td>
                        <span className={`badge ${r.source === "manual" || r.source === "import" ? "amber" : r.source === "push" ? "blue" : ""}`}>{r.source === "push" ? "Push" : r.source === "pull" ? "Synced" : r.source === "import" ? "Imported" : "Manual"}</span>
                        {r.note && <div className="muted small" style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }} title={r.note}>{r.note}</div>}
                      </td>
                      <td><button className="icon-btn" style={{ width: 30, height: 30, border: 0, background: "none" }} onClick={() => del(r)} title="Delete punch" aria-label="Delete punch"><Icon name="trash" size={15} /></button></td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > data.limit && (
        <div className="pager-bar">
          <span className="muted">Showing <b className="tnum" style={{ color: "var(--text)" }}>{(page - 1) * data.limit + 1}–{Math.min(data.total, page * data.limit)}</b> of <b className="tnum" style={{ color: "var(--text)" }}>{data.total.toLocaleString()}</b></span>
          <div style={{ flex: 1 }} />
          {live && isLiveRange && page > 1 && <span className="muted small">Live refresh pauses away from page 1</span>}
          <div className="pages">
            <button disabled={page <= 1} onClick={() => setPage(1)} aria-label="First page"><Icon name="chevronsLeft" size={15} /></button>
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
            <span className="muted tnum" style={{ padding: "0 8px" }}>Page {page} of {pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
            <button disabled={page >= pages} onClick={() => setPage(pages)} aria-label="Last page"><Icon name="chevronsRight" size={15} /></button>
          </div>
        </div>
      )}

      {manual && <ManualPunch employees={employees} onClose={() => setManual(false)} onSaved={() => { setManual(false); load(true); }} />}
      {importing && <ImportPunches devices={devices || []} onClose={() => setImporting(false)} onImported={() => load(true)} />}
    </>
  );
}

function Chip({ label, onClear }) {
  return <span className="filter-chip">{label}<button onClick={onClear} aria-label={`Remove ${label} filter`}><Icon name="x" size={12} /></button></span>;
}

function EmptyState({ f, devices, filtersOn, onClear, onWeek }) {
  if (devices && devices.length === 0) {
    return (
      <div className="card state-card">
        <Icon name="devices" size={26} />
        <div><b>No devices connected yet</b><p>Punches appear here once a terminal is added and synced, or a push device contacts the server.</p></div>
        <Link className="btn primary" href="/devices">Go to devices</Link>
      </div>
    );
  }
  if (filtersOn) {
    return (
      <div className="card state-card">
        <Icon name="search" size={22} />
        <div><b>No punches match these filters</b><p>{fmtRange(f.from, f.to)}. Try clearing the employee, device or source filter.</p></div>
        <button className="btn" onClick={onClear}>Clear filters</button>
      </div>
    );
  }
  const isToday = f.from === today() && f.to === today();
  return (
    <div className="card state-card">
      <Icon name="clock" size={24} />
      <div>
        <b>{isToday ? "No punches yet today" : "No punches in this period"}</b>
        <p>{isToday ? "Waiting for the first punch. Push devices show up within seconds; pull devices on their next sync." : `Nothing was recorded ${fmtRange(f.from, f.to)}.`}</p>
      </div>
      {f.preset !== "7d" && <button className="btn" onClick={onWeek}>Show last 7 days</button>}
    </div>
  );
}

const fmtDay = (d, short) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, short ? { day: "numeric", month: "short" } : { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtRange = (a, b) => (a === b ? `on ${fmtDay(a, true)}` : `between ${fmtDay(a, true)} and ${fmtDay(b, true)}`);

function ImportPunches({ devices, onClose, onImported }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip && d.enabled);
  const [file, setFile] = useState(null);
  const [create, setCreate] = useState(true);
  const [upload, setUpload] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    if (!file) return toast("Choose an Excel (.xlsx) or CSV file", "error");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("createEmployees", create ? "1" : "0");
    fd.append("uploadNew", upload ? "1" : "0");
    fd.append("deviceIds", JSON.stringify(sdkDevices.map((d) => d.id)));
    let r;
    try {
      r = await (await fetch("/api/logs/import", { method: "POST", body: fd })).json();
    } catch (e) {
      r = { ok: false, error: e.message };
    }
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    setResult(r);
    onImported();
  };

  return (
    <Modal title="Import punch records" onClose={onClose}
      footer={result
        ? <button className="btn primary" onClick={onClose}>Done</button>
        : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !file} onClick={run}>{busy ? "Importing…" : "Import"}</button></>}>
      {!result ? (
        <>
          <p style={{ marginTop: 0 }}>
            Upload an <b>.xlsx</b> or <b>.csv</b> file. Needed columns: <b>Employee Code</b> and <b>Punch Time</b> (date and time),
            or separate <b>Date</b> and <b>Time</b> columns. Optional: Name, Department, Punch Type, Device, Note.
            If Punch Type is blank it is set automatically per day: first punch Check In, last Check Out, the ones between Break Out / Break In.
            Punches already in the app are skipped.
          </p>
          <div className="row" style={{ marginBottom: 14 }}>
            <span className="small muted">Sample file:</span>
            <a className="btn sm" href="/api/logs/import?format=xlsx"><Icon name="download" size={14} />Excel sample</a>
            <a className="btn sm" href="/api/logs/import?format=csv"><Icon name="download" size={14} />CSV sample</a>
          </div>
          <label className="dropzone">
            <input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <Icon name="upload" size={22} />
            <span>{file ? <b>{file.name}</b> : <>Choose an <b>.xlsx</b> or <b>.csv</b> file</>}</span>
          </label>
          <label className="check" style={{ marginTop: 16 }}>
            <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
            Create employees that don&apos;t exist yet (uses Name and Department from the file)
          </label>
          {create && (
            <label className="check" style={{ marginTop: 8, paddingLeft: 24 }}>
              <input type="checkbox" checked={upload && sdkDevices.length > 0} onChange={(e) => setUpload(e.target.checked)} disabled={!sdkDevices.length} />
              Also add the new employees to the devices {sdkDevices.length ? <span className="muted small">({sdkDevices.map((d) => d.name).join(", ")})</span> : <span className="muted small">(no devices with an IP)</span>}
            </label>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>Dates like 24/11/2026 are read day-first. Imported punches count in all reports.</p>
        </>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="badge green">{result.imported} punch(es) imported</span>
            {result.duplicates > 0 && <span className="badge">{result.duplicates} already existed</span>}
            {result.created > 0 && <span className="badge blue">{result.created} new employee(s)</span>}
            {result.error_count > 0 && <span className="badge amber">{result.error_count} warning(s)</span>}
          </div>
          {result.created > 0 && (
            <p className="small">
              New employees: {result.created_list.map((e) => `${e.enroll_no} ${e.name}`).join(", ")}{result.created > result.created_list.length ? "…" : ""}
              {result.job ? " — being added to the devices in the background (progress on the Employees page)." : ""}
            </p>
          )}
          {result.errors.length > 0 && (
            <div style={{ maxHeight: 220, overflow: "auto" }}>
              {result.errors.map((e, i) => <div key={i} className="err">Row {e.line}: {e.error}</div>)}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function ManualPunch({ employees, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ enroll_no: "", punch_time: `${today()}T09:00`, io_mode: "", note: "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const r = await apiFetch("/api/logs", { method: "POST", data: f });
    if (!r.ok) return toast(r.error, "error");
    toast("Manual punch added", "success");
    onSaved();
  };
  return (
    <Modal title="Add manual punch" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Employee">
          <select value={f.enroll_no} onChange={set("enroll_no")}>
            <option value="">Select…</option>
            {employees.map((e) => <option key={e.id} value={e.enroll_no}>{e.enroll_no} – {e.name}</option>)}
          </select>
        </Field>
        <Field label="Date & time"><input type="datetime-local" value={f.punch_time} onChange={set("punch_time")} /></Field>
        <Field label="In / Out">
          <select value={f.io_mode} onChange={set("io_mode")}>
            <option value="">Not specified</option>
            <option value="1">In</option>
            <option value="2">Out</option>
          </select>
        </Field>
        <Field label="Reason / note"><input value={f.note} onChange={set("note")} placeholder="Forgot to punch" /></Field>
      </div>
    </Modal>
  );
}
