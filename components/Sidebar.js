"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon from "./icons";
import { APP_NAME } from "./brand";

export const NAV = [
  { group: "Overview", items: [
    { href: "/insights", label: "Insights", icon: "insights" },
    { href: "/", label: "Live dashboard", icon: "dashboard" },
  ] },
  { group: "Workforce", items: [
    { href: "/employees", label: "Employees", icon: "users" },
    { href: "/shifts", label: "Shifts & holidays", icon: "clock" },
  ] },
  { group: "Attendance", items: [
    { href: "/attendance", label: "Punch monitor", icon: "logs" },
    { href: "/reports", label: "Reports", icon: "reports" },
  ] },
  { group: "Hardware", items: [
    { href: "/devices", label: "Devices", icon: "devices" },
  ] },
  { group: "Administration", items: [
    { href: "/users", label: "Login users", icon: "shield" },
    { href: "/settings", label: "Settings", icon: "settings" },
  ] },
];

export const isActive = (href, path) => (href === "/" ? path === "/" : path.startsWith(href));

export default function Sidebar({ company, open, onNavigate }) {
  const path = usePathname();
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
