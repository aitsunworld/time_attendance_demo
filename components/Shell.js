"use client";
import { useState } from "react";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

export default function Shell({ username, company, lastLogin, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="shell">
      <Sidebar company={company} open={open} onNavigate={() => setOpen(false)} />
      {open && <div className="drawer-back" style={{ zIndex: 55 }} onClick={() => setOpen(false)} />}
      <div className="content">
        <Topbar username={username} lastLogin={lastLogin} onMenu={() => setOpen(true)} />
        <main className="main">{children}</main>
      </div>
    </div>
  );
}
