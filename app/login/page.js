"use client";
import { useState } from "react";
import { apiFetch } from "@/components/ui";

export default function LoginPage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const r = await apiFetch("/api/auth", { method: "POST", data: { action: "login", username, password } });
    setBusy(false);
    if (r.ok) window.location.href = "/";
    else setError(r.error || "Login failed");
  };

  return (
    <div className="login-wrap">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand">
          <span className="brand-mark" style={{ color: "#fff" }}>B</span>
          <span>Biomax Attendance</span>
        </div>
        <div className="grid" style={{ gap: 14 }}>
          <label className="field">Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
          </label>
          <label className="field">Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          {error && <div className="err">{error}</div>}
          <button className="btn primary" disabled={busy} style={{ justifyContent: "center" }}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </div>
      </form>
    </div>
  );
}
