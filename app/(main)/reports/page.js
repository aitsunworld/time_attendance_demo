"use client";
import { useEffect, useState } from "react";
import { apiFetch, Field, StatusBadge, useToast, today } from "@/components/ui";
import { PeriodWiseReport, SummaryReport, WorkDurationReport, DetailedReport, CustomizeReport, MatrixReport } from "@/components/MonthlyReports";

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
        <button className={tab === "summary" ? "active" : ""} onClick={() => setTab("summary")}>Monthly Summary</button>
        <button className={tab === "period" ? "active" : ""} onClick={() => setTab("period")}>Monthly Period Wise</button>
        <button className={tab === "duration" ? "active" : ""} onClick={() => setTab("duration")}>Monthly Work Duration</button>
        <button className={tab === "detailed" ? "active" : ""} onClick={() => setTab("detailed")}>Monthly Detailed</button>
        <button className={tab === "customize" ? "active" : ""} onClick={() => setTab("customize")}>Monthly Customize</button>
        <button className={tab === "matrix" ? "active" : ""} onClick={() => setTab("matrix")}>Monthly Matrix</button>
      </div>
      {tab === "daily" && <Daily employees={employees} departments={departments} />}
      {tab !== "daily" && <MonthlyDetail key={tab} view={tab} employees={employees} departments={departments} />}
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

// view: summary | period | duration (Biomax-style monthly reports)
function MonthlyDetail({ employees, departments, view }) {
  const toast = useToast();
  const [f, setF] = useState({ month: today().slice(0, 7), department: "", employeeId: "" });
  const [data, setData] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const qs = new URLSearchParams({ type: "detail", ...f }).toString();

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

  return (
    <>
      <div className="filters">
        <Field label="Month"><input type="month" value={f.month} onChange={set("month")} /></Field>
        <Filters f={f} set={set} employees={employees} departments={departments} />
        <a className="btn" href={`/api/reports?${qs}&view=${view}&format=csv`}>Export CSV</a>
        <button className="btn primary" onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      {!data && <div className="card empty">Calculating…</div>}
      {data && data.rows.length === 0 && <div className="card empty">No active employees for these filters</div>}
      {data && data.rows.length > 0 && (
        view === "period" ? <PeriodWiseReport data={data} />
          : view === "duration" ? <WorkDurationReport data={data} />
          : view === "detailed" ? <DetailedReport data={data} />
          : view === "customize" ? <CustomizeReport data={data} />
          : view === "matrix" ? <MatrixReport data={data} />
            : <SummaryReport data={data} />
      )}
    </>
  );
}
