"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast, today, PunchType } from "@/components/ui";

export default function AttendancePage() {
  const toast = useToast();
  const [f, setF] = useState({ from: today(), to: today(), deviceId: "", q: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [devices, setDevices] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [manual, setManual] = useState(false);
  const [importing, setImporting] = useState(false);

  const qs = new URLSearchParams({ ...f, page: String(page), limit: "50" }).toString();
  const load = useCallback(async () => {
    const r = await apiFetch(`/api/logs?${qs}`);
    if (r.ok) setData(r);
  }, [qs]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    apiFetch("/api/devices").then((r) => r.ok && setDevices(r.devices));
    apiFetch("/api/employees").then((r) => r.ok && setEmployees(r.employees));
  }, []);

  const set = (k) => (e) => { setPage(1); setF({ ...f, [k]: e.target.value }); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  const del = async (row) => {
    if (!confirm(`Delete this ${row.source} punch for ${row.enroll_no} at ${row.punch_time}?`)) return;
    const r = await apiFetch(`/api/logs?id=${row.id}`, { method: "DELETE" });
    toast(r.ok ? "Punch deleted" : r.error, r.ok ? "success" : "error");
    load();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Attendance logs</h1>
          <p>Raw punches collected from all devices, plus manual entries.</p>
        </div>
        <div className="row">
          <a className="btn" href={`/api/logs?${new URLSearchParams({ ...f, format: "csv" })}`}>Export CSV</a>
          <button className="btn" onClick={() => setImporting(true)}>Import punches</button>
          <button className="btn primary" onClick={() => setManual(true)}>+ Manual punch</button>
        </div>
      </div>

      <div className="filters">
        <Field label="From"><input type="date" value={f.from} onChange={set("from")} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={set("to")} /></Field>
        <Field label="Device">
          <select value={f.deviceId} onChange={set("deviceId")}>
            <option value="">All devices</option>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Employee"><input placeholder="Name or enroll no" value={f.q} onChange={set("q")} /></Field>
        {data && <span className="muted" style={{ paddingBottom: 8 }}>{data.total} punch(es)</span>}
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Punch time</th><th>Enroll</th><th>Employee</th><th>Department</th><th>Punch type</th><th>Verified by</th><th>Device</th><th>Source</th><th></th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={9} className="empty">Loading…</td></tr>}
            {data?.rows.length === 0 && <tr><td colSpan={9} className="empty">No punches for these filters</td></tr>}
            {data?.rows.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.punch_time}</td>
                <td className="mono">{r.enroll_no}</td>
                <td>{r.employee_name || <span className="muted">Unknown</span>}</td>
                <td>{r.department || <span className="muted">-</span>}</td>
                <td><PunchType t={r.punch_type} /></td>
                <td>{r.verify || <span className="muted">-</span>}</td>
                <td>{r.device_name || <span className="muted">-</span>}</td>
                <td><span className={`badge ${r.source === "manual" || r.source === "import" ? "amber" : r.source === "push" ? "blue" : ""}`}>{r.source}</span>{r.note && <span className="muted small"> {r.note}</span>}</td>
                <td className="num"><button className="btn sm danger" onClick={() => del(r)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button className="btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Prev</button>
        <span className="muted">Page {page} of {pages}</span>
        <button className="btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next ›</button>
      </div>

      {manual && <ManualPunch employees={employees} onClose={() => setManual(false)} onSaved={() => { setManual(false); load(); }} />}
      {importing && <ImportPunches devices={devices} onClose={() => setImporting(false)} onImported={load} />}
    </>
  );
}

function ImportPunches({ devices, onClose, onImported }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [file, setFile] = useState(null);
  const [create, setCreate] = useState(true);
  const [upload, setUpload] = useState(true);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const run = async () => {
    if (!file) return toast("Choose an Excel (.xlsx) or CSV file", "error");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("createEmployees", create ? "1" : "0");
    fd.append("uploadNew", upload ? "1" : "0");
    fd.append("deviceIds", JSON.stringify(sel));
    let r;
    try {
      const res = await fetch("/api/logs/import", { method: "POST", body: fd });
      r = await res.json();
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
            or separate <b>Date</b> and <b>Time</b> columns. Optional: Name, Department, Punch Type (In/Out/Break In/Break Out),
            Device, Note. Punches already in the app are skipped.
          </p>
          <div className="row" style={{ marginBottom: 14 }}>
            <span className="small muted">Sample file:</span>
            <a className="btn sm" href="/api/logs/import?format=xlsx">Download Excel sample</a>
            <a className="btn sm" href="/api/logs/import?format=csv">Download CSV sample</a>
          </div>
          <input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <label className="check" style={{ marginTop: 16 }}>
            <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
            Create employees that don&apos;t exist yet (uses Name and Department from the file)
          </label>
          {create && (
            <label className="check" style={{ marginTop: 8, paddingLeft: 24 }}>
              <input type="checkbox" checked={upload} onChange={(e) => setUpload(e.target.checked)} disabled={!sdkDevices.length} />
              Also add the new employees to the devices
            </label>
          )}
          {create && upload && sdkDevices.length > 0 && (
            <div className="grid" style={{ gap: 6, marginTop: 8, paddingLeft: 48 }}>
              {sdkDevices.map((d) => (
                <label key={d.id} className="check">
                  <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                  <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
                </label>
              ))}
            </div>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Dates like 24/11/2026 are read day-first. Imported punches show as source “import” and count in all reports.
          </p>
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
