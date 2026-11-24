"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast } from "@/components/ui";

const EMPTY = { enroll_no: "", name: "", department: "", designation: "", phone: "", email: "", shift_id: "", join_date: "", active: 1 };

export default function EmployeesPage() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [devices, setDevices] = useState([]);
  const [editing, setEditing] = useState(null);
  const [pushing, setPushing] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch(`/api/employees?q=${encodeURIComponent(q)}`);
    if (r.ok) setData(r);
  }, [q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    apiFetch("/api/shifts").then((r) => r.ok && setShifts(r.shifts));
    apiFetch("/api/devices").then((r) => r.ok && setDevices(r.devices));
  }, []);

  const [deleting, setDeleting] = useState(null);
  const remove = (e) => setDeleting(e);

  // Bulk selection ("mark")
  const [marked, setMarked] = useState(() => new Set());
  const [bulk, setBulk] = useState(null); // action name while the bulk dialog is open
  const visible = data?.employees || [];
  const allMarked = visible.length > 0 && visible.every((e) => marked.has(e.id));
  const toggle = (id) => setMarked((m) => { const n = new Set(m); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setMarked((m) => {
    const n = new Set(m);
    if (allMarked) visible.forEach((e) => n.delete(e.id)); else visible.forEach((e) => n.add(e.id));
    return n;
  });
  const markedList = visible.filter((e) => marked.has(e.id));
  const runSimple = async (action) => {
    const r = await apiFetch("/api/employees/bulk", { method: "POST", data: { action, ids: [...marked] } });
    toast(r.ok ? `${r.done} employee(s) ${action}d` : r.error, r.ok ? "success" : "error");
    load();
  };

  // Excel import + background upload progress
  const [importing, setImporting] = useState(false);
  const [jobTick, setJobTick] = useState(0); // bump to start watching the upload job

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Employees</h1>
          <p>Enroll number must match the user ID on the device. New and imported employees are added to the devices automatically.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setImporting(true)}>Import Excel</button>
          <a className="btn" href="/api/employees?format=csv">Export CSV</a>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY, shift_id: shifts[0]?.id || "" })}>+ Add employee</button>
        </div>
      </div>

      <div className="filters">
        <input placeholder="Search name, enroll no, department…" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 300 }} />
        {data && <span className="muted">{data.employees.length} employee(s)</span>}
      </div>

      <UploadProgress tick={jobTick} />

      {marked.size > 0 && (
        <div className="card row" style={{ marginBottom: 12, padding: "10px 14px", justifyContent: "space-between", background: "var(--primary-soft)" }}>
          <b>{marked.size} selected</b>
          <div className="row">
            <button className="btn sm" onClick={() => setBulk("upload")}>Upload to devices</button>
            <button className="btn sm" onClick={() => setBulk("enable")}>Enable on devices</button>
            <button className="btn sm" onClick={() => setBulk("disable")}>Disable on devices</button>
            <button className="btn sm" onClick={() => runSimple("activate")}>Mark active</button>
            <button className="btn sm" onClick={() => runSimple("deactivate")}>Mark inactive</button>
            <button className="btn sm danger" onClick={() => setBulk("delete")}>Delete selected</button>
            <button className="btn sm link" onClick={() => setMarked(new Set())}>Clear</button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 36 }}><input type="checkbox" checked={allMarked} onChange={toggleAll} aria-label="Select all" /></th>
              <th>Enroll No</th><th>Name</th><th>Card No</th><th>Department</th><th>Designation</th><th>Shift</th><th>Last punch</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {!data && <tr><td colSpan={10} className="empty">Loading…</td></tr>}
            {data?.employees.length === 0 && <tr><td colSpan={10} className="empty">No employees found</td></tr>}
            {data?.employees.map((e) => (
              <tr key={e.id} style={marked.has(e.id) ? { background: "var(--primary-soft)" } : undefined}>
                <td><input type="checkbox" checked={marked.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Select ${e.name}`} /></td>
                <td className="mono">{e.enroll_no}</td>
                <td><b>{e.name}</b></td>
                <td className="mono">{e.card_no || <span className="muted">-</span>}</td>
                <td>{e.department || <span className="muted">-</span>}</td>
                <td>{e.designation || <span className="muted">-</span>}</td>
                <td>{e.shift_name || <span className="muted">-</span>}</td>
                <td className="mono">{e.last_punch || <span className="muted">never</span>}</td>
                <td><span className={`badge ${e.active ? "green" : ""}`}>{e.active ? "Active" : "Inactive"}</span></td>
                <td className="num">
                  <button className="btn sm" onClick={() => setEditing({ ...e, shift_id: e.shift_id || "" })}>Edit</button>{" "}
                  <button className="btn sm" onClick={() => setPushing(e)}>Device actions</button>{" "}
                  <button className="btn sm danger" onClick={() => remove(e)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <EmployeeForm emp={editing} shifts={shifts} departments={data?.departments || []} devices={devices}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {pushing && <DeviceActions emp={pushing} devices={devices} onClose={() => setPushing(null)} />}
      {deleting && <DeleteEmployee emp={deleting} devices={devices} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); load(); }} />}
      {bulk && (
        <BulkAction action={bulk} emps={markedList} devices={devices} onClose={() => setBulk(null)}
          onDone={(remaining) => { setBulk(null); setMarked(new Set(remaining)); setJobTick((t) => t + 1); load(); }} />
      )}
      {importing && (
        <ImportDialog devices={devices} onClose={() => setImporting(false)}
          onImported={() => { setJobTick((t) => t + 1); load(); }} />
      )}
    </>
  );
}

// Shows the background "upload to devices" job while it runs (and its result afterwards).
function UploadProgress({ tick }) {
  const [job, setJob] = useState(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let alive = true, timer;
    setHidden(false);
    const poll = async () => {
      const r = await apiFetch("/api/employees/upload-job");
      if (!alive) return;
      setJob(r.ok ? r.job : null);
      if (r.ok && r.job && r.job.running) timer = setTimeout(poll, 1500);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [tick]);
  if (!job || hidden) return null;
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 100;
  const failed = job.done - job.ok;
  return (
    <div className="card" style={{ marginBottom: 12, padding: "12px 16px" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{job.running ? "Adding employees to devices…" : "Last upload to devices"} <span className="muted small">({job.label})</span></b>
        {!job.running && <button className="btn sm link" onClick={() => setHidden(true)}>Hide</button>}
      </div>
      <div style={{ background: "#e9ecf3", borderRadius: 6, height: 8, margin: "10px 0 8px", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: failed ? "var(--amber)" : "var(--green)", transition: "width .4s" }} />
      </div>
      <div className="row small">
        {job.devices.map((d) => <span key={d.id} className="badge">{d.name}: {d.ok}/{d.total}</span>)}
        <span className="muted">{job.done} of {job.total} done · {job.ok} added/updated{failed ? ` · ${failed} failed` : ""}{job.running ? "" : ` · finished ${job.finished_at}`}</span>
      </div>
      {!job.running && job.failures.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="small">Show failures</summary>
          <div style={{ maxHeight: 180, overflow: "auto", marginTop: 6 }}>
            {job.failures.map((f, i) => <div key={i} className="err">{f.device} · {f.enroll_no}: {f.error}</div>)}
          </div>
        </details>
      )}
    </div>
  );
}

function ImportDialog({ devices, onClose, onImported }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [file, setFile] = useState(null);
  const [upload, setUpload] = useState(true);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async () => {
    if (!file) return toast("Choose an Excel (.xlsx) or CSV file", "error");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("upload", upload ? "1" : "0");
    fd.append("deviceIds", JSON.stringify(sel));
    let r;
    try {
      const res = await fetch("/api/employees/import", { method: "POST", body: fd });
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
    <Modal title="Import employees from Excel" onClose={onClose}
      footer={result
        ? <button className="btn primary" onClick={onClose}>Done</button>
        : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !file} onClick={run}>{busy ? "Importing…" : "Import"}</button></>}>
      {!result ? (
        <>
          <p style={{ marginTop: 0 }}>
            Upload an <b>.xlsx</b> or <b>.csv</b> file with a header row. Required columns: <b>Employee Code</b> (or Enroll No / Emp Code) and <b>Name</b>.
            Optional: Department, Designation, Card No, PIN, Phone, Email, Join Date (YYYY-MM-DD), Shift.
            Existing employees (same code) are updated. <a href="/api/employees/import">Download a template</a>
          </p>
          <input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <label className="check" style={{ marginTop: 16 }}>
            <input type="checkbox" checked={upload} onChange={(e) => setUpload(e.target.checked)} /> Add them to the devices after import
          </label>
          {upload && (
            sdkDevices.length === 0 ? <p className="muted small">No devices with an IP address.</p> : (
              <div className="grid" style={{ gap: 6, marginTop: 8, paddingLeft: 24 }}>
                {sdkDevices.map((d) => (
                  <label key={d.id} className="check">
                    <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                    <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
                  </label>
                ))}
              </div>
            )
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Employees without a card or PIN are created on Biomax devices with a hidden random PIN, so they show on the terminal
            and you can enroll their fingerprint or face there.
          </p>
        </>
      ) : (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <span className="badge green">{result.created} added</span>
            <span className="badge blue">{result.updated} updated</span>
            {result.errors.length > 0 && <span className="badge amber">{result.errors.length} warning(s)</span>}
          </div>
          {result.job
            ? <p>Adding them to {result.job.devices.length} device(s) in the background — progress is shown above the employee list.</p>
            : <p className="muted">Not uploaded now. Auto-sync will add them to the devices on its next run (if enabled in Settings).</p>}
          {result.errors.length > 0 && (
            <div style={{ maxHeight: 200, overflow: "auto" }}>
              {result.errors.map((e, i) => <div key={i} className="err">Row {e.line}: {e.error}</div>)}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

const BULK = {
  upload: { title: "Upload to devices", button: "Upload", note: "Names and card numbers are written to the devices. New users without a card get a hidden random PIN so they appear on the terminal. Runs in the background." },
  enable: { title: "Enable on devices", button: "Enable", note: "Allows these users to punch on the selected devices." },
  disable: { title: "Disable on devices", button: "Disable", note: "Blocks these users from punching on the selected devices. Their data stays on the device." },
  delete: { title: "Delete selected employees", button: "Delete", note: "Removed from the software. Their past punch logs are kept. On the ticked devices their fingerprints, face, card and PIN are erased." },
};

function BulkAction({ action, emps, devices, onClose, onDone }) {
  const toast = useToast();
  const cfg = BULK[action];
  const sdkDevices = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async () => {
    if (action !== "delete" && !sel.length) return toast("Select at least one device", "error");
    setBusy(true);
    const r = await apiFetch("/api/employees/bulk", { method: "POST", data: { action, ids: emps.map((e) => e.id), deviceIds: sel } });
    setBusy(false);
    if (r.ok && r.background) {
      toast(`Uploading ${emps.length} employee(s) in the background — progress shown above the list`, "success");
      return onDone([]);
    }
    if (r.ok) {
      toast(`${cfg.button}: ${r.done} employee(s) done`, "success");
      return onDone([]);
    }
    if (!r.failed) return toast(r.error, "error");
    toast(`${r.done} done, ${r.failed.length} failed`, "error");
    setResult(r);
  };
  return (
    <Modal title={`${cfg.title} (${emps.length})`} onClose={result ? () => onDone(result.failed.map((f) => f.id)) : onClose}
      footer={result
        ? <button className="btn" onClick={() => onDone(result.failed.map((f) => f.id))}>Close</button>
        : <><button className="btn" onClick={onClose}>Cancel</button>
            <button className={`btn ${action === "delete" ? "danger" : "primary"}`} disabled={busy} onClick={run}>{busy ? "Working…" : `${cfg.button} ${emps.length}`}</button></>}>
      <p style={{ marginTop: 0 }}>{cfg.note}</p>
      <div className="muted small" style={{ marginBottom: 12, maxHeight: 90, overflow: "auto" }}>
        {emps.map((e) => `${e.enroll_no} ${e.name}`).join(" · ")}
      </div>
      {sdkDevices.length > 0 ? (
        <>
          <div className="field" style={{ marginBottom: 6 }}>{action === "delete" ? "Also delete from devices:" : "Devices:"}</div>
          <div className="grid" style={{ gap: 6 }}>
            {sdkDevices.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
        </>
      ) : <p className="muted">No devices with an IP address.</p>}
      {busy && <p className="muted">Working through {emps.length} employee(s) — this can take a few seconds per employee…</p>}
      {result && (
        <div style={{ marginTop: 14 }}>
          <span className="badge green">{result.done} done</span> <span className="badge red">{result.failed.length} failed</span>
          <div style={{ marginTop: 8, maxHeight: 200, overflow: "auto" }}>
            {result.failed.map((f) => (
              <div key={f.id} style={{ padding: "4px 0" }}>
                <b>{f.enroll_no} {f.name}</b>
                {f.errors.map((er, i) => <div key={i} className="err">{er}</div>)}
              </div>
            ))}
          </div>
          {action === "delete" && <p className="muted small">Failed employees were kept in the software and stay selected so you can retry.</p>}
        </div>
      )}
    </Modal>
  );
}

function EmployeeForm({ emp, shifts, departments, devices, onClose, onSaved }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [f, setF] = useState({ ...emp, card_no: emp.card_no || "", device_password: "" });
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [saving, setSaving] = useState(false);
  const [results, setResults] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target.checked ? 1 : 0) : e.target.value });
  const save = async () => {
    setSaving(true);
    setResults(null);
    const r = await apiFetch(f.id ? `/api/employees/${f.id}` : "/api/employees", {
      method: f.id ? "PUT" : "POST", data: { ...f, deviceIds: sel },
    });
    setSaving(false);
    if (!r.ok) return toast(r.error, "error");
    const failed = (r.devices || []).filter((d) => !d.ok);
    if (failed.length) {
      // keep the dialog open so the device errors can be read; the record itself is saved
      toast(`Saved in software, but ${failed.length} device(s) failed`, "error");
      setResults(r.devices);
      if (!f.id) setF({ ...f, id: r.id });
      return;
    }
    const n = (r.devices || []).length;
    toast(`${f.id ? "Employee updated" : "Employee added"}${n ? ` and saved to ${n} device(s)` : ""}`, "success");
    onSaved();
  };
  return (
    <Modal title={f.id ? "Edit employee" : "Add employee"} onClose={results ? onSaved : onClose}
      footer={<><button className="btn" onClick={results ? onSaved : onClose}>{results ? "Close" : "Cancel"}</button><button className="btn primary" disabled={saving} onClick={save}>{saving ? "Saving…" : results ? "Retry" : "Save"}</button></>}>
      <div className="form-grid">
        <Field label="Enroll number" hint="User ID on the device"><input value={f.enroll_no} onChange={set("enroll_no")} autoFocus /></Field>
        <Field label="Full name"><input value={f.name} onChange={set("name")} /></Field>
        <Field label="Card number" hint="Optional RFID card"><input value={f.card_no} onChange={set("card_no")} inputMode="numeric" /></Field>
        <Field label="Device password (PIN)" hint="Optional, sent to the device only, not stored">
          <input type="password" value={f.device_password} onChange={set("device_password")} inputMode="numeric" autoComplete="new-password" />
        </Field>
        <Field label="Department">
          <input list="depts" value={f.department || ""} onChange={set("department")} />
          <datalist id="depts">{departments.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="Designation"><input value={f.designation || ""} onChange={set("designation")} /></Field>
        <Field label="Shift">
          <select value={f.shift_id || ""} onChange={set("shift_id")}>
            <option value="">— none —</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time}–{s.end_time})</option>)}
          </select>
        </Field>
        <Field label="Joining date"><input type="date" value={f.join_date || ""} onChange={set("join_date")} /></Field>
        <Field label="Phone"><input value={f.phone || ""} onChange={set("phone")} /></Field>
        <Field label="Email"><input type="email" value={f.email || ""} onChange={set("email")} /></Field>
      </div>
      <label className="check" style={{ marginTop: 16 }}><input type="checkbox" checked={!!f.active} onChange={set("active")} /> Active (included in reports)</label>

      <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
        <div className="field" style={{ marginBottom: 6 }}>Save to devices</div>
        {sdkDevices.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No devices with an IP address.</p> : (
          <div className="grid" style={{ gap: 6 }}>
            {sdkDevices.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
        )}
        <p className="muted small" style={{ marginBottom: 0 }}>
          New users without a card or PIN are created with a hidden random PIN so they appear on the terminal. To use a fingerprint or face, enroll it on the terminal
          under the same enroll number. Existing device users just get their name and card updated.
        </p>
        {results && <DeviceResults results={results} />}
      </div>
    </Modal>
  );
}

function DeleteEmployee({ emp, devices, onClose, onDone }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const run = async () => {
    setBusy(true);
    const r = await apiFetch(`/api/employees/${emp.id}?devices=${sel.join(",")}`, { method: "DELETE" });
    setBusy(false);
    if (r.ok) {
      toast(`${emp.name} deleted${sel.length ? ` from the software and ${sel.length} device(s)` : ""}`, "success");
      return onDone();
    }
    toast(r.error, "error");
    if (r.devices) setResults(r.devices);
  };
  return (
    <Modal title={`Delete ${emp.name} (${emp.enroll_no})`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={busy} onClick={run}>{busy ? "Deleting…" : "Delete"}</button></>}>
      <p style={{ marginTop: 0 }}>The employee is removed from the software. Their past punch logs are kept.</p>
      {sdkDevices.length > 0 && (
        <>
          <div className="field" style={{ marginBottom: 6 }}>Also delete from devices (fingerprints, face, card and PIN are erased):</div>
          <div className="grid" style={{ gap: 6 }}>
            {sdkDevices.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {results && <DeviceResults results={results} />}
    </Modal>
  );
}

function DeviceResults({ results }) {
  return (
    <div style={{ marginTop: 14 }}>
      {results.map((r) => (
        <div key={r.deviceId} style={{ padding: "4px 0" }}>
          <span className={`badge ${r.ok ? "green" : "red"}`}>{r.ok ? "OK" : "Failed"}</span> {r.device}
          {r.error && <div className="err">{r.error}</div>}
        </div>
      ))}
    </div>
  );
}

function DeviceActions({ emp, devices, onClose }) {
  const toast = useToast();
  const pull = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(pull.map((d) => d.id));
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const run = async (action) => {
    if (action === "delete" && !confirm(`Delete ${emp.name} (${emp.enroll_no}) and all their fingerprints/face/card data from the selected device(s)?`)) return;
    setBusy(true);
    setResults(null);
    const r = await apiFetch(`/api/employees/${emp.id}`, { method: "POST", data: { action, deviceIds: sel, device_password: pin } });
    setBusy(false);
    if (r.results) setResults(r.results);
    else toast(r.error, "error");
  };
  return (
    <Modal title={`Device actions – ${emp.name} (${emp.enroll_no})`} onClose={onClose}>
      {pull.length === 0 ? <p className="muted">No devices with an IP address configured.</p> : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Select devices:</p>
          <div className="grid" style={{ gap: 6, marginBottom: 16 }}>
            {pull.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
          <div className="filters" style={{ marginBottom: 12 }}>
            <Field label="Device password (PIN)" hint={`Optional. Card on file: ${emp.card_no || "none"}`}>
              <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="new-password" />
            </Field>
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy || !sel.length} onClick={() => run("upload")}>Upload to device</button>
            <button className="btn" disabled={busy || !sel.length} onClick={() => run("enable")}>Enable on device</button>
            <button className="btn" disabled={busy || !sel.length} onClick={() => run("disable")}>Disable on device</button>
            <button className="btn danger" disabled={busy || !sel.length} onClick={() => run("delete")}>Delete from device</button>
          </div>
          {busy && <p className="muted">Working…</p>}
          {results && <DeviceResults results={results} />}
          <p className="muted small" style={{ marginBottom: 0 }}>Fingerprint/face enrollment is done on the terminal itself with the same enroll number.</p>
        </>
      )}
    </Modal>
  );
}
