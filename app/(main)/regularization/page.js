"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast, today, setQuery } from "@/components/ui";
import { StatusTabs, RequestStatus, Person, EmployeePicker, DecisionDialog, Decision, SimplePager, fmtDate } from "@/components/approvals";
import Icon from "@/components/icons";

const KINDS = {
  missed_in: "Missed punch-in",
  missed_out: "Missed punch-out",
  missed_both: "Missed both punches",
  wrong_time: "Wrong punch time",
  on_duty: "On duty / field work",
};
const NEEDS = {
  missed_in: { in: true, out: false }, missed_out: { in: false, out: true }, missed_both: { in: true, out: true },
  wrong_time: { in: true, out: false, outOptional: true }, on_duty: { in: true, out: true },
};

export default function RegularizationPage() {
  const [f, setF] = useState(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [decision, setDecision] = useState(null);
  const [sel, setSel] = useState(() => new Set());

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setF({ status: p.get("status") ?? "pending", q: p.get("q") || "", kind: p.get("kind") || "", from: p.get("from") || "", to: p.get("to") || "" });
  }, []);

  const load = useCallback(async () => {
    if (!f) return;
    const r = await apiFetch(`/api/regularizations?${new URLSearchParams({ ...f, page: String(page) })}`);
    if (r.ok) { setData(r); setError(""); } else setError(r.error || "Could not load requests");
  }, [f, page]);
  useEffect(() => {
    if (!f) return;
    setQuery(f);
    const t = setTimeout(load, 180);
    return () => clearTimeout(t);
  }, [load, f]);

  const set = (patch) => { setPage(1); setSel(new Set()); setF((x) => ({ ...x, ...patch })); };
  const filtersOn = f && (f.q || f.kind || f.from || f.to);
  const pendingRows = (data?.rows || []).filter((r) => r.status === "pending");
  const allSel = pendingRows.length > 0 && pendingRows.every((r) => sel.has(r.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const describe = (r) => <><b>{r.employee_name}</b> · {fmtDate(r.date, { day: "numeric", month: "short" })} · {KINDS[r.kind]} {times(r)}</>;

  if (!f) return null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Regularization</h1>
          <p>Fix missed or wrong punches. Approving adds the requested times as manual punches, so reports update automatically.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />New request</button>
      </div>

      <StatusTabs value={f.status} counts={data?.counts} onChange={(s) => set({ status: s })} />

      <div className="emp-filters">
        <div className="input-icon">
          <Icon name="search" size={15} />
          <input placeholder="Employee, code or department" value={f.q} onChange={(e) => set({ q: e.target.value })} style={{ width: 240 }} aria-label="Search employee" />
        </div>
        <select value={f.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Request type" className={f.kind ? "on" : ""}>
          <option value="">All request types</option>
          {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span className="muted small">Attendance date</span>
        <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} aria-label="From" />
        <input type="date" value={f.to} min={f.from} onChange={(e) => set({ to: e.target.value })} aria-label="To" />
        {filtersOn && <button className="btn ghost sm" onClick={() => set({ q: "", kind: "", from: "", to: "" })}><Icon name="x" size={14} />Clear</button>}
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
        <div className="card state-card error"><Icon name="alert" size={22} /><div><b>Couldn't load requests</b><p>{error}</p></div><button className="btn" onClick={load}>Retry</button></div>
      ) : !data ? (
        <div className="card">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton" style={{ height: 30, marginBottom: 10 }} />)}</div>
      ) : data.rows.length === 0 ? (
        <div className="card state-card">
          <Icon name="edit" size={22} />
          <div>
            <b>{filtersOn ? "No requests match these filters" : f.status === "pending" ? "Nothing waiting for approval" : "No regularization requests here yet"}</b>
            <p>{filtersOn ? "Try clearing the search, type or dates." : "Create a request when someone forgot to punch or punched at the wrong time."}</p>
          </div>
          {filtersOn ? <button className="btn" onClick={() => set({ q: "", kind: "", from: "", to: "" })}>Clear filters</button>
            : <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />New request</button>}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="req-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>{pendingRows.length > 0 && <input type="checkbox" checked={allSel} aria-label="Select all pending"
                  onChange={() => setSel(allSel ? new Set() : new Set(pendingRows.map((r) => r.id)))} />}</th>
                <th>Employee</th><th>Date</th><th>Request</th><th>Requested times</th><th>Reason</th><th>Status</th><th>Decision</th><th style={{ width: 170 }} />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className={sel.has(r.id) ? "sel" : ""}>
                  <td>{r.status === "pending" && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select request ${r.id}`} />}</td>
                  <td><Person name={r.employee_name} code={r.enroll_no} sub={r.department} /></td>
                  <td><b style={{ fontWeight: 550 }}>{fmtDate(r.date, { weekday: "short", day: "numeric", month: "short" })}</b></td>
                  <td>{KINDS[r.kind] || r.kind}</td>
                  <td className="tnum">{times(r)}</td>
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
                        title={r.status === "approved" ? "Cancel and remove the added punches" : "Cancel request"} aria-label="Cancel request"
                        onClick={() => setDecision({ action: "cancel", items: [r] })}><Icon name="x" size={15} /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SimplePager data={data} page={page} setPage={setPage} />

      {creating && <NewRequest onClose={() => setCreating(false)} onSaved={() => { setCreating(false); set({ status: "pending" }); load(); }} />}
      {decision && <DecisionDialog {...decision} endpoint="/api/regularizations" describe={describe} onClose={() => setDecision(null)}
        onDone={() => { setDecision(null); setSel(new Set()); load(); window.dispatchEvent(new Event("approvals-changed")); }} />}
    </>
  );
}

const times = (r) => [r.in_time && `In ${r.in_time}`, r.out_time && `Out ${r.out_time}`].filter(Boolean).join(" · ") || "—";

function NewRequest({ onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ employee_id: "", date: yesterday(), kind: "missed_out", in_time: "", out_time: "", reason: "" });
  const [punches, setPunches] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const need = NEEDS[f.kind];

  // show what the devices already recorded for that day
  useEffect(() => {
    setPunches(null);
    if (!f.employee_id || !f.date) return;
    let alive = true;
    (async () => {
      const emp = await apiFetch(`/api/employees/${f.employee_id}`);
      if (!emp.ok || !alive) return;
      const r = await apiFetch(`/api/logs?${new URLSearchParams({ enroll: emp.employee.enroll_no, from: f.date, to: f.date, limit: "50" })}`);
      if (alive) setPunches(r.ok ? r.rows.slice().reverse() : []);
    })();
    return () => { alive = false; };
  }, [f.employee_id, f.date]);

  const save = async () => {
    setBusy(true);
    const r = await apiFetch("/api/regularizations", { method: "POST", data: { ...f, in_time: need.in ? f.in_time : "", out_time: need.out || need.outOptional ? f.out_time : "" } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast("Regularization request added", "success");
    window.dispatchEvent(new Event("approvals-changed"));
    onSaved();
  };

  return (
    <Modal title="New regularization request" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Submit request"}</button></>}>
      <div className="form-grid">
        <Field label="Employee"><EmployeePicker value={f.employee_id} onChange={(id) => setF((x) => ({ ...x, employee_id: id }))} autoFocus /></Field>
        <Field label="Attendance date"><input type="date" value={f.date} max={today()} onChange={set("date")} /></Field>
      </div>

      <div className="punch-peek">
        <span className="muted small">Punches recorded that day:</span>{" "}
        {!f.employee_id ? <span className="muted small">pick an employee</span>
          : punches === null ? <span className="spinner" />
          : punches.length === 0 ? <span className="badge red">None</span>
          : punches.map((p) => <span key={p.id} className="badge" title={p.device_name || p.source}>{p.punch_time.slice(11, 16)}</span>)}
      </div>

      <Field label="What needs fixing?">
        <div className="kind-grid">
          {Object.entries(KINDS).map(([k, l]) => (
            <label key={k} className={`kind-opt${f.kind === k ? " on" : ""}`}>
              <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={set("kind")} />{l}
            </label>
          ))}
        </div>
      </Field>
      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field label={f.kind === "wrong_time" ? "Correct in time" : "In time"} hint={need.in ? "Required" : "Not needed for this request"}>
          <input type="time" value={f.in_time} disabled={!need.in} onChange={set("in_time")} />
        </Field>
        <Field label={f.kind === "wrong_time" ? "Correct out time" : "Out time"} hint={need.out ? "Required" : need.outOptional ? "Optional" : "Not needed for this request"}>
          <input type="time" value={f.out_time} disabled={!need.out && !need.outOptional} onChange={set("out_time")} />
        </Field>
      </div>
      <Field label="Reason"><textarea rows={3} value={f.reason} onChange={set("reason")} placeholder="e.g. Forgot to punch out, device was offline, client visit" /></Field>
    </Modal>
  );
}

const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
