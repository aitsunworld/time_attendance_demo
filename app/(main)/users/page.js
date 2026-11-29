"use client";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, Modal, Field, useToast } from "@/components/ui";

export default function UsersPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    const r = await apiFetch("/api/admins");
    if (r.ok) setData(r);
  }, []);
  useEffect(() => { load(); }, [load]);

  const remove = async (u) => {
    if (!confirm(`Delete login user "${u.username}"? They will be signed out immediately.`)) return;
    const r = await apiFetch(`/api/admins?id=${u.id}`, { method: "DELETE" });
    toast(r.ok ? "User deleted" : r.error, r.ok ? "success" : "error");
    load();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p>Software logins (separate from personnel on the devices). Each login has a role; it can optionally be linked to an employee for self-service.</p>
        </div>
        <button className="btn primary" disabled={data && !data.canManage} onClick={() => setEditing({ username: "", full_name: "", password: "", role_id: 1, status: "ACTIVE", personnel_id: "" })}>+ Add user</button>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Username</th><th>Full name</th><th>Role</th><th>Status</th><th>Linked employee</th><th>Signed in</th><th></th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={7} className="empty">Loading…</td></tr>}
            {data?.users.map((u) => (
              <tr key={u.id}>
                <td><b>{u.username}</b> {u.id === data.me.id && <span className="badge blue">you</span>}</td>
                <td>{u.full_name || <span className="muted">-</span>}</td>
                <td><span className={`badge ${u.role === "SUPER_ADMIN" ? "violet" : "blue"}`}>{(u.role || "SUPER_ADMIN").replace(/_/g, " ").toLowerCase()}</span></td>
                <td><span className={`badge ${u.status === "ACTIVE" ? "green" : u.status === "LOCKED" ? "red" : ""}`}>{(u.status || "ACTIVE").toLowerCase()}</span></td>
                <td>{u.personnel_name ? <span>{u.personnel_name} <span className="muted small">#{u.personnel_code}</span></span> : <span className="muted">—</span>}</td>
                <td>{u.active_sessions ? <span className="badge green">{u.active_sessions} session(s)</span> : <span className="muted">no</span>}</td>
                <td className="num">
                  <button className="btn sm" onClick={() => setEditing({ ...u, full_name: u.full_name || "", password: "", personnel_id: u.personnel_id || "" })}>Edit</button>{" "}
                  <button className="btn sm danger" disabled={u.id === data.me.id} onClick={() => remove(u)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <UserForm user={editing} roles={data?.roles || []} isSelf={editing.id === data?.me?.id} canManage={!!data?.canManage} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function UserForm({ user, roles, isSelf, canManage, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(user);
  const [people, setPeople] = useState([]);
  useEffect(() => { apiFetch("/api/employees?status=all&sort=name").then((r) => r.ok && setPeople(r.employees)); }, []);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setSaving(true);
    const r = await apiFetch("/api/admins", { method: f.id ? "PUT" : "POST", data: f });
    setSaving(false);
    if (!r.ok) return toast(r.error, "error");
    toast(f.id ? "User updated" : "User added", "success");
    onSaved();
  };
  return (
    <Modal title={f.id ? `Edit ${user.username}` : "Add login user"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save"}</button></>}>
      <div className="form-grid">
        <Field label="Username"><input value={f.username} onChange={set("username")} autoFocus autoComplete="off" /></Field>
        <Field label="Full name"><input value={f.full_name} onChange={set("full_name")} /></Field>
        <Field label={f.id ? "New password" : "Password"} hint={f.id ? "Leave blank to keep the current password" : "At least 6 characters"}>
          <input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" />
        </Field>
        <Field label="Role" hint={roles.find((r) => r.id === Number(f.role_id))?.description}>
          <select value={f.role_id ?? 1} onChange={set("role_id")} disabled={!canManage}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name.replace(/_/g, " ").toLowerCase()}</option>)}</select>
        </Field>
        <Field label="Status" hint={isSelf ? "You can't lock your own account" : "Locked or inactive users can't sign in"}>
          <select value={f.status || "ACTIVE"} onChange={set("status")} disabled={!canManage || isSelf}>
            <option value="ACTIVE">Active</option><option value="LOCKED">Locked</option><option value="INACTIVE">Inactive</option>
          </select>
        </Field>
        <Field label="Linked employee" hint="Optional: gives this login self-service for that person">
          <select value={f.personnel_id || ""} onChange={set("personnel_id")} disabled={!canManage}>
            <option value="">— none —</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.enroll_no})</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}
