"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast } from "@/components/ui";

const EMPTY = { name: "", start_time: "09:00", end_time: "18:00", grace_minutes: 10, early_minutes: 10, half_day_hours: 4, full_day_hours: 8 };

export default function ShiftsPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [hol, setHol] = useState({ date: "", name: "" });

  const load = useCallback(async () => {
    const r = await apiFetch("/api/shifts");
    if (r.ok) setData(r);
  }, []);
  useEffect(() => { load(); }, [load]);

  const post = async (payload, msg) => {
    const r = await apiFetch("/api/shifts", { method: "POST", data: payload });
    toast(r.ok ? msg : r.error, r.ok ? "success" : "error");
    if (r.ok) load();
    return r.ok;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Shifts & holidays</h1>
          <p>Shift timings drive late, early-out, overtime and half-day calculation in reports.</p>
        </div>
        <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}>+ Add shift</button>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Shift</th><th>Start</th><th>End</th><th className="num">Grace (min)</th><th className="num">Early-out allowance</th><th className="num">Half day below (h)</th><th className="num">Employees</th><th></th></tr></thead>
          <tbody>
            {data?.shifts.map((s) => (
              <tr key={s.id}>
                <td><b>{s.name}</b></td>
                <td className="mono">{s.start_time}</td>
                <td className="mono">{s.end_time}</td>
                <td className="num">{s.grace_minutes}</td>
                <td className="num">{s.early_minutes}</td>
                <td className="num">{s.half_day_hours}</td>
                <td className="num">{s.employees}</td>
                <td className="num">
                  <button className="btn sm" onClick={() => setEditing({ ...s })}>Edit</button>{" "}
                  <button className="btn sm danger" onClick={() => confirm(`Delete shift ${s.name}? Employees on it will have no shift.`) && post({ kind: "shift", op: "delete", id: s.id }, "Shift deleted")}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 24 }}>
        <h2>Holidays</h2>
        <div className="filters">
          <Field label="Date"><input type="date" value={hol.date} onChange={(e) => setHol({ ...hol, date: e.target.value })} /></Field>
          <Field label="Holiday name"><input value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} placeholder="Independence Day" /></Field>
          <button className="btn primary" onClick={async () => (await post({ kind: "holiday", ...hol }, "Holiday saved")) && setHol({ date: "", name: "" })}>Add holiday</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Name</th><th></th></tr></thead>
            <tbody>
              {data?.holidays.length === 0 && <tr><td colSpan={3} className="empty">No holidays defined</td></tr>}
              {data?.holidays.map((h) => (
                <tr key={h.id}>
                  <td className="mono">{h.date}</td>
                  <td>{h.name}</td>
                  <td className="num"><button className="btn sm danger" onClick={() => post({ kind: "holiday", op: "delete", id: h.id }, "Holiday removed")}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal title={editing.id ? "Edit shift" : "Add shift"} onClose={() => setEditing(null)}
          footer={<>
            <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn primary" onClick={async () => (await post({ kind: "shift", op: editing.id ? "update" : "create", ...editing }, "Shift saved")) && setEditing(null)}>Save</button>
          </>}>
          <ShiftForm f={editing} setF={setEditing} />
        </Modal>
      )}
    </>
  );
}

function ShiftForm({ f, setF }) {
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="form-grid">
      <Field label="Shift name"><input value={f.name} onChange={set("name")} autoFocus /></Field>
      <Field label="Start time"><input type="time" value={f.start_time} onChange={set("start_time")} /></Field>
      <Field label="End time"><input type="time" value={f.end_time} onChange={set("end_time")} /></Field>
      <Field label="Grace minutes" hint="Late only after this"><input type="number" value={f.grace_minutes} onChange={set("grace_minutes")} /></Field>
      <Field label="Early-out allowance (min)"><input type="number" value={f.early_minutes} onChange={set("early_minutes")} /></Field>
      <Field label="Half day if worked less than (hours)"><input type="number" step="0.5" value={f.half_day_hours} onChange={set("half_day_hours")} /></Field>
    </div>
  );
}
