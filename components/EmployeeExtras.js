"use client";
// Documents and biometric-enrollment panels shown inside the employee profile drawer.
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Field, useToast, when, today } from "./ui";
import Icon from "./icons";

const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

function expiryState(d) {
  if (!d) return null;
  const days = Math.round((new Date(`${d}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 86400000);
  if (days < 0) return { tone: "red", label: `Expired ${fmtDate(d)}` };
  if (days <= 30) return { tone: "amber", label: `Expires in ${days} day${days === 1 ? "" : "s"}` };
  return { tone: "", label: `Valid till ${fmtDate(d)}` };
}

export function DocumentsPanel({ employeeId, onCount }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null); // null | {} (new) | doc (edit)

  const load = useCallback(async () => {
    const r = await apiFetch(`/api/employees/${employeeId}/documents`);
    if (r.ok) { setData(r); setError(""); onCount?.(r.documents.length); } else setError(r.error);
  }, [employeeId, onCount]);
  useEffect(() => { load(); }, [load]);

  const del = async (doc) => {
    if (!confirm(`Delete “${doc.title}”${doc.file_name ? " and its file" : ""}? This cannot be undone.`)) return;
    const r = await apiFetch(`/api/employees/${employeeId}/documents/${doc.id}`, { method: "DELETE" });
    toast(r.ok ? "Document deleted" : r.error, r.ok ? "success" : "error");
    load();
  };

  if (error) return <div className="dev-alert red"><Icon name="alert" size={15} /><span>{error}</span></div>;
  if (!data) return <div className="skeleton" style={{ height: 140 }} />;
  const expiring = data.documents.filter((d) => { const s = expiryState(d.expiry_date); return s && s.tone; });

  return (
    <>
      <div className="row between" style={{ marginBottom: 12 }}>
        <span className="muted small">{data.documents.length} document{data.documents.length === 1 ? "" : "s"}{expiring.length ? ` · ${expiring.length} need attention` : ""}</span>
        {!form && <button className="btn sm primary" onClick={() => setForm({})}><Icon name="plus" size={14} />Add document</button>}
      </div>

      {form && <DocumentForm employeeId={employeeId} doc={form} categories={data.categories} maxBytes={data.maxBytes}
        onCancel={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}

      {data.documents.length === 0 && !form && (
        <div className="empty-mini">
          <Icon name="reports" size={22} />
          <b>No documents yet</b>
          <span>Store ID proofs, contracts, certificates and permits with their expiry dates.</span>
        </div>
      )}

      <div className="doc-list">
        {data.documents.map((d) => {
          const exp = expiryState(d.expiry_date);
          return (
            <div key={d.id} className="doc-item">
              <span className="doc-ic"><Icon name={d.file_type?.startsWith("image/") ? "users" : "reports"} size={17} /></span>
              <div className="doc-main">
                <div className="row" style={{ gap: 6 }}>
                  <b>{d.title}</b>
                  <span className="badge">{d.category}</span>
                  {exp && <span className={`badge ${exp.tone}`}>{exp.label}</span>}
                </div>
                <div className="muted small">
                  {[d.reference_no && `Ref ${d.reference_no}`, d.issue_date && `Issued ${fmtDate(d.issue_date)}`,
                    d.file_name ? `${d.file_name} · ${fmtSize(d.file_size)}` : "No file attached",
                    `Added ${when(d.created_at).rel}${d.uploaded_by ? ` by ${d.uploaded_by}` : ""}`].filter(Boolean).join(" · ")}
                </div>
                {d.notes && <div className="small" style={{ marginTop: 2, color: "var(--text-2)" }}>{d.notes}</div>}
              </div>
              <div className="doc-actions">
                {d.file_name && <>
                  <a className="icon-btn sm" href={`/api/employees/${employeeId}/documents/${d.id}`} target="_blank" rel="noopener" title="View"><Icon name="search" size={15} /></a>
                  <a className="icon-btn sm" href={`/api/employees/${employeeId}/documents/${d.id}?download=1`} title="Download"><Icon name="download" size={15} /></a>
                </>}
                <button className="icon-btn sm" onClick={() => setForm(d)} title="Edit details"><Icon name="edit" size={15} /></button>
                <button className="icon-btn sm danger" onClick={() => del(d)} title="Delete"><Icon name="trash" size={15} /></button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function DocumentForm({ employeeId, doc, categories, maxBytes, onCancel, onSaved }) {
  const toast = useToast();
  const editing = !!doc.id;
  const [f, setF] = useState({ category: doc.category || categories[0], title: doc.title || "", reference_no: doc.reference_no || "",
    issue_date: doc.issue_date || "", expiry_date: doc.expiry_date || "", notes: doc.notes || "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (file && file.size > maxBytes) return toast("Files must be 10 MB or smaller", "error");
    setBusy(true);
    let r;
    if (editing) {
      r = await apiFetch(`/api/employees/${employeeId}/documents/${doc.id}`, { method: "PUT", data: f });
    } else {
      const fd = new FormData();
      Object.entries(f).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append("file", file);
      const res = await fetch(`/api/employees/${employeeId}/documents`, { method: "POST", body: fd });
      r = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    }
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(editing ? "Document updated" : "Document added", "success");
    onSaved();
  };

  return (
    <div className="card inline-form">
      <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <Field label="Category">
          <select value={f.category} onChange={set("category")}>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        </Field>
        <Field label="Title"><input value={f.title} onChange={set("title")} placeholder="e.g. Aadhaar card, PAN, Offer letter" autoFocus /></Field>
        <Field label="Reference / number" hint="Shown as stored; avoid full ID numbers if not needed"><input value={f.reference_no} onChange={set("reference_no")} /></Field>
        <Field label="Issue date"><input type="date" value={f.issue_date} onChange={set("issue_date")} /></Field>
        <Field label="Expiry date" hint="Leave empty if it never expires"><input type="date" value={f.expiry_date} min={f.issue_date || undefined} onChange={set("expiry_date")} /></Field>
        {!editing && (
          <Field label="File" hint="PDF, image, Word or Excel · max 10 MB · optional">
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx" onChange={(e) => setFile(e.target.files[0] || null)} />
          </Field>
        )}
      </div>
      <Field label="Notes"><textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
      {editing && doc.file_name && <p className="muted small" style={{ margin: "8px 0 0" }}>File: {doc.file_name}. To replace it, delete this document and add it again.</p>}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn sm" onClick={onCancel}>Cancel</button>
        <button className="btn sm primary" disabled={busy} onClick={save}>{busy ? "Saving…" : editing ? "Save changes" : "Add document"}</button>
      </div>
    </div>
  );
}

const ENROLL = {
  active: { label: "Active", badge: "green", hint: (n) => `punched in the last ${n} days` },
  inactive: { label: "Enrolled · idle", badge: "amber", hint: (n) => `no punches in the last ${n} days` },
  not_seen: { label: "Not seen", badge: "", hint: () => "no punches from this device" },
};
const MOD_ICON = { Fingerprint: "fingerprint", Face: "users", Card: "key", Password: "shield" };

export function BiometricsPanel({ employeeId }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    apiFetch(`/api/employees/${employeeId}/biometrics`).then((r) => (r.ok ? setD(r) : setError(r.error)));
  }, [employeeId]);
  if (error) return <div className="dev-alert red"><Icon name="alert" size={15} /><span>{error}</span></div>;
  if (!d) return <div className="skeleton" style={{ height: 160 }} />;
  const seen = d.devices.filter((x) => x.enrollment !== "not_seen");

  return (
    <>
      <div className="bio-summary">
        <div><span className="muted small">User ID on devices</span><b className="mono">{d.employee.enroll_no}</b></div>
        <div><span className="muted small">Card on file</span><b>{d.card.on_file ? <span className="mono">•••• {d.card.last4}</span> : "None"}</b></div>
        <div><span className="muted small">Seen on</span><b>{seen.length} of {d.devices.length} device{d.devices.length === 1 ? "" : "s"}</b></div>
      </div>

      <div className="form-section" style={{ marginTop: 16 }}>Verification methods used</div>
      {d.modalities.length === 0 ? <p className="muted small">No device punches yet, so no enrolled method has been observed.</p> : (
        <div className="chips">
          {d.modalities.map((m) => (
            <span key={m.method} className="mod-chip"><Icon name={MOD_ICON[m.method] || "check"} size={14} />{m.method}<b>{m.punches.toLocaleString()}</b></span>
          ))}
          {d.manual_punches > 0 && <span className="mod-chip muted"><Icon name="edit" size={14} />Manual<b>{d.manual_punches}</b></span>}
        </div>
      )}

      <div className="form-section">Per device</div>
      {d.devices.length === 0 && <p className="muted small">No devices are registered.</p>}
      <div className="bio-devices">
        {d.devices.map((x) => {
          const e = ENROLL[x.enrollment];
          return (
            <div key={x.device_id} className="bio-dev">
              <div className="row between" style={{ flexWrap: "nowrap" }}>
                <div style={{ minWidth: 0 }}>
                  <b className="row" style={{ gap: 6, flexWrap: "nowrap" }}><span className={`dot ${x.device_status}`} />{x.name}</b>
                  <span className="muted small">{x.brand === "zkteco" ? "ZKTeco" : "Biomax"} · {x.mode} · {x.location || "no location"}{!x.enabled && " · disabled"}</span>
                </div>
                <span className={`badge ${e.badge}`} title={e.hint(d.active_days)}>{e.label}</span>
              </div>
              {x.punches > 0 ? (
                <>
                  <div className="chips" style={{ marginTop: 8 }}>
                    {Object.entries(x.modalities).map(([m, n]) => <span key={m} className="mod-chip sm"><Icon name={MOD_ICON[m] || "check"} size={12} />{m}<b>{n}</b></span>)}
                  </div>
                  <div className="muted small" style={{ marginTop: 6 }}>
                    {x.punches.toLocaleString()} punches · first {fmtDate(x.first_punch.slice(0, 10))} · last {when(x.last_punch).rel}
                  </div>
                </>
              ) : (
                <div className="muted small" style={{ marginTop: 6 }}>Use <b>Device actions → Upload</b> to add this person, then enroll their finger or face on the terminal with ID {d.employee.enroll_no}.</div>
              )}
              <div className="map-line" style={!x.mapping && !x.punches ? { display: "none" } : undefined}>
                {x.mapping ? (
                  <>
                    <span className="badge green">Linked</span>
                    <span>ID <b className="mono">{x.user_id_on_device}</b>{x.mapping.name_on_device ? <> as “{x.mapping.name_on_device}”</> : null}
                      {x.mapping.card_last4 ? <> · card ••{x.mapping.card_last4}</> : null}
                      {x.mapping.enabled === 0 ? <> · <b style={{ color: "var(--red)" }}>disabled on device</b></> : null}
                      <span className="muted"> · known from {x.mapping.source === "users" ? `user import ${when(x.mapping.last_user_sync).rel}` : x.mapping.source === "upload" ? "an upload from this server" : "punches"}</span></span>
                  </>
                ) : x.punches > 0 ? <><span className="badge">Not mapped yet</span><span className="muted">Punches exist, but the device's user list hasn't been imported since mapping started. Run Import users on the device.</span></> : null}
              </div>
              <div className="muted small" style={{ marginTop: 4 }}>
                Device last seen {when(x.last_seen).rel} · last sync {when(x.last_sync).rel}
                {x.device_totals && ` · device holds ${x.device_totals.users} users / ${x.device_totals.fingerprints ?? "?"} fingerprints`}
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        <Icon name="shield" size={13} style={{ verticalAlign: "-2px" }} /> Only enrollment metadata is shown. Fingerprint and face templates stay on the terminals and are never copied to this server.
        Methods are inferred from how this person has punched on each device.
      </p>
    </>
  );
}
