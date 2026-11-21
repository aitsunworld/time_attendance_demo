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
    // ?enroll=123 (from the employee page): that employee's punches over the last 90 days
    const enroll = new URLSearchParams(window.location.search).get("enroll");
    if (enroll) {
      const d = new Date();
      d.setDate(d.getDate() - 89);
      const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      setF((x) => ({ ...x, from, q: enroll }));
    }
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
                <td><span className={`badge ${r.source === "manual" ? "amber" : r.source === "push" ? "blue" : ""}`}>{r.source}</span>{r.note && <span className="muted small"> {r.note}</span>}</td>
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
    </>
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
