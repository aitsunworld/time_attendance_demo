"use client";
import { useEffect, useState } from "react";
import { apiFetch, Field, StatusBadge, useToast, today } from "@/components/ui";

export default function ReportsPage() {
  const [tab, setTab] = useState("daily");
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  useEffect(() => {
    apiFetch("/api/employees").then((r) => {
      if (r.ok) { setEmployees(r.employees); setDepartments(r.departments); }
    });
  }, []);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p>In/out, working hours, late arrivals and monthly attendance calculated from shift rules.</p>
        </div>
      </div>
      <div className="tabs">
        <button className={tab === "daily" ? "active" : ""} onClick={() => setTab("daily")}>Daily attendance</button>
        <button className={tab === "monthly" ? "active" : ""} onClick={() => setTab("monthly")}>Monthly summary</button>
        <button className={tab === "register" ? "active" : ""} onClick={() => setTab("register")}>Muster roll</button>
      </div>
      {tab === "daily" && <Daily employees={employees} departments={departments} />}
      {tab !== "daily" && <Monthly employees={employees} departments={departments} register={tab === "register"} />}
    </>
  );
}

function Daily({ employees, departments }) {
  const toast = useToast();
  const [f, setF] = useState({ from: today(), to: today(), department: "", employeeId: "", status: "" });
  const [rows, setRows] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const qs = new URLSearchParams({ type: "daily", ...f }).toString();

  useEffect(() => {
    let alive = true;
    setRows(null);
    apiFetch(`/api/reports?${qs}`).then((r) => {
      if (!alive) return;
      if (r.ok) setRows(r.rows);
      else { setRows([]); toast(r.error, "error"); }
    });
    return () => { alive = false; };
  }, [qs, toast]);

  const sum = (fn) => (rows || []).filter(fn).length;

  return (
    <>
      <div className="filters">
        <Field label="From"><input type="date" value={f.from} onChange={set("from")} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={set("to")} /></Field>
        <Filters f={f} set={set} employees={employees} departments={departments} />
        <Field label="Status">
          <select value={f.status} onChange={set("status")}>
            <option value="">All</option>
            <option>Present</option><option>Absent</option><option>Half Day</option><option>Missing Out</option>
            <option value="late">Late</option><option>Holiday</option><option>Weekly Off</option>
          </select>
        </Field>
        <a className="btn" href={`/api/reports?${qs}&format=csv`}>Export CSV</a>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      {rows && (
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="badge green">Present {sum((r) => r.status === "Present")}</span>
          <span className="badge amber">Half day {sum((r) => r.status === "Half Day")}</span>
          <span className="badge amber">Missing out {sum((r) => r.status === "Missing Out")}</span>
          <span className="badge red">Absent {sum((r) => r.status === "Absent")}</span>
          <span className="badge">Late {sum((r) => r.late_minutes > 0)}</span>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Date</th><th>Enroll</th><th>Name</th><th>Department</th><th>Shift</th><th>In</th><th>Out</th>
              <th className="num">Hours</th><th className="num">Late</th><th className="num">Early out</th><th className="num">OT</th><th>Status</th><th>Punches</th></tr>
          </thead>
          <tbody>
            {!rows && <tr><td colSpan={13} className="empty">Calculating…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={13} className="empty">No records</td></tr>}
            {rows?.map((r) => (
              <tr key={`${r.date}-${r.employee_id}`}>
                <td className="mono">{r.date}</td>
                <td className="mono">{r.enroll_no}</td>
                <td><b>{r.name}</b></td>
                <td>{r.department}</td>
                <td>{r.shift}</td>
                <td className="mono">{r.first_in}</td>
                <td className="mono">{r.last_out}</td>
                <td className="num mono">{r.work_minutes ? r.work_hours : ""}</td>
                <td className="num mono" style={{ color: "var(--red)" }}>{r.late}</td>
                <td className="num mono" style={{ color: "var(--amber)" }}>{r.early}</td>
                <td className="num mono" style={{ color: "var(--green)" }}>{r.overtime}</td>
                <td><StatusBadge status={r.status} /></td>
                <td className="mono small muted">{r.punches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Filters({ f, set, employees, departments }) {
  return (
    <>
      <Field label="Department">
        <select value={f.department} onChange={set("department")}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </select>
      </Field>
      <Field label="Employee">
        <select value={f.employeeId} onChange={set("employeeId")}>
          <option value="">All employees</option>
          {employees.map((e) => <option key={e.id} value={e.id}>{e.enroll_no} – {e.name}</option>)}
        </select>
      </Field>
    </>
  );
}

function Monthly({ employees, departments, register }) {
  const toast = useToast();
  const [f, setF] = useState({ month: today().slice(0, 7), department: "", employeeId: "" });
  const [data, setData] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const qs = new URLSearchParams({ type: "monthly", ...f }).toString();

  useEffect(() => {
    let alive = true;
    setData(null);
    apiFetch(`/api/reports?${qs}`).then((r) => {
      if (!alive) return;
      if (r.ok) setData(r);
      else toast(r.error, "error");
    });
    return () => { alive = false; };
  }, [qs, toast]);

  const days = data?.rows[0]?.days || [];

  return (
    <>
      <div className="filters">
        <Field label="Month"><input type="month" value={f.month} onChange={set("month")} /></Field>
        <Filters f={f} set={set} employees={employees} departments={departments} />
        <a className="btn" href={`/api/reports?${qs}&format=csv`}>Export CSV</a>
        <button className="btn" onClick={() => window.print()}>Print</button>
      </div>
      {register && <p className="muted small">P = Present · A = Absent · HD = Half day · MO = Missing out punch · H = Holiday · WO = Weekly off</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Enroll</th><th>Name</th>
              {register ? days.map((d) => <th key={d.date} className="code-cell">{d.date.slice(8)}</th>) : <><th>Department</th></>}
              <th className="num">P</th><th className="num">HD</th><th className="num">MO</th><th className="num">A</th>
              {!register && <><th className="num">Hol</th><th className="num">WO</th><th className="num">Late days</th><th className="num">Late total</th><th className="num">Hours</th><th className="num">OT</th></>}
              <th className="num">Payable</th>
            </tr>
          </thead>
          <tbody>
            {!data && <tr><td colSpan={40} className="empty">Calculating…</td></tr>}
            {data?.rows.length === 0 && <tr><td colSpan={40} className="empty">No employees</td></tr>}
            {data?.rows.map((r) => (
              <tr key={r.employee_id}>
                <td className="mono">{r.enroll_no}</td>
                <td><b>{r.name}</b></td>
                {register ? r.days.map((d) => <td key={d.date} className={`code-cell code-${d.code}`}>{d.code}</td>) : <td>{r.department}</td>}
                <td className="num">{r.present}</td>
                <td className="num">{r.half_day}</td>
                <td className="num">{r.missing_out}</td>
                <td className="num">{r.absent}</td>
                {!register && <>
                  <td className="num">{r.holidays}</td>
                  <td className="num">{r.weekly_off}</td>
                  <td className="num">{r.late_days}</td>
                  <td className="num mono">{r.total_late}</td>
                  <td className="num mono">{r.total_hours}</td>
                  <td className="num mono">{r.total_overtime}</td>
                </>}
                <td className="num"><b>{r.payable_days}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
