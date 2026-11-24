"use client";
// Multi-device integration manager (Biomax / ZKTeco). Used by /integrations and by the Integrations tab in Settings.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch, Modal, useToast, when } from "./ui";
import Icon from "./icons";
import { BRANDS, EMPTY, stateOf, STATE, DeviceForm } from "./devices";
import DeviceUserMapping from "./DeviceUserMapping";

const FILTERS = { q: "", brand: "", status: "", mode: "", branch: "", location: "" };
const BULK = {
  test: { label: "Test connection", verb: "Testing", needsIp: true },
  sync: { label: "Sync new logs", verb: "Syncing", needsIp: true },
  enable: { label: "Enable", verb: "Enabling", value: 1 },
  disable: { label: "Disable", verb: "Disabling", value: 0, api: "enable" },
};

export default function IntegrationsPanel({ embedded = false }) {
  const toast = useToast();
  const [devices, setDevices] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [f, setF] = useState(FILTERS);
  const [sel, setSel] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [bulkAdd, setBulkAdd] = useState(null);
  const [run, setRun] = useState(null); // {action, items: [{id,name,state,message}]}
  const [rowBusy, setRowBusy] = useState({});

  const load = useCallback(async () => {
    const r = await apiFetch("/api/devices");
    if (r.ok) { setDevices(r.devices); setError(""); } else setError(r.error || "Could not load devices");
  }, []);
  useEffect(() => {
    load();
    apiFetch("/api/settings").then((r) => r.ok && setSettings(r));
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const opts = useMemo(() => {
    const uniq = (k) => [...new Set((devices || []).map((d) => d[k]).filter(Boolean))].sort();
    return { branch: uniq("branch"), location: uniq("location") };
  }, [devices]);

  const shown = (devices || []).filter((d) => {
    const st = stateOf(d);
    if (f.q && !`${d.name} ${d.ip || ""} ${d.device_sn || ""} ${d.branch || ""} ${d.location || ""} ${d.notes || ""}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.brand && (d.brand || "biomax") !== f.brand) return false;
    if (f.mode && d.mode !== f.mode) return false;
    if (f.branch && d.branch !== f.branch) return false;
    if (f.location && d.location !== f.location) return false;
    if (f.status === "errors") return !!d.last_error;
    if (f.status === "never") return !d.last_seen;
    if (f.status && f.status !== "errors" && f.status !== "never") return st === f.status || (f.status === "offline" && st === "unknown");
    return true;
  });
  const allSel = shown.length > 0 && shown.every((d) => sel.has(d.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const filtersOn = Object.values(f).some(Boolean);

  // Runs one action over many devices, 4 at a time (calls to the same device are queued server-side anyway).
  const runBulk = async (action, targets) => {
    const cfg = BULK[action];
    if ((action === "sync" || action === "disable") && !confirm(`${cfg.label} on ${targets.length} device(s)?`)) return;
    const items = targets.map((d) => ({ id: d.id, name: d.name, state: cfg.needsIp && !d.ip ? "skipped" : "queued",
      message: cfg.needsIp && !d.ip ? "No IP address – push-only device" : "" }));
    setRun({ action, items });
    const queue = items.filter((i) => i.state === "queued");
    const update = (id, patch) => setRun((r) => r && ({ ...r, items: r.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift();
        update(it.id, { state: "running" });
        const r = await apiFetch(`/api/devices/${it.id}`, { method: "POST", data: { action: cfg.api || action, value: cfg.value } });
        update(it.id, { state: r.ok ? "ok" : "failed", message: r.ok ? r.message || "Done" : r.error });
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    load();
  };

  const rowAction = async (d, action, label) => {
    setRowBusy((b) => ({ ...b, [d.id]: label }));
    const cfg = BULK[action] || {};
    const r = await apiFetch(`/api/devices/${d.id}`, { method: "POST", data: { action: cfg.api || action, value: cfg.value } });
    setRowBusy((b) => ({ ...b, [d.id]: null }));
    toast(r.ok ? `${d.name}: ${r.message || "done"}` : `${d.name}: ${r.error}`, r.ok ? "success" : "error");
    load();
  };

  const count = (brand) => {
    const list = (devices || []).filter((d) => (d.brand || "biomax") === brand);
    return { total: list.length, online: list.filter((d) => d.status === "online").length, errors: list.filter((d) => d.last_error).length };
  };

  return (
    <>
      <div className={embedded ? "section-head" : "page-head"}>
        <div>
          {embedded ? <h2 style={{ margin: 0 }}>Biometric device integrations</h2> : <h1>Integrations</h1>}
          <p>Connect and manage biometric terminals across branches. Each vendor talks to this server through its own SDK bridge.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setBulkAdd([newRow("biomax")])}><Icon name="plus" size={16} />Add several</button>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}><Icon name="plus" size={16} />Add device</button>
        </div>
      </div>

      <div className="grid cols-2" style={{ marginBottom: 16 }}>
        <Connector brand="biomax" sdk={settings?.sdk?.biomax} counts={count("biomax")} settings={settings}
          onAdd={() => setEditing({ ...EMPTY, brand: "biomax", port: 5005 })} onFilter={() => setF({ ...FILTERS, brand: "biomax" })} />
        <Connector brand="zkteco" sdk={settings?.sdk?.zkteco} counts={count("zkteco")} settings={settings}
          onAdd={() => setEditing({ ...EMPTY, brand: "zkteco", port: 4370, mode: "pull" })} onFilter={() => setF({ ...FILTERS, brand: "zkteco" })} />
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="fleet-head">
          <div>
            <h2 style={{ margin: 0 }}>Device fleet</h2>
            <p className="muted small" style={{ margin: "2px 0 0" }}>{devices ? `${shown.length} of ${devices.length} device${devices.length === 1 ? "" : "s"}` : "Loading…"}</p>
          </div>
          <div className="emp-filters" style={{ margin: 0 }}>
            <div className="input-icon">
              <Icon name="search" size={15} />
              <input placeholder="Name, IP, serial, branch, notes" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} style={{ width: 220 }} aria-label="Search devices" />
            </div>
            <select value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} aria-label="Vendor" className={f.brand ? "on" : ""}>
              <option value="">All vendors</option><option value="biomax">Biomax</option><option value="zkteco">ZKTeco</option>
            </select>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status" className={f.status ? "on" : ""}>
              <option value="">Any status</option><option value="online">Online</option><option value="offline">Offline</option>
              <option value="errors">Has errors</option><option value="disabled">Disabled</option><option value="never">Never connected</option>
            </select>
            <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} aria-label="Mode" className={f.mode ? "on" : ""}>
              <option value="">Pull &amp; push</option><option value="pull">Pull (SDK)</option><option value="push">Push (real-time)</option>
            </select>
            {opts.branch.length > 0 && (
              <select value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })} aria-label="Branch" className={f.branch ? "on" : ""}>
                <option value="">All branches</option>{opts.branch.map((b) => <option key={b}>{b}</option>)}
              </select>
            )}
            {opts.location.length > 0 && (
              <select value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} aria-label="Location" className={f.location ? "on" : ""}>
                <option value="">All locations</option>{opts.location.map((b) => <option key={b}>{b}</option>)}
              </select>
            )}
            {filtersOn && <button className="btn ghost sm" onClick={() => setF(FILTERS)}><Icon name="x" size={14} />Clear</button>}
          </div>
        </div>

        {sel.size > 0 && (
          <div className="selbar" style={{ margin: "0 16px 12px" }}>
            <b>{sel.size} selected</b>
            <button className="btn sm link" onClick={() => setSel(new Set())}>Clear</button>
            <div style={{ flex: 1 }} />
            {Object.entries(BULK).map(([k, b]) => (
              <button key={k} className={`btn sm${k === "disable" ? " danger" : k === "sync" ? " primary" : ""}`}
                onClick={() => runBulk(k, (devices || []).filter((d) => sel.has(d.id)))}>{b.label}</button>
            ))}
          </div>
        )}

        {error ? (
          <div className="state-card" style={{ color: "var(--red)" }}><Icon name="alert" size={22} /><div><b>Couldn't load devices</b><p>{error}</p></div><button className="btn" onClick={load}>Retry</button></div>
        ) : !devices ? (
          <div style={{ padding: 16 }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 34, marginBottom: 8 }} />)}</div>
        ) : devices.length === 0 ? (
          <div className="state-card"><Icon name="devices" size={24} /><div><b>No devices connected yet</b><p>Add terminals one at a time, several at once, or point a Biomax push terminal at this server.</p></div>
            <button className="btn primary" onClick={() => setBulkAdd([newRow("biomax")])}>Add devices</button></div>
        ) : shown.length === 0 ? (
          <div className="state-card"><Icon name="search" size={22} /><div><b>No devices match these filters</b></div><button className="btn" onClick={() => setF(FILTERS)}>Clear filters</button></div>
        ) : (
          <div className="table-wrap" style={{ border: 0, borderRadius: 0, borderTop: "1px solid var(--border)" }}>
            <table className="fleet-table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}><input type="checkbox" checked={allSel} aria-label="Select all shown"
                    onChange={() => setSel(allSel ? new Set() : new Set(shown.map((d) => d.id)))} /></th>
                  <th>Device</th><th>Vendor &amp; mode</th><th>Address</th><th>Branch / location</th><th>Status</th><th>Seen / synced</th><th className="num">Punches</th><th>Active</th><th />
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => {
                  const st = stateOf(d);
                  return (
                    <tr key={d.id} className={sel.has(d.id) ? "sel" : ""}>
                      <td><input type="checkbox" checked={sel.has(d.id)} onChange={() => toggle(d.id)} aria-label={`Select ${d.name}`} /></td>
                      <td style={{ maxWidth: 230 }}>
                        <b style={{ fontWeight: 600 }}>{d.name}</b>
                        <div className="muted small mono">{d.device_sn || "no serial yet"}{d.timezone ? ` · ${d.timezone}` : ""}</div>
                        {d.last_error && <div className="fleet-err" title={d.last_error}><Icon name="alert" size={12} />{d.last_error}</div>}
                      </td>
                      <td>
                        <span className={`badge ${d.brand === "zkteco" ? "amber" : "violet"}`}>{BRANDS[d.brand]?.label || "Biomax"}</span>{" "}
                        <span className={`badge ${d.mode === "push" ? "blue" : ""}`}>{d.mode === "push" ? "Push" : "Pull"}</span>
                        {d.ip && <div className="muted small">{Number(d.protocol) === 1 ? "UDP" : "TCP"} · M#{d.machine_no}{d.has_comm_password ? " · comm key set" : ""}</div>}
                      </td>
                      <td className="mono">{d.ip ? `${d.ip}:${d.port}` : <span className="muted">— push only</span>}</td>
                      <td>{d.branch || <span className="muted">—</span>}<div className="muted small">{d.location || ""}</div></td>
                      <td>{rowBusy[d.id] || d.syncing ? <span className="row muted small" style={{ gap: 6 }}><span className="spinner" />{rowBusy[d.id] || "Syncing"}…</span>
                        : <span className={`badge ${STATE[st].badge}`}>{STATE[st].label}</span>}</td>
                      <td className="small" style={{ lineHeight: 1.5 }}>
                        <div title={d.last_seen || ""}><span className="muted">Seen</span> {when(d.last_seen).rel}</div>
                        <div title={d.last_sync || ""}><span className="muted">Sync</span> {d.mode === "push" && !d.last_sync ? "live" : when(d.last_sync).rel}</div>
                      </td>
                      <td className="num">{(d.log_count || 0).toLocaleString()}</td>
                      <td>
                        <label className="switch" title={d.enabled ? "Enabled – click to disable" : "Disabled – click to enable"}>
                          <input type="checkbox" checked={!!d.enabled} onChange={() => rowAction(d, d.enabled ? "disable" : "enable", d.enabled ? "Disabling" : "Enabling")} />
                          <span />
                        </label>
                      </td>
                      <td className="num" style={{ whiteSpace: "nowrap" }}>
                        {d.ip && <>
                          <button className="icon-btn sm" style={{ display: "inline-grid" }} disabled={!!rowBusy[d.id]} title="Test connection" aria-label={`Test ${d.name}`} onClick={() => rowAction(d, "test", "Testing")}><Icon name="check" size={15} /></button>{" "}
                          <button className="icon-btn sm" style={{ display: "inline-grid" }} disabled={!!rowBusy[d.id] || !d.enabled} title={d.enabled ? "Sync new logs" : "Enable the device to sync"} aria-label={`Sync ${d.name}`} onClick={() => rowAction(d, "sync", "Syncing")}><Icon name="download" size={15} /></button>{" "}
                        </>}
                        <button className="icon-btn sm" style={{ display: "inline-grid" }} title="Edit" aria-label={`Edit ${d.name}`} onClick={() => setEditing({ ...d })}><Icon name="edit" size={15} /></button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>
        Disabled devices are skipped by auto-sync. More tools (import users, set time, re-download, activity history) are on the <Link href="/devices">Devices</Link> page.
      </p>

      <DeviceUserMapping />

      {editing && <DeviceForm device={editing} branches={opts.branch} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {bulkAdd && <BulkAdd rows={bulkAdd} setRows={setBulkAdd} branches={opts.branch} onClose={() => setBulkAdd(null)} onDone={() => { setBulkAdd(null); load(); }} />}
      {run && <BulkProgress run={run} onClose={() => { setRun(null); setSel(new Set()); }} />}
    </>
  );
}

function Connector({ brand, sdk, counts, settings, onAdd, onFilter }) {
  const b = BRANDS[brand];
  const ok = sdk?.ok;
  const lan = settings?.lan?.[0];
  return (
    <div className="card connector">
      <div className="row between" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <div className="row" style={{ gap: 12, flexWrap: "nowrap" }}>
          <span className={`dev-ic ${brand}`}><Icon name={brand === "zkteco" ? "fingerprint" : "devices"} size={20} /></span>
          <div>
            <h3 style={{ fontSize: 16 }}>{b.label}</h3>
            <span className="muted small">{b.sdk}</span>
          </div>
        </div>
        {!settings ? <span className="spinner" /> : ok
          ? <span className="badge green"><Icon name="check" size={12} />SDK ready</span>
          : <span className="badge red" title={sdk?.error || ""}><Icon name="alert" size={12} />SDK not found</span>}
      </div>
      {settings && !ok && sdk?.error && <div className="dev-alert red" style={{ marginTop: 10 }}><Icon name="alert" size={14} /><span>{sdk.error}</span></div>}

      <div className="conn-stats">
        <button onClick={onFilter}><b>{counts.total}</b><span>devices</span></button>
        <button onClick={onFilter}><b style={{ color: counts.online ? "var(--green)" : undefined }}>{counts.online}</b><span>online</span></button>
        <button onClick={onFilter}><b style={{ color: counts.errors ? "var(--red)" : undefined }}>{counts.errors}</b><span>with errors</span></button>
      </div>

      <ul className="conn-notes">
        {brand === "biomax" ? <>
          <li><b>Pull (SDK):</b> server connects to the terminal on TCP port <b className="mono">5005</b> and downloads new punches every sync.</li>
          <li><b>Push (real-time):</b> set the terminal's server to {lan ? <b className="mono">{lan}</b> : "this PC's IP"} port <b className="mono">{settings?.port || 5000}</b>{settings?.pushPort ? <> or <b className="mono">{settings.pushPort}</b></> : null}. It registers itself on first contact.</li>
          <li>Needs <span className="mono">FK623Attend.dll</span> (32-bit) in the SDK folder set under Settings, and <span className="mono">npm run build:bridge</span>.</li>
        </> : <>
          <li><b>Pull only:</b> server connects on TCP port <b className="mono">4370</b>. ZKTeco has no "new logs" marker, so every sync reads all logs and skips duplicates.</li>
          <li>Install the ZKTeco <b>Standalone SDK</b> and run its register script as Administrator (<span className="mono">zkemkeeper.dll</span>). The USB "ZKFinger" driver does not work with terminals.</li>
          <li>Set the machine number and comm key to match the terminal's communication settings.</li>
        </>}
      </ul>
      <button className="btn sm" onClick={onAdd}><Icon name="plus" size={14} />Add {b.label} device</button>
    </div>
  );
}

const newRow = (brand) => ({ key: Math.random(), brand, name: "", ip: "", port: BRANDS[brand].port, machine_no: 1, mode: "pull", branch: "", location: "", comm_password: "", result: null });

function BulkAdd({ rows, setRows, branches, onClose, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState(true);
  const upd = (key, patch) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setBrand = (r, brand) => upd(r.key, { brand, port: Object.values(BRANDS).some((b) => Number(r.port) === b.port) ? BRANDS[brand].port : r.port, mode: brand === "zkteco" ? "pull" : r.mode });
  const pending = rows.filter((r) => r.result?.state !== "ok");
  const save = async () => {
    setBusy(true);
    let added = 0;
    const out = [...rows];
    for (const [i, r] of out.entries()) {
      if (r.result?.state === "ok") continue;
      const res = await apiFetch("/api/devices", { method: "POST", data: { ...r, enabled: 1, auto_sync: 1 } });
      if (!res.ok) { out[i] = { ...r, result: { state: "failed", message: res.error } }; setRows([...out]); continue; }
      added++;
      out[i] = { ...r, result: { state: "ok", message: "Added" } };
      setRows([...out]);
      if (test && r.mode === "pull") {
        const t = await apiFetch(`/api/devices/${res.id}`, { method: "POST", data: { action: "test" } });
        out[i] = { ...out[i], result: { state: "ok", message: t.ok ? "Added · connected" : `Added · test failed: ${t.error}`, warn: !t.ok } };
        setRows([...out]);
      }
    }
    setBusy(false);
    if (added) toast(`${added} device(s) added`, "success");
    if (out.every((r) => r.result?.state === "ok")) onDone();
  };
  return (
    <Modal title="Add several devices" onClose={busy ? () => {} : onClose} wide
      footer={<>
        <label className="check small" style={{ marginRight: "auto" }}><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />Test pull devices after adding</label>
        <button className="btn" disabled={busy} onClick={rows.some((r) => r.result?.state === "ok") ? onDone : onClose}>{rows.some((r) => r.result?.state === "ok") ? "Done" : "Cancel"}</button>
        <button className="btn primary" disabled={busy || !pending.length} onClick={save}>{busy ? "Adding…" : `Add ${pending.length} device${pending.length === 1 ? "" : "s"}`}</button>
      </>}>
      <p className="muted" style={{ marginTop: 0 }}>One row per terminal. Pull devices need an IP; push devices need the device ID shown on the terminal and can also register themselves.</p>
      <div className="table-wrap bulk-add">
        <table>
          <thead><tr><th>Vendor</th><th>Mode</th><th>Name</th><th>IP / device ID</th><th>Port</th><th>M#</th><th>Comm key</th><th>Branch</th><th>Location</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const done = r.result?.state === "ok";
              return (
                <tr key={r.key}>
                  <td><select value={r.brand} disabled={done} onChange={(e) => setBrand(r, e.target.value)}><option value="biomax">Biomax</option><option value="zkteco">ZKTeco</option></select></td>
                  <td><select value={r.mode} disabled={done || r.brand === "zkteco"} onChange={(e) => upd(r.key, { mode: e.target.value })}><option value="pull">Pull</option><option value="push">Push</option></select></td>
                  <td><input value={r.name} disabled={done} onChange={(e) => upd(r.key, { name: e.target.value })} placeholder="Main gate" /></td>
                  <td>{r.mode === "push"
                    ? <input value={r.device_sn || ""} disabled={done} onChange={(e) => upd(r.key, { device_sn: e.target.value })} placeholder="dev_id" />
                    : <input value={r.ip} disabled={done} onChange={(e) => upd(r.key, { ip: e.target.value })} placeholder="192.168.1.201" />}</td>
                  <td><input type="number" value={r.port} disabled={done} onChange={(e) => upd(r.key, { port: e.target.value })} style={{ width: 80 }} /></td>
                  <td><input type="number" value={r.machine_no} disabled={done} onChange={(e) => upd(r.key, { machine_no: e.target.value })} style={{ width: 56 }} /></td>
                  <td><input type="password" autoComplete="new-password" inputMode="numeric" value={r.comm_password} disabled={done} onChange={(e) => upd(r.key, { comm_password: e.target.value })} placeholder="none" style={{ width: 80 }} /></td>
                  <td><input list="bulk-branches" value={r.branch} disabled={done} onChange={(e) => upd(r.key, { branch: e.target.value })} style={{ width: 120 }} /></td>
                  <td><input value={r.location} disabled={done} onChange={(e) => upd(r.key, { location: e.target.value })} style={{ width: 120 }} /></td>
                  <td>
                    {r.result ? <span className={`badge ${r.result.state === "ok" ? (r.result.warn ? "amber" : "green") : "red"}`} title={r.result.message}>{r.result.state === "ok" ? (r.result.warn ? "Added" : "✓") : "Failed"}</span>
                      : rows.length > 1 && <button className="icon-btn sm" aria-label="Remove row" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Icon name="x" size={14} /></button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <datalist id="bulk-branches">{branches.map((b) => <option key={b} value={b} />)}</datalist>
      {rows.filter((r) => r.result && (r.result.state === "failed" || r.result.warn)).map((r) => (
        <div key={r.key} className={r.result.state === "failed" ? "err" : "muted small"}>{r.name || "Row"}: {r.result.message}</div>
      ))}
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn sm" disabled={busy} onClick={() => setRows([...rows, { ...newRow(rows[rows.length - 1]?.brand || "biomax"), branch: rows[rows.length - 1]?.branch || "", location: rows[rows.length - 1]?.location || "" }])}><Icon name="plus" size={14} />Add row</button>
      </div>
    </Modal>
  );
}

function BulkProgress({ run, onClose }) {
  const cfg = BULK[run.action];
  const done = run.items.filter((i) => ["ok", "failed", "skipped"].includes(i.state)).length;
  const finished = done === run.items.length;
  const tone = { ok: "green", failed: "red", skipped: "", running: "blue", queued: "" };
  return (
    <Modal title={`${cfg.label} · ${done}/${run.items.length}`} onClose={finished ? onClose : () => {}}
      footer={<button className="btn primary" disabled={!finished} onClick={onClose}>{finished ? "Close" : `${cfg.verb}…`}</button>}>
      <div className="progress"><div style={{ width: `${(done / run.items.length) * 100}%` }} /></div>
      <div className="grid" style={{ gap: 6, marginTop: 12 }}>
        {run.items.map((i) => (
          <div key={i.id} className="list-row" style={{ alignItems: "flex-start" }}>
            <span className={`badge ${tone[i.state]}`} style={{ minWidth: 70, justifyContent: "center" }}>{i.state === "running" ? <span className="spinner" /> : i.state}</span>
            <div className="grow"><b>{i.name}</b>{i.message && <span className={i.state === "failed" ? "err" : ""} style={{ display: "block" }}>{i.message}</span>}</div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
