"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast } from "@/components/ui";

const BRANDS = {
  biomax: { label: "Biomax", sdk: "Biomax FK SDK", port: 5005, note: "TCP/IP via SDK, or real-time push to this server" },
  zkteco: { label: "ZKTeco", sdk: "ZKTeco Standalone SDK", port: 4370, note: "TCP/IP via the ZKTeco Standalone SDK" },
};

const EMPTY = { brand: "", name: "", mode: "pull", ip: "", port: 5005, machine_no: 1, comm_password: 0, protocol: 0, device_sn: "", location: "", enabled: 1, auto_sync: 1 };

export default function DevicesPage() {
  const toast = useToast();
  const [devices, setDevices] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState({});
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/devices");
    if (r.ok) setDevices(r.devices);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (d, action, label) => {
    if (action === "clearlogs" && !confirm(`Delete ALL attendance logs stored on "${d.name}"?\nDownload them first – this cannot be undone on the device.`)) return;
    if (action === "sync-all" && !confirm(`Re-download every log stored on "${d.name}"? Duplicates are skipped automatically.`)) return;
    setBusy((b) => ({ ...b, [d.id]: label }));
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "POST", data: { action } });
    setBusy((b) => ({ ...b, [d.id]: null }));
    if (r.ok) toast(r.message || `${label}: done`, "success");
    else toast(`${d.name}: ${r.error}`, "error");
    load();
  };

  const remove = async (d) => {
    if (!confirm(`Remove device "${d.name}"? Its downloaded attendance logs will be kept.`)) return;
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "DELETE" });
    if (r.ok) toast("Device removed", "success");
    else toast(r.error, "error");
    load();
  };

  const [interval, setIntervalMin] = useState(5);
  useEffect(() => {
    apiFetch("/api/settings").then((r) => r.ok && setIntervalMin(Number(r.settings.sync_interval_minutes) || 5));
  }, []);
  const toggleAuto = async (d) => {
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "POST", data: { action: "autosync", value: !d.auto_sync } });
    toast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
    load();
  };

  const syncAll = async () => {
    const r = await apiFetch("/api/devices", { method: "POST", data: { action: "sync-all" } });
    toast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
    setTimeout(load, 1500);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Devices</h1>
          <p>Manage all Biomax terminals. Pull devices are polled over TCP/IP using the SDK; push devices send punches to this server in real time.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={syncAll}>⟳ Sync all devices</button>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}>+ Add device</button>
        </div>
      </div>

      {devices === null && <div className="muted">Loading…</div>}
      {devices && devices.length === 0 && (
        <div className="card empty">No devices yet. Click <b>Add device</b> to register your first Biomax terminal.</div>
      )}

      <div className="devices">
        {devices?.map((d) => (
          <div key={d.id} className="card device-card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3><span className={`dot ${d.status}`} />{d.name}</h3>
              <span className="row" style={{ gap: 4 }}>
                <span className={`badge ${d.brand === "zkteco" ? "amber" : "green"}`}>{BRANDS[d.brand]?.label || "Biomax"}</span>
                <span className={`badge ${d.mode === "push" ? "blue" : ""}`}>{d.mode === "push" ? "Push" : "Pull · SDK"}</span>
              </span>
            </div>
            <dl className="kv">
              {d.ip && <><dt>Address</dt><dd className="mono">{d.ip}:{d.port} · M#{d.machine_no}</dd></>}
              <dt>Device ID / SN</dt><dd className="mono">{d.device_sn || "-"}</dd>
              {d.location && <><dt>Location</dt><dd>{d.location}</dd></>}
              <dt>Status</dt><dd>{d.syncing ? "Syncing…" : d.status}{!d.enabled && " (disabled)"}</dd>
              <dt>Last seen</dt><dd>{d.last_seen || "never"}</dd>
              <dt>Last sync</dt><dd>{d.last_sync || "never"}</dd>
              {d.ip && (
                <>
                  <dt>Auto-sync</dt>
                  <dd>
                    <label className="check" style={{ fontWeight: 400 }}>
                      <input type="checkbox" checked={!!d.auto_sync} onChange={() => toggleAuto(d)} />
                      {d.auto_sync ? (d.mode === "push" ? "On – within ~1 min of each heartbeat" : `On – every ${interval} min`) : "Off"}
                    </label>
                  </dd>
                </>
              )}
              <dt>Logs stored</dt><dd>{d.log_count}</dd>
              {d.sdk && d.sdk.users !== undefined && <><dt>On device</dt><dd>{d.sdk.users} users · {d.sdk.fingerprints} FP · {d.sdk.cards} cards</dd></>}
              {!d.sdk && d.info && d.info.user_count !== undefined && <><dt>On device</dt><dd>{d.info.user_count} users · {d.info.all_log_count} logs</dd></>}
              {d.sdk?.productCode && <><dt>Model</dt><dd>{d.sdk.productCode} · SN {d.sdk.serialNumber}</dd></>}
            </dl>
            {d.clock_drift_minutes !== null && Math.abs(d.clock_drift_minutes) > 5 && (
              <div className="err" style={{ marginBottom: 10 }}>
                ⚠ Device clock is off by {fmtDrift(d.clock_drift_minutes)} (device: {d.sdk.deviceTime}). Punches will be recorded with the wrong date/time — use <b>Set time</b>.
              </div>
            )}
            {d.last_error && (d.status !== "online" || d.mode === "push") && <div className="err" style={{ marginBottom: 10 }}>{d.last_error}</div>}
            <div className="device-actions">
              {busy[d.id] ? (
                <span className="muted">{busy[d.id]}…</span>
              ) : (
                <>
                  {d.ip && <>
                    <button className="btn sm" onClick={() => act(d, "test", "Testing connection")}>Test</button>
                    <button className="btn sm primary" onClick={() => act(d, "sync", "Downloading new logs")}>Sync logs</button>
                    <button className="btn sm" onClick={() => act(d, "users", "Importing users")}>Import users</button>
                    <button className="btn sm" onClick={() => act(d, "settime", "Setting time")}>Set time</button>
                  </>}
                  <button className="btn sm" onClick={() => setDetail(d)}>More</button>
                  <button className="btn sm" onClick={() => setEditing({ ...d })}>Edit</button>
                  <button className="btn sm danger" onClick={() => remove(d)}>Remove</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {editing && <DeviceForm device={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {detail && <DeviceDetail device={detail} onClose={() => setDetail(null)} onAction={(a, l) => { setDetail(null); act(detail, a, l); }} />}
    </>
  );
}

function fmtDrift(m) {
  const a = Math.abs(m);
  const txt = a >= 1440 ? `${Math.round(a / 1440)} day(s)` : a >= 60 ? `${Math.round(a / 60)} hour(s)` : `${a} min`;
  return `${txt} ${m < 0 ? "behind" : "ahead"}`;
}

function DeviceForm({ device, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ ...device, brand: device.brand || (device.id ? "biomax" : "") });
  const [saving, setSaving] = useState(false);
  const [sdk, setSdk] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target.checked ? 1 : 0) : e.target.value });
  const isZk = f.brand === "zkteco";

  useEffect(() => {
    apiFetch("/api/settings").then((r) => r.ok && setSdk(r.sdk));
  }, []);

  const chooseBrand = (brand) => {
    const b = BRANDS[brand];
    const portIsDefault = !f.port || Object.values(BRANDS).some((x) => Number(f.port) === x.port);
    setF({ ...f, brand, mode: brand === "zkteco" ? "pull" : f.mode, port: portIsDefault ? b.port : f.port });
  };

  // Step 1 for a new device: pick the brand
  if (!f.brand) {
    return (
      <Modal title="Add device – select brand" onClose={onClose}>
        <p className="muted" style={{ marginTop: 0 }}>Which brand is this attendance device? The matching SDK is used to talk to it.</p>
        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {Object.entries(BRANDS).map(([key, b]) => (
            <button key={key} className="card" onClick={() => chooseBrand(key)}
              style={{ cursor: "pointer", textAlign: "left", font: "inherit", color: "inherit" }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{b.label}</div>
              <div className="muted small" style={{ marginTop: 4 }}>{b.note}</div>
              {sdk && (
                <div style={{ marginTop: 10 }}>
                  {sdk[key]?.ok
                    ? <span className="badge green">{b.sdk} installed</span>
                    : <span className="badge red">{b.sdk} not installed</span>}
                </div>
              )}
            </button>
          ))}
        </div>
      </Modal>
    );
  }

  const save = async () => {
    setSaving(true);
    const r = await apiFetch(f.id ? `/api/devices/${f.id}` : "/api/devices", { method: f.id ? "PUT" : "POST", data: f });
    setSaving(false);
    if (!r.ok) return toast(r.error, "error");
    toast(f.id ? "Device updated" : "Device added", "success");
    if (!f.id && f.mode === "pull") {
      apiFetch(`/api/devices/${r.id}`, { method: "POST", data: { action: "test" } }).then((t) =>
        toast(t.ok ? `Connected to ${f.name}` : `${f.name}: ${t.error}`, t.ok ? "success" : "error"));
    }
    onSaved();
  };

  return (
    <Modal title={`${f.id ? "Edit" : "Add"} ${BRANDS[f.brand].label} device`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button></>}>
      {sdk && !sdk[f.brand]?.ok && (
        <div className="err" style={{ marginBottom: 14, fontSize: 13 }}>
          ⚠ {BRANDS[f.brand].sdk} is not available: {sdk[f.brand]?.error} You can still save the device; connecting will work once the SDK is installed.
        </div>
      )}
      <div className="form-grid">
        <Field label="Brand">
          <select value={f.brand} onChange={(e) => chooseBrand(e.target.value)}>
            {Object.entries(BRANDS).map(([k, b]) => <option key={k} value={k}>{b.label}</option>)}
          </select>
        </Field>
        <Field label="Device name"><input value={f.name} onChange={set("name")} placeholder="Main gate" autoFocus /></Field>
        {!isZk && (
          <Field label="Connection mode">
            <select value={f.mode} onChange={set("mode")}>
              <option value="pull">Pull – SDK over TCP/IP</option>
              <option value="push">Push – device sends to server</option>
            </select>
          </Field>
        )}
        {f.mode === "push" && (
          <Field label="Device ID (dev_id)" hint="The ID the device reports when pushing. Push devices also auto-register on first contact.">
            <input value={f.device_sn || ""} onChange={set("device_sn")} />
          </Field>
        )}
        <Field label={f.mode === "pull" ? "IP address" : "IP address (optional)"} hint={f.mode === "push" ? "Enables SDK actions: import users, set time, download history" : undefined}>
          <input value={f.ip || ""} onChange={set("ip")} placeholder="192.168.1.201" />
        </Field>
        {(f.mode === "pull" || f.ip) && (
          <>
            <Field label="Port" hint={`Default ${BRANDS[f.brand].port}`}><input type="number" value={f.port} onChange={set("port")} /></Field>
            <Field label="Machine number" hint="Device ID set on the terminal"><input type="number" value={f.machine_no} onChange={set("machine_no")} /></Field>
            <Field label="Comm password" hint="0 if not set"><input type="number" value={f.comm_password} onChange={set("comm_password")} /></Field>
            {!isZk && (
              <Field label="Protocol">
                <select value={f.protocol} onChange={set("protocol")}>
                  <option value={0}>TCP</option>
                  <option value={1}>UDP</option>
                </select>
              </Field>
            )}
            {f.mode === "pull" && <Field label="Serial number" hint="Optional, filled automatically on test"><input value={f.device_sn || ""} onChange={set("device_sn")} /></Field>}
          </>
        )}
        <Field label="Location"><input value={f.location || ""} onChange={set("location")} placeholder="Head office" /></Field>
      </div>
      <div className="row" style={{ marginTop: 16, gap: 20 }}>
        <label className="check"><input type="checkbox" checked={!!f.enabled} onChange={set("enabled")} /> Enabled</label>
        {(f.mode === "pull" || f.ip) && <label className="check"><input type="checkbox" checked={!!f.auto_sync} onChange={set("auto_sync")} /> Auto-download logs via SDK on schedule</label>}
      </div>
    </Modal>
  );
}

function DeviceDetail({ device, onClose, onAction }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    apiFetch(`/api/devices/${device.id}`).then((r) => r.ok && setData(r));
  }, [device.id]);
  const info = { ...(device.info || {}) };
  if (device.mode === "push" && info.sdk) {
    for (const [k, v] of Object.entries(info.sdk)) info[`sdk.${k}`] = v;
    delete info.sdk;
  }
  return (
    <Modal title={device.name} onClose={onClose} wide>
      <div className="grid two" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <div>
          <h2>Device information</h2>
          {Object.keys(info).length === 0 ? <p className="muted">No information yet. {device.mode === "pull" ? "Run Test to read it from the device." : "Waiting for the device to report."}</p> : (
            <dl className="kv">
              {Object.entries(info).filter(([k]) => k !== "ok").map(([k, v]) => (
                <Fragment key={k}><dt>{k}</dt><dd className="mono">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></Fragment>
              ))}
            </dl>
          )}
        </div>
        <div>
          <h2>Maintenance</h2>
          {device.ip ? (
            <div className="grid" style={{ gap: 8 }}>
              <button className="btn" onClick={() => onAction("sync-all", "Re-downloading all logs")}>Re-download all logs from device</button>
              <button className="btn" onClick={() => onAction("settime", "Setting time")}>Sync device clock with server</button>
              <button className="btn danger" onClick={() => onAction("clearlogs", "Clearing device logs")}>Clear logs stored on device</button>
            </div>
          ) : (
            <p className="muted">Enter the device’s IP address (Edit) to enable SDK maintenance actions. Push devices record their IP automatically once they connect.</p>
          )}
        </div>
      </div>
      <h2 style={{ marginTop: 20 }}>Activity history</h2>
      <div className="table-wrap" style={{ maxHeight: 300, overflow: "auto" }}>
        <table>
          <thead><tr><th>Time</th><th>Action</th><th>Result</th><th>Message</th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={4} className="empty">Loading…</td></tr>}
            {data?.history.length === 0 && <tr><td colSpan={4} className="empty">No activity yet</td></tr>}
            {data?.history.map((h) => (
              <tr key={h.id}>
                <td className="mono">{h.created_at}</td>
                <td>{h.action}</td>
                <td><span className={`badge ${h.ok ? "green" : "red"}`}>{h.ok ? "OK" : "Failed"}</span></td>
                <td style={{ whiteSpace: "normal" }}>{h.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
