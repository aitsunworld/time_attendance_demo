"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch, Modal, Field, useToast, when } from "@/components/ui";
import Icon from "@/components/icons";
import DeviceUserMapping from "@/components/DeviceUserMapping";
import { BRANDS, EMPTY, stateOf, STATE, fmtDrift, DeviceForm } from "@/components/devices";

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
                  <span className="muted small">{[d.branch, d.location].filter(Boolean).join(" · ") || "No location"}</span>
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

          <div className="form-section">Users on this device</div>
          <DeviceUserMapping deviceId={device.id} compact />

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
