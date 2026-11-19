"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { apiFetch } from "./ui";

const NAV = [
  { href: "/", label: "Dashboard", ico: "▦" },
  { href: "/devices", label: "Devices", ico: "⌁" },
  { href: "/employees", label: "Employees", ico: "☺" },
  { href: "/attendance", label: "Attendance Logs", ico: "≡" },
  { href: "/reports", label: "Reports", ico: "▤" },
  { href: "/shifts", label: "Shifts & Holidays", ico: "◷" },
  { href: "/users", label: "Users", ico: "⚿" },
  { href: "/settings", label: "Settings", ico: "⚙" },
];

export default function Sidebar({ username, company }) {
  const path = usePathname();
  const logout = async () => {
    await apiFetch("/api/auth", { method: "POST", data: { action: "logout" } });
    window.location.href = "/login";
  };
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">B</span>
        <span>Biomax Attendance</span>
      </div>
      <nav className="nav">
        {NAV.map((n) => {
          const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} className={active ? "active" : ""}>
              <span className="ico">{n.ico}</span>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="side-foot">
        <div style={{ color: "#fff", fontWeight: 600 }}>{company}</div>
        <div>Signed in as {username} · <button onClick={logout}>Sign out</button></div>
      </div>
    </aside>
  );
}
