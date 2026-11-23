"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, Modal, Field, useToast, when } from "@/components/ui";
import Icon from "@/components/icons";

const BRANDS = {
  biomax: { label: "Biomax", sdk: "Biomax FK SDK", port: 5005, note: "TCP/IP via SDK, or real-time push to this server" },
  zkteco: { label: "ZKTeco", sdk: "ZKTeco Standalone SDK", port: 4370, note: "TCP/IP via the ZKTeco Standalone SDK" },
};

const EMPTY = { brand: "", name: "", mode: "pull", ip: "", port: 5005, machine_no: 1, comm_password: 0, protocol: 0, device_sn: "", location: "", enabled: 1, auto_sync: 1 };

// state shown on the card: syncing > disabled > online/offline/unknown
const stateOf = (d) => (d.syncing ? "syncing" : !d.enabled ? "disabled" : d.status || "unknown");
const STATE = {
  online: { label: "Online", badge: "green" },
  offline: { label: "Offline", badge: "red" },
  syncing: { label: "Syncing…", badge: "blue" },
  disabled: { label: "Disabled", badge: "" },
  unknown: { label: "Not checked", badge: "" },
};

export default function DevicesPage() {
  const toast = useToast();
  const [devices, setDevices] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState({});
  const [detail, setDetail] = useState(null);
  const [menu, setMenu] = useState(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [settings, setSettings] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/devices");
    if (r.ok) { setDevices(r.devices); setError(""); } else setError(r.error || "Could not load devices");
  }, []);

  // refresh faster while a sync is running
  const anySyncing = devices?.some((d) => d.syncing) || Object.values(busy).some(Boolean);
  useEffect(() => {
    load();
    const t = setInterval(load, anySyncing ? 3000 : 15000);
    return () => clearInterval(t);
  }, [load, anySyncing]);
  useEffect(() => { apiFetch("/api/settings").then((r) => r.ok && setSettings(r)); }, []);
  const interval = Number(settings?.settings?.sync_interval_minutes) || 5;

  const act = async (d, action, label) => {
    setMenu(null);
    if (action === "clearlogs" && !confirm(`Delete ALL attendance logs stored on "${d.name}"?\nDownload them first – this cannot be undone on the device.`)) return;
    if (action === "sync-all" && !confirm(`Re-download every log stored on "${d.name}"? Duplicates are skipped automatically.`)) return;
    if (action === "settime" && !confirm(`Set the clock on "${d.name}" to this server's time?`)) return;
    setBusy((b) => ({ ...b, [d.id]: label }));
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "POST", data: { action } });
    setBusy((b) => ({ ...b, [d.id]: null }));
    if (r.ok) toast(r.message || `${label}: done`, "success");
    else toast(`${d.name}: ${r.error}`, "error");
    load();
  };

  const remove = async (d) => {
    setMenu(null);
    if (!confirm(`Remove device "${d.name}"? Its downloaded attendance logs will be kept.`)) return;
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "DELETE" });
    toast(r.ok ? "Device removed" : r.error, r.ok ? "success" : "error");
    load();
  };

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

  const counts = useMemo(() => {
    const c = { all: 0, online: 0, offline: 0, errors: 0, logs: 0 };
    for (const d of devices || []) {
      c.all++;
      if (d.status === "online") c.online++; else c.offline++;
      if (d.last_error) c.errors++;
      c.logs += d.log_count || 0;
    }
    return c;
  }, [devices]);
  const lastSync = (devices || []).map((d) => d.last_sync).filter(Boolean).sort().pop();

  const shown = (devices || []).filter((d) => {
    const t = `${d.name} ${d.ip || ""} ${d.location || ""} ${d.device_sn || ""}`.toLowerCase();
    if (q && !t.includes(q.toLowerCase())) return false;
    if (filter === "online") return d.status === "online";
    if (filter === "offline") return d.status !== "online";
    if (filter === "errors") return !!d.last_error;
    return true;
  });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Devices</h1>
          <p>Biomax and ZKTeco terminals. Pull devices are polled over TCP/IP; push devices send each punch to this server as it happens.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={syncAll} disabled={!devices?.some((d) => d.ip)}><Icon name="refresh" size={16} />Sync all</button>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}><Icon name="plus" size={16} />Add device</button>
        </div>
      </div>

      {devices && devices.length > 0 && (
        <div className="grid stats">
          <Tile label="Online" value={`${counts.online} / ${counts.all}`} tone={counts.online === counts.all ? "green" : "amber"} />
          <Tile label="Need attention" value={counts.errors} tone={counts.errors ? "red" : undefined} hint="devices reporting an error" />
          <Tile label="Punches stored" value={counts.logs.toLocaleString()} hint="downloaded from all devices" />
          <Tile label="Last sync" value={lastSync ? when(lastSync).rel : "Never"} hint={lastSync ? when(lastSync).abs : `auto-sync every ${interval} min`} />
        </div>
      )}

      {settings?.lan?.length > 0 && (
        <div className="hint-bar">
          <Icon name="fingerprint" size={16} />
          <span>Push devices: set the terminal's server address to <b className="mono">{settings.lan[0]}</b> port <b className="mono">{settings.port}</b>
            {settings.pushPort ? <> (or <b className="mono">{settings.pushPort}</b>)</> : null}. They appear here automatically on first contact.</span>
        </div>
      )}

      {devices && devices.length > 0 && (
        <div className="emp-filters">
          <div className="input-icon">
            <Icon name="search" size={15} />
            <input placeholder="Search name, IP, location, serial" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 280 }} />
          </div>
          <div className="seg">
            {[["all", `All ${counts.all}`], ["online", `Online ${counts.online}`], ["offline", `Offline ${counts.offline}`], ["errors", `Errors ${counts.errors}`]].map(([k, l]) => (
              <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="card state-card error">
          <Icon name="alert" size={22} />
          <div><b>Couldn't load devices</b><p>{error}</p></div>
          <button className="btn" onClick={load}>Retry</button>
        </div>
      )}
      {devices === null && !error && (
        <div className="devices">{[0, 1, 2].map((i) => <div key={i} className="card"><div className="skeleton" style={{ height: 230 }} /></div>)}</div>
      )}
      {devices && devices.length === 0 && (
        <div className="card state-card">
          <Icon name="devices" size={26} />
          <div><b>No devices yet</b><p>Add a pull device by IP address, or point a Biomax push terminal at this server and it will register itself.</p></div>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}><Icon name="plus" size={16} />Add device</button>
        </div>
      )}
      {devices && devices.length > 0 && shown.length === 0 && (
        <div className="card state-card"><Icon name="search" size={22} /><div><b>No devices match</b><p>Try another search or filter.</p></div>
          <button className="btn" onClick={() => { setQ(""); setFilter("all"); }}>Clear</button></div>
      )}

      <div className="devices">
        {shown.map((d) => {
          const st = stateOf(d);
          const seen = when(d.last_seen);
          const synced = when(d.last_sync);
          const drift = d.clock_drift_minutes !== null && Math.abs(d.clock_drift_minutes) > 5;
          return (
            <div key={d.id} className={`card dev-card st-${st}`}>
              <div className="dev-head">
                <div className="dev-ic"><Icon name={d.brand === "zkteco" ? "fingerprint" : "devices"} size={20} /></div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 title={d.name}>{d.name}</h3>
                  <span className="muted small">{d.location || "No location"}</span>
                </div>
                <span className={`badge ${STATE[st].badge}`}>{st === "online" || st === "offline" ? <span className={`dot ${st}`} style={{ marginRight: 0 }} /> : null}{STATE[st].label}</span>
              </div>

              <div className="row" style={{ gap: 6, marginTop: 12 }}>
                <span className={`badge ${d.brand === "zkteco" ? "amber" : "violet"}`}>{BRANDS[d.brand]?.label || "Biomax"}</span>
                <span className={`badge ${d.mode === "push" ? "blue" : ""}`}>{d.mode === "push" ? "Push · real-time" : "Pull · SDK"}</span>
                {d.ip && <span className="badge">{Number(d.protocol) === 1 ? "UDP" : "TCP"}</span>}
              </div>

              <dl className="dev-grid">
                <div><dt>Address</dt><dd className="mono">{d.ip ? `${d.ip}:${d.port}` : "—"}</dd></div>
                <div><dt>Machine no.</dt><dd className="mono">{d.machine_no ?? "—"}</dd></div>
                <div><dt>Serial / dev_id</dt><dd className="mono" title={d.device_sn || ""}>{d.device_sn || "—"}</dd></div>
                <div><dt>Punches stored</dt><dd className="tnum">{(d.log_count || 0).toLocaleString()}</dd></div>
                <div><dt>Last seen</dt><dd title={seen.abs}>{seen.rel}</dd></div>
                <div><dt>Last sync</dt><dd title={synced.abs}>{d.mode === "push" && !d.last_sync ? "Live (push)" : synced.rel}</dd></div>
                {d.sdk?.users !== undefined && <div><dt>On device</dt><dd>{d.sdk.users} users · {d.sdk.fingerprints ?? "?"} FP · {d.sdk.cards ?? "?"} cards</dd></div>}
                {d.sdk?.productCode && <div><dt>Model</dt><dd title={d.sdk.serialNumber}>{d.sdk.productCode}</dd></div>}
              </dl>

              {d.ip && (
                <label className="check dev-auto">
                  <input type="checkbox" checked={!!d.auto_sync} onChange={() => toggleAuto(d)} />
                  Auto-sync <span className="muted">{d.auto_sync ? (d.mode === "push" ? "· after each heartbeat" : `· every ${interval} min`) : "· off"}</span>
                </label>
              )}

              {drift && (
                <div className="dev-alert amber"><Icon name="clock" size={15} />
                  <span>Clock is {fmtDrift(d.clock_drift_minutes)}. Punches will get the wrong time. <button className="btn link" onClick={() => act(d, "settime", "Setting time")}>Set time</button></span>
                </div>
              )}
              {d.last_error && (
                <div className="dev-alert red"><Icon name="alert" size={15} /><span>{d.last_error}</span></div>
              )}

              <div className="dev-actions">
                {busy[d.id] || d.syncing ? (
                  <span className="muted row" style={{ gap: 6 }}><span className="spinner" />{busy[d.id] || "Syncing"}…</span>
                ) : d.ip ? (
                  <>
                    <button className="btn sm primary" onClick={() => act(d, "sync", "Downloading new logs")}><Icon name="download" size={14} />Sync now</button>
                    <button className="btn sm" onClick={() => act(d, "test", "Testing connection")}>Test</button>
                  </>
                ) : (
                  <span className="muted small">Add the IP address to enable SDK actions</span>
                )}
                <div style={{ flex: 1 }} />
                <button className="btn sm ghost" onClick={() => setDetail(d)}>Details</button>
                <div style={{ position: "relative" }}>
                  <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setMenu(menu === d.id ? null : d.id)} aria-label="More actions"><Icon name="more" /></button>
                  {menu === d.id && (
                    <>
                      <div style={{ position: "fixed", inset: 0, zIndex: 30 }} onClick={() => setMenu(null)} />
                      <div className="menu" style={{ bottom: 36, top: "auto" }}>
                        <button onClick={() => { setMenu(null); setEditing({ ...d }); }}><Icon name="edit" size={16} />Edit</button>
                        {d.ip && <>
                          <button onClick={() => act(d, "users", "Importing users")}><Icon name="users" size={16} />Import users</button>
                          <button onClick={() => act(d, "settime", "Setting time")}><Icon name="clock" size={16} />Set device time</button>
                          <button onClick={() => act(d, "sync-all", "Re-downloading all logs")}><Icon name="refresh" size={16} />Re-download all logs</button>
                        </>}
                        <div className="sep" />
                        {d.ip && <button onClick={() => act(d, "clearlogs", "Clearing device logs")} style={{ color: "var(--red)" }}><Icon name="trash" size={16} />Clear logs on device</button>}
                        <button onClick={() => remove(d)} style={{ color: "var(--red)" }}><Icon name="x" size={16} />Remove device</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editing && <DeviceForm device={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {detail && <DeviceDetail device={devices?.find((x) => x.id === detail.id) || detail} interval={interval} onClose={() => setDetail(null)}
        onEdit={(d) => { setDetail(null); setEditing({ ...d }); }} onAction={(a, l) => act(detail, a, l)} busy={busy[detail.id]} />}
    </>
  );
}

function Tile({ label, value, hint, tone }) {
  return (
    <div className="card stat">
      <div className="label">{label}</div>
      <div className="value" style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
      {hint && <div className="muted small" style={{ marginTop: 2 }}>{hint}</div>}
    </div>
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
        <div className="dev-alert amber" style={{ marginTop: 0, marginBottom: 14 }}>
          <Icon name="alert" size={15} /> {BRANDS[f.brand].sdk} is not available: {sdk[f.brand]?.error} You can still save the device; connecting will work once the SDK is installed.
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

function DeviceDetail({ device, interval, onClose, onEdit, onAction, busy }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    apiFetch(`/api/devices/${device.id}`).then((r) => (r.ok ? setData(r) : setErr(r.error)));
  }, [device.id, device.last_sync, device.last_seen, busy]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const info = { ...(device.info || {}) };
  if (device.mode === "push" && info.sdk) {
    for (const [k, v] of Object.entries(info.sdk)) info[`sdk.${k}`] = v;
    delete info.sdk;
  }
  const st = stateOf(device);
  const rows = [
    ["Brand", BRANDS[device.brand]?.label || "Biomax"],
    ["Mode", device.mode === "push" ? "Push (device → server)" : "Pull (SDK over TCP/IP)"],
    ["Address", device.ip ? `${device.ip}:${device.port}` : "—"],
    ["Protocol", device.ip ? (Number(device.protocol) === 1 ? "UDP" : "TCP") : "—"],
    ["Machine no.", device.machine_no ?? "—"],
    ["Serial / dev_id", device.device_sn || "—"],
    ["Location", device.location || "—"],
    ["Auto-sync", device.ip ? (device.auto_sync ? `On (${device.mode === "push" ? "after heartbeat" : `every ${interval} min`})` : "Off") : "—"],
    ["Last seen", device.last_seen ? `${when(device.last_seen).rel} · ${device.last_seen}` : "Never"],
    ["Last sync", device.last_sync ? `${when(device.last_sync).rel} · ${device.last_sync}` : "Never"],
    ["Added", device.created_at || "—"],
  ];
  return (
    <>
      <div className="drawer-back" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Device details" style={{ width: "min(620px, 100vw)" }}>
        <div className="drawer-head">
          <div className="row between" style={{ alignItems: "flex-start" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>{device.name}</h2>
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <span className={`badge ${STATE[st].badge}`}>{STATE[st].label}</span>
                <span className="muted small">{(device.log_count || 0).toLocaleString()} punches stored</span>
              </div>
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            {device.ip && <>
              <button className="btn sm primary" disabled={!!busy} onClick={() => onAction("sync", "Downloading new logs")}><Icon name="download" size={14} />Sync now</button>
              <button className="btn sm" disabled={!!busy} onClick={() => onAction("test", "Testing connection")}>Test connection</button>
            </>}
            <button className="btn sm" onClick={() => onEdit(device)}><Icon name="edit" size={14} />Edit</button>
            {busy && <span className="muted small row" style={{ gap: 6 }}><span className="spinner" />{busy}…</span>}
          </div>
        </div>
        <div className="drawer-body">
          {device.last_error && <div className="dev-alert red" style={{ marginTop: 0 }}><Icon name="alert" size={15} /><span><b>Last error:</b> {device.last_error}</span></div>}
          <div className="form-section">Connection</div>
          <dl className="kv">{rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className={/Address|Serial|Machine/.test(k) ? "mono" : ""}>{v}</dd></Fragment>)}</dl>

          <div className="form-section">Reported by device</div>
          {Object.keys(info).filter((k) => k !== "ok").length === 0 ? (
            <p className="muted">Nothing yet. {device.ip ? "Run Test connection to read it from the device." : "Waiting for the device to report."}</p>
          ) : (
            <dl className="kv">
              {Object.entries(info).filter(([k]) => k !== "ok").map(([k, v]) => (
                <Fragment key={k}><dt>{k}</dt><dd className="mono">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></Fragment>
              ))}
            </dl>
          )}

          <div className="form-section">Activity</div>
          {err && <p className="err">{err}</p>}
          {!data && !err && <div className="skeleton" style={{ height: 120 }} />}
          {data?.history.length === 0 && <p className="muted">No sync or test activity yet.</p>}
          {data?.history.length > 0 && (
            <div className="timeline">
              {data.history.map((h) => (
                <div key={h.id} className={`tl-item ${h.ok ? "ok" : "fail"}`}>
                  <span className="tl-dot"><Icon name={h.ok ? "check" : "x"} size={11} /></span>
                  <div>
                    <div className="row" style={{ gap: 8 }}>
                      <b>{ACTION_LABEL[h.action] || h.action}</b>
                      {h.records > 0 && <span className="badge green">+{h.records}</span>}
                      <span className="muted small" title={h.created_at}>{when(h.created_at).rel}</span>
                    </div>
                    <div className={h.ok ? "muted small" : "err"}>{h.message}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {device.ip && (
            <>
              <div className="form-section">Maintenance</div>
              <div className="grid" style={{ gap: 8 }}>
                <button className="btn" disabled={!!busy} onClick={() => onAction("users", "Importing users")}><Icon name="users" size={16} />Import users from device</button>
                <button className="btn" disabled={!!busy} onClick={() => onAction("sync-all", "Re-downloading all logs")}><Icon name="refresh" size={16} />Re-download all logs</button>
                <button className="btn" disabled={!!busy} onClick={() => onAction("settime", "Setting time")}><Icon name="clock" size={16} />Sync device clock with server</button>
                <button className="btn danger" disabled={!!busy} onClick={() => onAction("clearlogs", "Clearing device logs")}><Icon name="trash" size={16} />Clear logs stored on device</button>
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}

const ACTION_LABEL = { info: "Connection test", logs: "Log sync", "logs-all": "Full re-download", users: "User import", settime: "Set time",
  clearlogs: "Clear device logs", adduser: "Upload user", deluser: "Delete user", enable: "Enable/disable user", push: "Push", heartbeat: "Heartbeat", register: "Auto-registered" };
