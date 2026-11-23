"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast, today, setQuery } from "@/components/ui";
import { StatusTabs, RequestStatus, Person, EmployeePicker, DecisionDialog, Decision, SimplePager, fmtDate } from "@/components/approvals";
import Icon from "@/components/icons";

const TYPE_TONE = { CL: "blue", SL: "violet", EL: "green", CO: "amber", LOP: "red" };

export default function LeavePage() {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState(false);
  const [decision, setDecision] = useState(null);
  const [sel, setSel] = useState(() => new Set());

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setF({ status: p.get("status") ?? "pending", q: p.get("q") || "", type: p.get("type") || "", from: p.get("from") || "", to: p.get("to") || "" });
  }, []);

  const load = useCallback(async () => {
    if (!f) return;
    const r = await apiFetch(`/api/leave?${new URLSearchParams({ ...f, page: String(page) })}`);
    if (r.ok) { setData(r); setError(""); } else setError(r.error || "Could not load leave requests");
  }, [f, page]);
  useEffect(() => {
    if (!f) return;
    setQuery(f);
    const t = setTimeout(load, 180);
    return () => clearTimeout(t);
  }, [load, f]);

  const set = (patch) => { setPage(1); setSel(new Set()); setF((x) => ({ ...x, ...patch })); };
  const filtersOn = f && (f.q || f.type || f.from || f.to);
  const pendingRows = (data?.rows || []).filter((r) => r.status === "pending");
  const allSel = pendingRows.length > 0 && pendingRows.every((r) => sel.has(r.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const describe = (r) => <><b>{r.employee_name}</b> · {r.type_code} · {range(r)} ({r.days} day{r.days === 1 ? "" : "s"})</>;

  if (!f) return null;
  const m = data?.month || {};

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leave</h1>
          <p>Leave requests and approvals. Days are counted without weekly offs and holidays.</p>
        </div>
        <button className="btn primary" onClick={() => setApplying(true)}><Icon name="plus" size={16} />Apply leave</button>
      </div>

      {data && (
        <div className="grid stats">
          <Tile label="Waiting for approval" value={data.counts.pending} tone={data.counts.pending ? "amber" : undefined} hint="pending requests" />
          <Tile label="On leave today" value={data.onLeaveToday.length} hint={data.onLeaveToday.slice(0, 3).map((x) => x.name).join(", ") || "Nobody"} />
          <Tile label="Approved this month" value={m.approved?.n || 0} hint={`${m.approved?.days || 0} day(s)`} tone="green" />
          <Tile label="Rejected this month" value={m.rejected?.n || 0} hint={`${m.cancelled?.n || 0} cancelled`} />
        </div>
      )}

      <StatusTabs value={f.status} counts={data?.counts} onChange={(s) => set({ status: s })} />

      <div className="emp-filters">
        <div className="input-icon">
          <Icon name="search" size={15} />
          <input placeholder="Employee, code or department" value={f.q} onChange={(e) => set({ q: e.target.value })} style={{ width: 240 }} aria-label="Search employee" />
        </div>
        <select value={f.type} onChange={(e) => set({ type: e.target.value })} aria-label="Leave type" className={f.type ? "on" : ""}>
          <option value="">All leave types</option>
          {(data?.types || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <span className="muted small">Between</span>
        <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} aria-label="From" />
        <input type="date" value={f.to} min={f.from} onChange={(e) => set({ to: e.target.value })} aria-label="To" />
        {filtersOn && <button className="btn ghost sm" onClick={() => set({ q: "", type: "", from: "", to: "" })}><Icon name="x" size={14} />Clear</button>}
      </div>

      {sel.size > 0 && (
        <div className="selbar">
          <b>{sel.size} selected</b>
          <button className="btn sm link" onClick={() => setSel(new Set())}>Clear</button>
          <div style={{ flex: 1 }} />
          <button className="btn sm primary" onClick={() => setDecision({ action: "approve", items: pendingRows.filter((r) => sel.has(r.id)) })}><Icon name="check" size={14} />Approve</button>
          <button className="btn sm danger" onClick={() => setDecision({ action: "reject", items: pendingRows.filter((r) => sel.has(r.id)) })}><Icon name="x" size={14} />Reject</button>
        </div>
      )}

      {error ? (
        <div className="card state-card error"><Icon name="alert" size={22} /><div><b>Couldn't load leave requests</b><p>{error}</p></div><button className="btn" onClick={load}>Retry</button></div>
      ) : !data ? (
        <div className="card">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" style={{ height: 30, marginBottom: 10 }} />)}</div>
      ) : data.rows.length === 0 ? (
        <div className="card state-card">
          <Icon name="calendar" size={24} />
          <div>
            <b>{filtersOn ? "No requests match these filters" : f.status === "pending" ? "No leave waiting for approval" : "No leave requests here yet"}</b>
            <p>{filtersOn ? "Try clearing the search, type or dates." : "Use Apply leave to record a request for an employee."}</p>
          </div>
          {filtersOn ? <button className="btn" onClick={() => set({ q: "", type: "", from: "", to: "" })}>Clear filters</button>
            : <button className="btn primary" onClick={() => setApplying(true)}><Icon name="plus" size={16} />Apply leave</button>}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="req-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>{pendingRows.length > 0 && <input type="checkbox" checked={allSel} aria-label="Select all pending"
                  onChange={() => setSel(allSel ? new Set() : new Set(pendingRows.map((r) => r.id)))} />}</th>
                <th>Employee</th><th>Type</th><th>Dates</th><th className="num">Days</th><th>Reason</th><th>Status</th><th>Decision</th><th style={{ width: 170 }} />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className={sel.has(r.id) ? "sel" : ""}>
                  <td>{r.status === "pending" && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select request ${r.id}`} />}</td>
                  <td><Person name={r.employee_name} code={r.enroll_no} sub={r.department} /></td>
                  <td><span className={`badge ${TYPE_TONE[r.type_code] || ""}`} title={r.type_name}>{r.type_code}</span><div className="muted small">{r.type_name}{!r.paid && " · unpaid"}</div></td>
                  <td><b style={{ fontWeight: 550 }}>{range(r)}</b>{r.half_day ? <div className="muted small">Half day</div> : null}</td>
                  <td className="num"><b>{r.days}</b></td>
                  <td className="req-reason" title={r.reason || ""}>{r.reason || <span className="muted">—</span>}</td>
                  <td><RequestStatus status={r.status} /></td>
                  <td><Decision r={r} /></td>
                  <td className="num">
                    {r.status === "pending" && <>
                      <button className="btn sm primary" onClick={() => setDecision({ action: "approve", items: [r] })}>Approve</button>{" "}
                      <button className="btn sm" onClick={() => setDecision({ action: "reject", items: [r] })}>Reject</button>
                    </>}
                    {(r.status === "pending" || r.status === "approved") && (
                      <button className="icon-btn" style={{ width: 30, height: 30, display: "inline-grid", marginLeft: 4, border: 0, background: "none" }}
                        title="Cancel request" aria-label="Cancel request" onClick={() => setDecision({ action: "cancel", items: [r] })}><Icon name="x" size={15} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SimplePager data={data} page={page} setPage={setPage} />

      {applying && <ApplyLeave types={data?.types || []} onClose={() => setApplying(false)} onSaved={() => { setApplying(false); set({ status: "pending" }); load(); }} />}
      {decision && <DecisionDialog {...decision} endpoint="/api/leave" describe={describe} onClose={() => setDecision(null)}
        onDone={() => { setDecision(null); setSel(new Set()); load(); window.dispatchEvent(new Event("approvals-changed")); }} />}
    </>
  );
}

const range = (r) => (r.from_date === r.to_date ? fmtDate(r.from_date, { weekday: "short", day: "numeric", month: "short" })
  : `${fmtDate(r.from_date, { day: "numeric", month: "short" })} – ${fmtDate(r.to_date, { day: "numeric", month: "short", year: "numeric" })}`);

function Tile({ label, value, hint, tone }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
      {hint && <div className="muted small" style={{ marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={hint}>{hint}</div>}
    </div>
  );
}

function ApplyLeave({ types, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ employee_id: "", leave_type_id: types[0]?.id || "", from_date: today(), to_date: today(), half_day: false, reason: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const single = f.from_date && f.from_date === f.to_date;
  const save = async () => {
    setBusy(true);
    const r = await apiFetch("/api/leave", { method: "POST", data: f });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(`Leave request added · ${r.days} day${r.days === 1 ? "" : "s"}`, "success");
    window.dispatchEvent(new Event("approvals-changed"));
    onSaved();
  };
  return (
    <Modal title="Apply leave" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Submit request"}</button></>}>
      <div className="form-grid">
        <Field label="Employee"><EmployeePicker value={f.employee_id} onChange={(id) => setF((x) => ({ ...x, employee_id: id }))} autoFocus /></Field>
        <Field label="Leave type">
          <select value={f.leave_type_id} onChange={set("leave_type_id")}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code}){!t.paid ? " – unpaid" : ""}</option>)}
          </select>
        </Field>
        <Field label="From"><input type="date" value={f.from_date} onChange={(e) => setF({ ...f, from_date: e.target.value, to_date: f.to_date < e.target.value ? e.target.value : f.to_date })} /></Field>
        <Field label="To"><input type="date" value={f.to_date} min={f.from_date} onChange={set("to_date")} /></Field>
      </div>
      <label className="check" style={{ marginTop: 14, opacity: single ? 1 : 0.5 }}>
        <input type="checkbox" checked={!!f.half_day && single} disabled={!single} onChange={set("half_day")} /> Half day {!single && <span className="muted small">(single day only)</span>}
      </label>
      <Field label="Reason"><textarea rows={3} value={f.reason} onChange={set("reason")} placeholder="Optional" /></Field>
      <p className="muted small" style={{ marginBottom: 0 }}>Weekly offs and holidays inside the range are not counted. Overlapping pending or approved leave is refused.</p>
    </Modal>
  );
}
