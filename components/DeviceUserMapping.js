"use client";
// Cross-device user ID mapping and blocked (deleted-employee) IDs. Metadata only: never biometric templates.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Modal, Field, useToast, when } from "./ui";
import Icon from "./icons";

const STATES = {
  linked: { label: "Linked", badge: "green", hint: "An employee in the software uses this ID" },
  unlinked: { label: "Unlinked", badge: "amber", hint: "On the device but no employee uses this ID" },
  suppressed: { label: "Blocked", badge: "red", hint: "Belonged to a deleted employee; punches are held, nobody is re-created" },
};
const SOURCE = { users: "user import", punch: "punches", upload: "sent from here" };

export default function DeviceUserMapping({ deviceId, compact = false }) {
  const toast = useToast();
  const [state, setState] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [act, setAct] = useState(null); // {mode: unblock|reenroll, row}

  const load = useCallback(async () => {
    const p = new URLSearchParams({ state, q, ...(deviceId ? { deviceId: String(deviceId) } : {}) });
    const r = await apiFetch(`/api/device-users?${p}`);
    if (r.ok) { setData(r); setError(""); } else setError(r.error);
  }, [state, q, deviceId]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  const block = async (row) => {
    if (!confirm(`Block ID ${row.user_id}? Punches from it will be held and no employee will be created for it.`)) return;
    const r = await apiFetch("/api/device-users", { method: "POST", data: { action: "suppress", user_id: row.user_id } });
    toast(r.ok ? r.message : r.error, r.ok ? "success" : "error");
    load();
  };

  const c = data?.counts || {};
  const total = (c.linked || 0) + (c.unlinked || 0) + (c.suppressed || 0);
  const blockedOnly = !deviceId ? (data?.suppressed || []).filter((s) => !s.devices) : [];

  return (
    <div className={compact ? "" : "card"} style={compact ? undefined : { marginTop: 16 }}>
      {!compact && (
        <div className="card-head" style={{ flexWrap: "wrap" }}>
          <div><h2>Device users</h2><p>Each user ID across every terminal, who it belongs to, and IDs blocked after an employee was deleted. Only names, card endings and status are shown: no fingerprint or face data.</p></div>
        </div>
      )}
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="pills">
          {[["", "All", total], ["linked", "Linked", c.linked], ["unlinked", "Unlinked", c.unlinked], ["suppressed", "Blocked", c.suppressed]].map(([k, l, n]) => (
            <button key={k || "all"} className={`pill${state === k ? " on" : ""}`} onClick={() => setState(k)}>{l} <span className="pill-n">{n || 0}</span></button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        <div className="input-icon"><Icon name="search" size={15} /><input placeholder="ID, name on device, employee" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label="Search device users" /></div>
      </div>

      {error && <div className="dev-alert red"><Icon name="alert" size={15} /><span>{error}</span></div>}
      {!data && !error && <div className="skeleton" style={{ height: 120 }} />}
      {data && data.rows.length === 0 && blockedOnly.length === 0 && (
        <div className="empty" style={{ padding: 24 }}>
          {q || state ? "Nothing matches." : "No device users recorded yet. They appear after Import users or the first punches from a device."}
        </div>
      )}
      {data && data.rows.length > 0 && (
        <div className="table-wrap" style={{ maxHeight: compact ? 320 : 480 }}>
          <table className="map-table">
            <thead><tr><th>User ID</th>{!deviceId && <th>Device</th>}<th>Name on device</th><th>Employee</th><th>State</th><th>Last seen</th><th /></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={`${r.device_id}-${r.user_id}`}>
                  <td className="mono"><b>{r.user_id}</b>{r.card_last4 && <div className="muted small">card ••{r.card_last4}</div>}</td>
                  {!deviceId && <td><span className={`dot ${r.device_status}`} />{r.device_name}<div className="muted small">{r.brand === "zkteco" ? "ZKTeco" : "Biomax"} · {r.mode}</div></td>}
                  <td>{r.name_on_device || <span className="muted">—</span>}{r.enabled === 0 && <span className="badge" style={{ marginLeft: 6 }}>disabled</span>}<div className="muted small">via {SOURCE[r.source] || r.source}</div></td>
                  <td>{r.state === "linked" ? <Link href={`/employees?open=${r.employee_id}`}>{r.employee_name}</Link>
                    : r.state === "suppressed" ? <span className="muted">was {r.former_name || "a deleted employee"}</span> : <span className="muted">—</span>}</td>
                  <td><span className={`badge ${STATES[r.state].badge}`} title={STATES[r.state].hint}>{STATES[r.state].label}</span>
                    {r.held_punches > 0 && <div className="muted small">{r.held_punches} punch(es) held</div>}</td>
                  <td title={r.last_punch || r.last_seen || ""}>{when(r.last_punch || r.last_seen).rel}{r.last_punch && <div className="muted small">last punch</div>}</td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    {r.state === "suppressed" && <>
                      <button className="btn sm" onClick={() => setAct({ mode: "reenroll", row: r })}>Re-enroll</button>{" "}
                      <button className="btn sm ghost" onClick={() => setAct({ mode: "unblock", row: r })}>Unblock</button>
                    </>}
                    {r.state === "unlinked" && <button className="btn sm ghost danger" onClick={() => block(r)}>Block</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {blockedOnly.length > 0 && (state === "" || state === "suppressed") && (
        <>
          <div className="form-section">Blocked IDs not seen on any device yet</div>
          {blockedOnly.map((s) => (
            <div key={s.user_id} className="list-row">
              <span className="badge red">Blocked</span>
              <div className="grow"><b className="mono">{s.user_id}</b><span>was {s.former_name || "unknown"} · deleted {when(s.suppressed_at).rel}{s.suppressed_by ? ` by ${s.suppressed_by}` : ""}</span></div>
              <button className="btn sm" onClick={() => setAct({ mode: "reenroll", row: { ...s, held_punches: s.held_punches } })}>Re-enroll</button>
              <button className="btn sm ghost" onClick={() => setAct({ mode: "unblock", row: s })}>Unblock</button>
            </div>
          ))}
        </>
      )}

      {act && <SuppressionDialog act={act} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); }} />}
    </div>
  );
}

function SuppressionDialog({ act, onClose, onDone }) {
  const toast = useToast();
  const { mode, row } = act;
  const [name, setName] = useState(row.former_name || "");
  const [restore, setRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const r = await apiFetch("/api/device-users", { method: "POST", data: { action: mode === "reenroll" ? "reenroll" : "unsuppress", user_id: row.user_id, name, restore_punches: restore } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(r.message, "success");
    onDone();
  };
  return (
    <Modal title={mode === "reenroll" ? `Re-enroll ID ${row.user_id}` : `Unblock ID ${row.user_id}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={run}>{busy ? "Saving…" : mode === "reenroll" ? "Re-enroll" : "Unblock"}</button></>}>
      <p style={{ marginTop: 0 }}>
        This ID belonged to <b>{row.former_name || "a deleted employee"}</b>{row.suppressed_at ? <>, deleted {when(row.suppressed_at).rel}</> : null}.{" "}
        {mode === "reenroll" ? "An employee with this ID is created again now." : "Nothing is created now, but the next punch or user import for this ID will create an employee again."}
      </p>
      {mode === "reenroll" && <Field label="Employee name"><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>}
      <label className="check" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={restore} onChange={(e) => setRestore(e.target.checked)} disabled={!row.held_punches} />
        Restore {row.held_punches || 0} held punch(es) into attendance
      </label>
      <p className="muted small" style={{ marginBottom: 0 }}>Only restore held punches if this is the same person coming back. If the ID is being reused for someone new, leave it unticked so the old person's punches aren't counted for them.</p>
    </Modal>
  );
}
