"use client";
// Shared pieces for request/approval screens (leave, regularization).
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Modal, Field, useToast, initials, when } from "./ui";
import { avatarColor } from "./Topbar";
import Icon from "./icons";

export const STATUS = {
  pending: { label: "Pending", badge: "amber", icon: "clock" },
  approved: { label: "Approved", badge: "green", icon: "check" },
  rejected: { label: "Rejected", badge: "red", icon: "x" },
  cancelled: { label: "Cancelled", badge: "", icon: "x" },
};

export function RequestStatus({ status }) {
  const s = STATUS[status] || { label: status, badge: "" };
  return <span className={`badge ${s.badge}`}><Icon name={s.icon || "check"} size={12} />{s.label}</span>;
}

export function StatusTabs({ value, counts, onChange }) {
  const tabs = [["pending", "Pending"], ["approved", "Approved"], ["rejected", "Rejected"], ["cancelled", "Cancelled"], ["", "All"]];
  const all = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  return (
    <div className="tabs">
      {tabs.map(([k, l]) => {
        const n = k ? counts?.[k] : all;
        return (
          <button key={k || "all"} className={value === k ? "active" : ""} onClick={() => onChange(k)}>
            {l}{n !== undefined && <span className={`badge ${k === "pending" && n ? "amber" : ""}`} style={{ marginLeft: 6 }}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Person({ name, code, sub }) {
  return (
    <Link href={`/employees?code=${encodeURIComponent(code)}&status=all`} className="person" style={{ color: "inherit" }}>
      <span className="avatar" style={{ width: 30, height: 30, fontSize: 11, background: avatarColor(name) }}>{initials(name)}</span>
      <div><b>{name}</b><span>#{code}{sub ? ` · ${sub}` : ""}</span></div>
    </Link>
  );
}

// Searchable employee picker (type a name or code)
export function EmployeePicker({ value, onChange, autoFocus }) {
  const [list, setList] = useState([]);
  const [text, setText] = useState("");
  useEffect(() => { apiFetch("/api/employees?status=working&sort=name").then((r) => r.ok && setList(r.employees)); }, []);
  useEffect(() => {
    const e = list.find((x) => x.id === Number(value));
    if (e) setText(`${e.name} (${e.enroll_no})`);
  }, [list, value]);
  const pick = (t) => {
    setText(t);
    const m = /\((\w+)\)\s*$/.exec(t);
    const e = m ? list.find((x) => x.enroll_no === m[1]) : list.find((x) => x.enroll_no === t.trim());
    onChange(e ? e.id : "");
  };
  return (
    <>
      <input list="emp-picker" value={text} onChange={(e) => pick(e.target.value)} placeholder="Type a name or code" autoFocus={autoFocus} />
      <datalist id="emp-picker">{list.map((e) => <option key={e.id} value={`${e.name} (${e.enroll_no})`}>{e.department || ""}</option>)}</datalist>
    </>
  );
}

// Approve / reject / cancel with an optional (reject: required) note.
export function DecisionDialog({ action, items, endpoint, describe, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cfg = {
    approve: { title: "Approve", done: "Approved", button: "Approve", cls: "primary", hint: "Optional note for the employee." },
    reject: { title: "Reject", done: "Rejected", button: "Reject", cls: "danger", hint: "Tell the employee why (required)." },
    cancel: { title: "Cancel", done: "Cancelled", button: "Cancel request", cls: "danger", hint: "Optional reason." },
  }[action];
  const run = async () => {
    if (action === "reject" && !note.trim()) return toast("Add a reason for rejecting", "error");
    setBusy(true);
    let ok = 0;
    const errors = [];
    for (const it of items) {
      const r = await apiFetch(`${endpoint}/${it.id}`, { method: "POST", data: { action, note } });
      if (r.ok) ok++; else errors.push(`#${it.id}: ${r.error}`);
    }
    setBusy(false);
    if (ok) toast(`${cfg.done} ${ok} request${ok > 1 ? "s" : ""}`, "success");
    errors.forEach((e) => toast(e, "error"));
    onDone();
  };
  return (
    <Modal title={`${cfg.title} ${items.length > 1 ? `${items.length} requests` : "request"}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Back</button><button className={`btn ${cfg.cls}`} disabled={busy} onClick={run}>{busy ? "Saving…" : cfg.button}</button></>}>
      <div className="decision-list">
        {items.slice(0, 6).map((it) => <div key={it.id}>{describe(it)}</div>)}
        {items.length > 6 && <div className="muted small">…and {items.length - 6} more</div>}
      </div>
      <Field label={action === "reject" ? "Reason" : "Note"} hint={cfg.hint}>
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}

export function Decision({ r }) {
  if (!r.decided_at) return <span className="muted small">Requested {when(r.created_at).rel}{r.created_by ? ` by ${r.created_by}` : ""}</span>;
  return (
    <div className="small">
      <span className="muted">{STATUS[r.status]?.label} by {r.decided_by || "—"} · {when(r.decided_at).rel}</span>
      {r.decision_note && <div className="decision-note" title={r.decision_note}>“{r.decision_note}”</div>}
    </div>
  );
}

export function SimplePager({ data, page, setPage }) {
  if (!data || data.total <= data.limit) return null;
  const pages = Math.ceil(data.total / data.limit);
  return (
    <div className="pager-bar">
      <span className="muted">Showing <b className="tnum" style={{ color: "var(--text)" }}>{(page - 1) * data.limit + 1}–{Math.min(data.total, page * data.limit)}</b> of <b className="tnum" style={{ color: "var(--text)" }}>{data.total}</b></span>
      <div style={{ flex: 1 }} />
      <div className="pages">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
        <span className="muted tnum" style={{ padding: "0 8px" }}>Page {page} of {pages}</span>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
      </div>
    </div>
  );
}

export const fmtDate = (d, opts = { day: "numeric", month: "short", year: "numeric" }) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, opts);
