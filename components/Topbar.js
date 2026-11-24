"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Icon from "./icons";
import { NAV, isActive } from "./Sidebar";
import { apiFetch, initials } from "./ui";

export default function Topbar({ username, lastLogin, onMenu }) {
  const path = usePathname();
  const current = NAV.flatMap((g) => g.items.map((i) => ({ ...i, group: g.group }))).find((i) => isActive(i.href, path));
  const [theme, setTheme] = useState(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    let t = null;
    try { t = localStorage.getItem("theme"); } catch {}
    setTheme(t || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    setTheme(next);
  };
  const logout = async () => {
    await apiFetch("/api/auth", { method: "POST", data: { action: "logout" } });
    window.location.href = "/login";
  };

  return (
    <header className="topbar">
      <button className="icon-btn menu-toggle" onClick={onMenu} aria-label="Open menu"><Icon name="menu" /></button>
      <div className="crumbs">{current?.group} / <b>{current?.label}</b></div>
      <div className="spacer" />
      <EmployeeSearch />
      <button className="icon-btn" onClick={toggleTheme} aria-label="Toggle dark mode" title="Toggle dark mode">
        <Icon name={theme === "dark" ? "sun" : "moon"} />
      </button>
      <div style={{ position: "relative" }}>
        <button className="user-chip" onClick={() => setMenu(!menu)}>
          <span className="avatar">{initials(username)}</span>
          <span style={{ fontWeight: 600 }}>{username}</span>
          <Icon name="chevronDown" size={14} />
        </button>
        {menu && (
          <>
            <div style={{ position: "fixed", inset: 0, zIndex: 30 }} onClick={() => setMenu(false)} />
            <div className="menu">
              <div className="meta">Signed in as <b>{username}</b>{lastLogin && <><br />Previous login: {lastLogin}</>}</div>
              <div className="sep" />
              <a href="/settings"><Icon name="key" size={16} /> Change password</a>
              <a href="/users"><Icon name="shield" size={16} /> Login users</a>
              <div className="sep" />
              <button onClick={logout}><Icon name="logout" size={16} /> Sign out</button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}

// Quick employee finder: type a code or name, Enter opens the employee.
function EmployeeSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const box = useRef(null);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => {
      const r = await apiFetch(`/api/employees?page=1&pageSize=8&status=all&q=${encodeURIComponent(q.trim())}`);
      if (r.ok) { setRes(r.employees); setSel(0); }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") { e.preventDefault(); box.current?.querySelector("input")?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const go = (e) => { setOpen(false); setQ(""); router.push(`/employees?open=${e.id}`); };
  return (
    <div className="top-search" ref={box}>
      <Icon name="search" size={16} />
      <input placeholder="Find employee by name or code  (Ctrl K)" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(res.length - 1, s + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
          if (e.key === "Enter" && res[sel]) go(res[sel]);
          if (e.key === "Escape") setOpen(false);
        }} />
      {open && q.trim() && (
        <div className="search-pop">
          {res.length === 0 && <div className="muted small" style={{ padding: 8 }}>No employees match “{q}”</div>}
          {res.map((e, i) => (
            <a key={e.id} href={`/employees?open=${e.id}`} className={i === sel ? "sel" : ""} onMouseDown={(ev) => { ev.preventDefault(); go(e); }}>
              <span className="avatar" style={{ width: 28, height: 28, fontSize: 11, background: avatarColor(e.name) }}>{initials(e.name)}</span>
              <span><b style={{ fontWeight: 600 }}>{e.name}</b><br /><span className="muted small">{e.enroll_no} · {e.department || "No department"}</span></span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function avatarColor(name) {
  const colors = ["#2459d6", "#5b45c9", "#0e8a6a", "#c2410c", "#be185d", "#0369a1", "#4d7c0f", "#7c3aed"];
  let h = 0;
  for (const c of String(name || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return colors[h % colors.length];
}
