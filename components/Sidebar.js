"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "./icons";
import { APP_NAME } from "./brand";
import { apiFetch } from "./ui";

export const NAV = [
  { group: "Overview", items: [
    { href: "/insights", label: "Insights", icon: "insights" },
    { href: "/", label: "Live dashboard", icon: "dashboard" },
    { href: "/hr-analytics", label: "HR analytics", icon: "users" },
  ] },
  { group: "Workforce", items: [
    { href: "/employees", label: "Employees", icon: "users" },
    { href: "/shifts", label: "Shifts & roster", icon: "clock" },
  ] },
  { group: "Attendance", items: [
    { href: "/attendance", label: "Punch monitor", icon: "logs" },
    { href: "/reports", label: "Reports", icon: "reports" },
  ] },
  { group: "Requests", items: [
    { href: "/leave", label: "Leave", icon: "calendar", count: "leave" },
    { href: "/regularization", label: "Regularization", icon: "edit", count: "regularization" },
  ] },
  { group: "Hardware", items: [
    { href: "/devices", label: "Devices", icon: "devices" },
  ] },
  { group: "Administration", items: [
    { href: "/users", label: "Login users", icon: "shield" },
    { href: "/settings", label: "Settings", icon: "settings" },
  ] },
];

// Routes without their own sidebar link highlight (and title) the item they belong to.
const ALIASES = { "/settings": ["/integrations"] };
export const isActive = (href, path) =>
  href === "/" ? path === "/" : path.startsWith(href) || (ALIASES[href] || []).some((a) => path.startsWith(a));

export default function Sidebar({ company, open, onNavigate }) {
  const path = usePathname();
  // pending approvals shown as badges; refreshed on navigation, after decisions and every minute
  const [pending, setPending] = useState({});
  useEffect(() => {
    const load = () => apiFetch("/api/approvals").then((r) => r.ok && setPending(r));
    load();
    window.addEventListener("approvals-changed", load);
    const t = setInterval(load, 60000);
    return () => { window.removeEventListener("approvals-changed", load); clearInterval(t); };
  }, [path]);
  return (
    <aside className={`sidebar${open ? " open" : ""}`}>
      <div className="brand">
        <span className="brand-mark">{APP_NAME[0]}</span>
        <span>{APP_NAME}<small>Biometric attendance</small></span>
      </div>
      <nav className="nav">
        {NAV.map((g) => (
          <div className="nav-group" key={g.group}>
            <div className="nav-label">{g.group}</div>
            {g.items.map((n) => (
              <Link key={n.href} href={n.href} className={isActive(n.href, path) ? "active" : ""} onClick={onNavigate}>
                <span className="ico"><Icon name={n.icon} /></span>
                {n.label}
                {n.count && pending[n.count] > 0 && <span className="pill warn" title={`${pending[n.count]} pending`}>{pending[n.count]}</span>}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-foot">
        <b>{company}</b>
        Licensed workspace
      </div>
    </aside>
  );
}
