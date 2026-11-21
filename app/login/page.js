"use client";
import { useState } from "react";
import { apiFetch } from "@/components/ui";
import { APP_NAME } from "@/components/brand";
import Icon from "@/components/icons";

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
    if (r.ok) window.location.href = "/insights";
    else setError(r.error || "Login failed");
  };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="brand" style={{ color: "#fff", padding: 0 }}>
          <span className="brand-mark" style={{ background: "rgba(255,255,255,.18)" }}>{APP_NAME[0]}</span>
          <span>{APP_NAME}</span>
        </div>
        <div>
          <h1>Every punch, from every device, in one place.</h1>
          <p>Fingerprint, face and card terminals feed straight into live attendance, insights and payroll-ready reports.</p>
          <ul>
            <li className="row"><Icon name="fingerprint" /> Biomax &amp; ZKTeco terminals, push or pull</li>
            <li className="row"><Icon name="insights" /> Attendance, punctuality and overtime insights</li>
            <li className="row"><Icon name="reports" /> Muster roll, monthly and payroll exports</li>
          </ul>
        </div>
        <span style={{ opacity: .6, fontSize: 12 }}>© {new Date().getFullYear()} {APP_NAME}</span>
      </div>
      <div className="login-side">
        <form className="login-card" onSubmit={submit}>
          <h1 style={{ marginBottom: 6 }}>Sign in</h1>
          <p className="muted" style={{ marginTop: 0, marginBottom: 24 }}>Use your administrator account.</p>
          <div className="grid" style={{ gap: 14 }}>
            <label className="field">Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required autoComplete="username" />
            </label>
            <label className="field">Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </label>
            {error && <div className="err">{error}</div>}
            <button className="btn primary" disabled={busy} style={{ justifyContent: "center", padding: "10px 14px" }}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
