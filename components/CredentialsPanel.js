"use client";
// Credentials (cards, PINs, fingerprint/face slot references) and lifecycle status for one person.
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Field, useToast, when } from "./ui";
import Icon from "./icons";

const TYPE = {
  RFID_CARD: { label: "RFID card", icon: "key" },
  PIN: { label: "PIN", icon: "shield" },
  FINGERPRINT: { label: "Fingerprint", icon: "fingerprint" },
  FACE: { label: "Face", icon: "users" },
  QR_CODE: { label: "QR code", icon: "search" },
  BLE: { label: "Mobile BLE/NFC", icon: "devices" },
};
const STATUS_TONE = { ACTIVE: "green", REVOKED: "", EXPIRED: "amber", LOST: "red" };

export function CredentialsPanel({ employeeId }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [devices, setDevices] = useState([]);
  const load = useCallback(async () => {
    const r = await apiFetch(`/api/employees/${employeeId}/credentials`);
    if (r.ok) { setD(r); setError(""); } else setError(r.error);
  }, [employeeId]);
  useEffect(() => { load(); apiFetch("/api/devices").then((r) => r.ok && setDevices(r.devices)); }, [load]);

  const change = async (c, status) => {
    const label = { REVOKED: "Revoke", LOST: "Mark as lost", EXPIRED: "Mark as expired" }[status];
    if (!confirm(`${label} this ${TYPE[c.credential_type]?.label || c.credential_type}?${c.credential_type === "RFID_CARD" ? "\nThe card is removed from the employee; upload to devices to apply it on the terminals." : ""}`)) return;
    const r = await apiFetch(`/api/credentials/${c.id}`, { method: "POST", data: { status } });
    toast(r.ok ? "Credential updated" : r.error, r.ok ? "success" : "error");
    load();
  };

  if (error) return <div className="dev-alert red"><Icon name="alert" size={15} /><span>{error}</span></div>;
  if (!d) return <div className="skeleton" style={{ height: 120 }} />;
  const active = d.credentials.filter((c) => c.status === "ACTIVE");
  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <span className="muted small">{active.length} active · {d.credentials.length - active.length} inactive</span>
        {!adding && <button className="btn sm primary" onClick={() => setAdding(true)}><Icon name="plus" size={14} />Add credential</button>}
      </div>
      {adding && <AddCredential employeeId={employeeId} devices={devices} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {d.credentials.length === 0 && !adding && (
        <div className="empty-mini"><Icon name="key" size={22} /><b>No credentials yet</b><span>Add a card, PIN, or the device slot of an enrolled fingerprint or face.</span></div>
      )}
      <div className="doc-list">
        {d.credentials.map((c) => (
          <div key={c.id} className="doc-item" style={c.status !== "ACTIVE" ? { opacity: 0.65 } : undefined}>
            <span className="doc-ic"><Icon name={TYPE[c.credential_type]?.icon || "key"} size={17} /></span>
            <div className="doc-main">
              <div className="row" style={{ gap: 6 }}>
                <b>{TYPE[c.credential_type]?.label || c.credential_type}</b>
                {c.badge_number && <span className="mono">{c.badge_number}</span>}
                {c.hardware_slot_id !== null && c.hardware_slot_id !== undefined && <span className="badge">slot {c.hardware_slot_id}</span>}
                <span className={`badge ${STATUS_TONE[c.status] || ""}`}>{c.status.toLowerCase()}</span>
              </div>
              <div className="muted small">
                {[c.format_standard, c.device_name && `enrolled on ${c.device_name}`, `added ${when(c.created_at).rel}`, c.expires_at && `expires ${c.expires_at.slice(0, 10)}`].filter(Boolean).join(" · ")}
              </div>
            </div>
            {c.status === "ACTIVE" && (
              <div className="doc-actions">
                <button className="btn sm" onClick={() => change(c, "REVOKED")}>Revoke</button>
                {c.credential_type === "RFID_CARD" && <button className="btn sm ghost" onClick={() => change(c, "LOST")}>Lost</button>}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}><Icon name="shield" size={13} style={{ verticalAlign: "-2px" }} /> Fingerprint and face are recorded by device slot only; templates stay on the terminals. PINs are stored as a one-way hash.</p>
    </>
  );
}

function AddCredential({ employeeId, devices, onCancel, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ credential_type: "RFID_CARD", badge_number: "", pin: "", hardware_slot_id: "", format_standard: "", enrolled_device_id: "", expires_at: "" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const t = f.credential_type;
  const save = async () => {
    setBusy(true);
    const r = await apiFetch(`/api/employees/${employeeId}/credentials`, { method: "POST", data: f });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast("Credential added", "success");
    onSaved();
  };
  return (
    <div className="card inline-form">
      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <Field label="Type">
          <select value={t} onChange={set("credential_type")}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        </Field>
        {t === "PIN" ? <Field label="PIN" hint="1–8 digits, stored hashed"><input type="password" inputMode="numeric" autoComplete="new-password" value={f.pin} onChange={set("pin")} /></Field>
          : t === "FINGERPRINT" || t === "FACE" ? <Field label={t === "FACE" ? "Face index" : "Finger index"} hint={t === "FACE" ? "Usually 50" : "0–9, as on the terminal"}><input type="number" min={0} max={99} value={f.hardware_slot_id} onChange={set("hardware_slot_id")} /></Field>
          : <Field label={t === "RFID_CARD" ? "Card number" : "Code / token ID"} hint={t === "RFID_CARD" ? "Replaces the current card" : undefined}><input value={f.badge_number} onChange={set("badge_number")} inputMode={t === "RFID_CARD" ? "numeric" : undefined} /></Field>}
        <Field label="Enrolled on device"><select value={f.enrolled_device_id} onChange={set("enrolled_device_id")}><option value="">—</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Format" hint="e.g. WIEGAND_26, MIFARE_UID, ZK_V10"><input value={f.format_standard} onChange={set("format_standard")} /></Field>
        <Field label="Expires"><input type="date" value={f.expires_at} onChange={set("expires_at")} /></Field>
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
        <button className="btn sm primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Add credential"}</button>
      </div>
    </div>
  );
}

const LIFE = {
  ACTIVE: { label: "Active", tone: "green" },
  SUSPENDED: { label: "Suspended", tone: "amber" },
  TERMINATED: { label: "Terminated", tone: "red" },
};

// Lifecycle status with the device side effects explained before confirming
export function LifecycleControl({ employee, onChanged }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const cur = employee.lifecycle_status || (employee.active ? "ACTIVE" : "SUSPENDED");
  const go = async (status) => {
    const msg = {
      SUSPENDED: `Suspend ${employee.name}? They are disabled on every terminal (templates are kept) and left out of attendance until reactivated.`,
      TERMINATED: `Terminate ${employee.name}? They are disabled on every terminal, all active cards/PINs are revoked and ID ${employee.enroll_no} is blocked so devices can't re-create them.`,
      ACTIVE: `Reactivate ${employee.name}? The ID is unblocked and they are re-enabled on the terminals. Revoked cards stay revoked.`,
    }[status];
    if (!confirm(msg)) return;
    setBusy(true);
    const r = await apiFetch(`/api/employees/${employee.id}`, { method: "POST", data: { action: "lifecycle", status } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(`${LIFE[status].label}${r.devices?.length ? ` · updating ${r.devices.length} device(s) in the background` : ""}${r.credentialsRevoked ? ` · ${r.credentialsRevoked} credential(s) revoked` : ""}`, "success");
    onChanged?.();
  };
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className={`badge ${LIFE[cur]?.tone || ""}`}>{LIFE[cur]?.label || cur}</span>
      {cur !== "ACTIVE" && <button className="btn sm" disabled={busy} onClick={() => go("ACTIVE")}>Reactivate</button>}
      {cur === "ACTIVE" && <button className="btn sm" disabled={busy} onClick={() => go("SUSPENDED")}>Suspend</button>}
      {cur !== "TERMINATED" && <button className="btn sm danger" disabled={busy} onClick={() => go("TERMINATED")}>Terminate</button>}
    </div>
  );
}
