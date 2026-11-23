"use client";
import { createContext, useCallback, useContext, useState } from "react";

export async function apiFetch(url, { method = "GET", data } = {}) {
  const res = await fetch(url, {
    method,
    headers: data ? { "Content-Type": "application/json" } : undefined,
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  if (res.status === 401 && typeof window !== "undefined" && !url.startsWith("/api/auth")) {
    window.location.href = "/login";
    return { ok: false, error: "Not authenticated" };
  }
  let json;
  try {
    json = await res.json();
  } catch {
    json = { ok: false, error: `HTTP ${res.status}` };
  }
  if (!res.ok && json.ok !== false) json.ok = false;
  return json;
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = "info") => {
    const id = Math.random();
    setItems((x) => [...x, { id, message, type }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), type === "error" ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-wrap">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { maxWidth: 900 } : undefined}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      {label}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function StatusBadge({ status }) {
  const s = String(status || "");
  const cls = s === "Present" ? "green" : s === "Absent" ? "red" : s === "Half Day" || s === "Missing Out" ? "amber" : s.startsWith("Holiday") || s === "Weekly Off" ? "blue" : "";
  return <span className={`badge ${cls}`}>{s || "-"}</span>;
}

export function PunchType({ t }) {
  if (!t) return <span className="muted">-</span>;
  const cls = /In$/.test(t) ? "green" : /Out$/.test(t) ? "amber" : "blue";
  return <span className={`badge ${cls}`}>{t}</span>;
}

export const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const monthStart = () => today().slice(0, 8) + "01";

export const initials = (name) =>
  String(name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";

// Reads/writes the URL query string for a page's filters without a navigation.
export function setQuery(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v !== "" && v !== undefined && v !== null) p.set(k, v);
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

// "2026-11-23 09:12:05" -> { rel: "5 min ago", abs: "Mon 23 Nov, 09:12" }
export function when(ts) {
  if (!ts) return { rel: "Never", abs: "" };
  const d = new Date(String(ts).replace(" ", "T"));
  if (isNaN(d)) return { rel: String(ts), abs: String(ts) };
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  const rel = s < 0 ? "just now" : s < 45 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago`
    : s < 86400 ? `${Math.round(s / 3600)} h ago` : s < 86400 * 7 ? `${Math.round(s / 86400)} d ago` : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const abs = d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return { rel, abs };
}
