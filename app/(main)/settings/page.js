"use client";
import { useEffect, useState } from "react";
import { apiFetch, Field, useToast, setQuery } from "@/components/ui";
import IntegrationsPanel from "@/components/IntegrationsPanel";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const TABS = [["general", "General"], ["integrations", "Integrations"]];

export default function SettingsPage() {
  const [tab, setTab] = useState(null);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    setTab(TABS.some(([k]) => k === t) ? t : "general");
  }, []);
  const choose = (k) => { setTab(k); setQuery(k === "general" ? {} : { tab: k }); };
  return (
    <>
      <div className="page-head"><div><h1>Settings</h1><p>System preferences and connected biometric devices.</p></div></div>
      <div className="tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => choose(k)}>{l}</button>)}
      </div>
      {tab === "general" && <GeneralSettings />}
      {tab === "integrations" && <IntegrationsPanel embedded />}
    </>
  );
}

function GeneralSettings() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [s, setS] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [pw, setPw] = useState({ current: "", next: "" });

  const load = async () => {
    const r = await apiFetch("/api/settings");
    if (r.ok) { setData(r); setS(r.settings); }
  };
  useEffect(() => {
    load();
    apiFetch("/api/shifts").then((r) => r.ok && setShifts(r.shifts));
  }, []);

  if (!s) return <div className="muted">Loading…</div>;
  const off = String(s.weekly_off || "").split(",").filter(Boolean);
  const toggleDay = (i) => {
    const next = off.includes(String(i)) ? off.filter((x) => x !== String(i)) : [...off, String(i)];
    setS({ ...s, weekly_off: next.sort().join(",") });
  };
  const save = async () => {
    const r = await apiFetch("/api/settings", { method: "PUT", data: s });
    toast(r.ok ? "Settings saved" : r.error, r.ok ? "success" : "error");
    load();
  };
  const changePw = async () => {
    const r = await apiFetch("/api/auth", { method: "POST", data: { action: "password", ...pw } });
    toast(r.ok ? "Password changed" : r.error, r.ok ? "success" : "error");
    if (r.ok) setPw({ current: "", next: "" });
  };

  return (
    <>
      <div className="card">
        <h2>General</h2>
        <div className="form-grid">
          <Field label="Company name"><input value={s.company_name || ""} onChange={(e) => setS({ ...s, company_name: e.target.value })} /></Field>
          <Field label="Auto-sync interval (minutes)" hint="How often pull devices are polled for new punches">
            <input type="number" min={1} value={s.sync_interval_minutes} onChange={(e) => setS({ ...s, sync_interval_minutes: e.target.value })} />
          </Field>
          <Field label="Default shift for new / imported employees">
            <select value={s.default_shift_id || ""} onChange={(e) => setS({ ...s, default_shift_id: e.target.value })}>
              <option value="">— none —</option>
              {shifts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
          <Field label="Biomax SDK folder" hint={data.sdkOk ? "FK623Attend.dll found" : "FK623Attend.dll NOT found in this folder"}>
            <input value={s.sdk_dir || ""} onChange={(e) => setS({ ...s, sdk_dir: e.target.value })} />
          </Field>
        </div>
        <label className="check" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={s.auto_push_employees !== "0"}
            onChange={(e) => setS({ ...s, auto_push_employees: e.target.checked ? "1" : "0" })} />
          Automatically add employees to devices (active employees missing on a device are uploaded during auto-sync)
        </label>
        <div style={{ marginTop: 14 }}>
          <div className="field" style={{ marginBottom: 6 }}>Weekly off days</div>
          <div className="row">
            {DAYS.map((d, i) => (
              <label key={d} className="check"><input type="checkbox" checked={off.includes(String(i))} onChange={() => toggleDay(i)} /> {d}</label>
            ))}
          </div>
        </div>
        <div style={{ marginTop: 18 }}><button className="btn primary" onClick={save}>Save settings</button></div>
      </div>

      <div className="card">
        <h2>Device connectivity</h2>
        <dl className="kv" style={{ gridTemplateColumns: "220px 1fr" }}>
          <dt>SDK bridges</dt><dd>{data.bridgeOk ? <span className="badge green">Ready</span> : <span className="badge red">Missing – run npm run build:bridge</span>}</dd>
          <dt>Biomax SDK</dt><dd>{data.sdk.biomax.ok ? <span className="badge green">Installed</span> : <><span className="badge red">Not found</span> <span className="small muted">{data.sdk.biomax.error}</span></>}</dd>
          <dt>ZKTeco Standalone SDK</dt><dd>{data.sdk.zkteco.ok ? <span className="badge green">Installed</span> : <><span className="badge red">Not installed</span> <span className="small muted">{data.sdk.zkteco.error}</span></>}</dd>
          <dt>This server&apos;s LAN IP</dt><dd className="mono">{data.lan.join(", ") || "-"}</dd>
          <dt>Push server address for devices</dt><dd className="mono">{(data.lan[0] || "<server-ip>")} : {data.port}{data.pushPort ? ` (or ${data.pushPort})` : ""}</dd>
        </dl>
        <p className="muted small" style={{ marginBottom: 0 }}>
          <b>Pull mode:</b> the terminal must be reachable on its IP/port (default 5005) from this PC. <b>Push mode:</b> on the terminal set
          Comm → Server/Cloud address to the IP above with port {data.port}; the device appears automatically under Devices.
        </p>
      </div>

      <div className="card">
        <h2>Change admin password</h2>
        <div className="filters" style={{ marginBottom: 0 }}>
          <Field label="Current password"><input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
          <Field label="New password"><input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <button className="btn" onClick={changePw}>Change password</button>
        </div>
      </div>

      <div className="card">
        <h2>Recent device activity</h2>
        <div className="table-wrap" style={{ maxHeight: 360, overflow: "auto" }}>
          <table>
            <thead><tr><th>Time</th><th>Device</th><th>Action</th><th>Result</th><th>Message</th></tr></thead>
            <tbody>
              {data.history.length === 0 && <tr><td colSpan={5} className="empty">No activity yet</td></tr>}
              {data.history.map((h) => (
                <tr key={h.id}>
                  <td className="mono">{h.created_at}</td>
                  <td>{h.device_name || "-"}</td>
                  <td>{h.action}</td>
                  <td><span className={`badge ${h.ok ? "green" : "red"}`}>{h.ok ? "OK" : "Failed"}</span></td>
                  <td style={{ whiteSpace: "normal" }}>{h.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
