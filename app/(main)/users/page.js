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
          <p>People who can sign in to this software. (Employees on the devices are managed under Employees.)</p>
        </div>
        <button className="btn primary" onClick={() => setEditing({ username: "", full_name: "", password: "" })}>+ Add user</button>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr><th>Username</th><th>Full name</th><th>Signed in</th><th></th></tr></thead>
          <tbody>
            {!data && <tr><td colSpan={4} className="empty">Loading…</td></tr>}
            {data?.users.map((u) => (
              <tr key={u.id}>
                <td><b>{u.username}</b> {u.id === data.me.id && <span className="badge blue">you</span>}</td>
                <td>{u.full_name || <span className="muted">-</span>}</td>
                <td>{u.active_sessions ? <span className="badge green">{u.active_sessions} session(s)</span> : <span className="muted">no</span>}</td>
                <td className="num">
                  <button className="btn sm" onClick={() => setEditing({ ...u, full_name: u.full_name || "", password: "" })}>Edit</button>{" "}
                  <button className="btn sm danger" disabled={u.id === data.me.id} onClick={() => remove(u)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && <UserForm user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function UserForm({ user, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(user);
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
      </div>
    </Modal>
  );
}
