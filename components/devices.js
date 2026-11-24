"use client";
// Shared device constants and the add/edit device form (used by Devices and Integrations).
import { useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast } from "./ui";
import Icon from "./icons";

export const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Riyadh", "Asia/Dhaka", "Asia/Kathmandu", "Europe/London", "America/New_York", "UTC"];

export const BRANDS = {
  biomax: { label: "Biomax", sdk: "Biomax FK SDK", port: 5005, note: "TCP/IP via SDK, or real-time push to this server" },
  zkteco: { label: "ZKTeco", sdk: "ZKTeco Standalone SDK", port: 4370, note: "TCP/IP via the ZKTeco Standalone SDK" },
};

export const EMPTY = { brand: "", name: "", mode: "pull", ip: "", port: 5005, machine_no: 1, comm_password: "", protocol: 0, device_sn: "", location: "", branch: "", timezone: "", notes: "", enabled: 1, auto_sync: 1 };

// state shown on the card: syncing > disabled > online/offline/unknown
export const stateOf = (d) => (d.syncing ? "syncing" : !d.enabled ? "disabled" : d.status || "unknown");
export const STATE = {
  online: { label: "Online", badge: "green" },
  offline: { label: "Offline", badge: "red" },
  syncing: { label: "Syncing…", badge: "blue" },
  disabled: { label: "Disabled", badge: "" },
  unknown: { label: "Not checked", badge: "" },
};

export function fmtDrift(m) {
  const a = Math.abs(m);
  const txt = a >= 1440 ? `${Math.round(a / 1440)} day(s)` : a >= 60 ? `${Math.round(a / 60)} hour(s)` : `${a} min`;
  return `${txt} ${m < 0 ? "behind" : "ahead"}`;
}

export function DeviceForm({ device, branches, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ ...device, comm_password: "", brand: device.brand || (device.id ? "biomax" : "") });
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
            <Field label="Comm password" hint={f.id ? (device.has_comm_password ? "A password is set. Leave blank to keep it." : "Not set. Leave blank for none.") : "Leave blank if the terminal has none"}>
              <input type="password" inputMode="numeric" autoComplete="new-password" value={f.comm_password} onChange={set("comm_password")}
                placeholder={f.id && device.has_comm_password ? "••••••" : "0"} />
            </Field>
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
        <Field label="Branch"><input list="dev-branches" value={f.branch || ""} onChange={set("branch")} placeholder="Head Office" /></Field>
        <Field label="Location"><input value={f.location || ""} onChange={set("location")} placeholder="Main gate, 2nd floor…" /></Field>
        <Field label="Timezone" hint="For reference; the device clock is set from this server">
          <input list="dev-tz" value={f.timezone || ""} onChange={set("timezone")} placeholder="Asia/Kolkata" />
        </Field>
      </div>
      <datalist id="dev-tz">{TIMEZONES.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id="dev-branches">{(branches || []).map((b) => <option key={b} value={b} />)}</datalist>
      <Field label="Notes"><textarea rows={2} value={f.notes || ""} onChange={set("notes")} placeholder="Installer, mounting, firmware, anything useful" /></Field>
      <div className="row" style={{ marginTop: 16, gap: 20 }}>
        <label className="check"><input type="checkbox" checked={!!f.enabled} onChange={set("enabled")} /> Enabled</label>
        {(f.mode === "pull" || f.ip) && <label className="check"><input type="checkbox" checked={!!f.auto_sync} onChange={set("auto_sync")} /> Auto-download logs via SDK on schedule</label>}
      </div>
    </Modal>
  );
}

