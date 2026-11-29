"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, Modal, Field, useToast, setQuery, initials, StatusBadge } from "@/components/ui";
import { avatarColor } from "@/components/Topbar";
import Icon from "@/components/icons";
import { DocumentsPanel, BiometricsPanel } from "@/components/EmployeeExtras";
import { CredentialsPanel, LifecycleControl } from "@/components/CredentialsPanel";
import { ProgressBar, ProgressBarHeader, ProgressBarLabel, ProgressBarValue, ProgressBarTrack } from "@/components/ui/progress-bar";

const EMPTY = { enroll_no: "", name: "", department: "", designation: "", phone: "", email: "", shift_id: "", join_date: "", active: 1,
  branch: "", category: "", location: "", gender: "", reporting_manager_id: "" };
const FILTERS = { code: "", name: "", branch: "", department: "", category: "", location: "", status: "working" };
const DIMS = [["branch", "Branch", "branches"], ["department", "Department", "departments"], ["category", "Category", "categories"], ["location", "Location", "locations"]];
// CSV columns: same labels as the export so an exported file can be edited and imported back
const CSV_MAP = {
  "enroll no": "enroll_no", code: "enroll_no", "employee code": "enroll_no", name: "name", "employee name": "name", "card no": "card_no",
  branch: "branch", department: "department", category: "category", location: "location", designation: "designation", gender: "gender",
  phone: "phone", email: "email", shift: "shift", "reporting manager code": "manager_code", "join date": "join_date", status: "status",
};

export default function EmployeesPage() {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [sort, setSort] = useState({ key: "code", dir: "asc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [devices, setDevices] = useState([]);
  const [editing, setEditing] = useState(null);
  const [pushing, setPushing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileTab, setProfileTab] = useState("overview");
  const [importing, setImporting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [rowMenu, setRowMenu] = useState(null);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setF(Object.fromEntries(Object.entries(FILTERS).map(([k, v]) => [k, p.get(k) ?? v])));
    if (p.get("open")) setProfile(Number(p.get("open")));
  }, []);

  const query = useMemo(() => f && new URLSearchParams({ ...f, sort: sort.key, dir: sort.dir }).toString(), [f, sort]);

  const load = useCallback(async () => {
    if (!query) return;
    const r = await apiFetch(`/api/employees?${query}&page=${page}&pageSize=${pageSize}`);
    if (r.ok) setData(r);
    else toast(r.error, "error");
  }, [query, page, pageSize, toast]);

  useEffect(() => {
    if (!f) return;
    setQuery(Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== FILTERS[k])));
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load, f]);

  useEffect(() => {
    apiFetch("/api/shifts").then((r) => r.ok && setShifts(r.shifts));
    apiFetch("/api/devices").then((r) => r.ok && setDevices(r.devices));
  }, []);

  const setFilter = (k, v) => { setF((x) => ({ ...x, [k]: v })); setPage(1); };
  const filtersOn = f ? Object.entries(f).filter(([k, v]) => v !== FILTERS[k]).length : 0;
  const toggleSort = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));

  // selection persists across pages
  const [marked, setMarked] = useState(() => new Map());
  const [bulk, setBulk] = useState(null);
  const [jobTick, setJobTick] = useState(0); // bump to (re)start watching the background device upload
  const visible = data?.employees || [];
  const allMarked = visible.length > 0 && visible.every((e) => marked.has(e.id));
  const toggle = (e) => setMarked((m) => { const n = new Map(m); n.has(e.id) ? n.delete(e.id) : n.set(e.id, e); return n; });
  const toggleAll = () => setMarked((m) => {
    const n = new Map(m);
    if (allMarked) visible.forEach((e) => n.delete(e.id)); else visible.forEach((e) => n.set(e.id, e));
    return n;
  });
  const markedList = [...marked.values()];
  const runSimple = async (action) => {
    const r = await apiFetch("/api/employees/bulk", { method: "POST", data: { action, ids: [...marked.keys()] } });
    toast(r.ok ? `${r.done} employee(s) marked ${action === "activate" ? "working" : "inactive"}` : r.error, r.ok ? "success" : "error");
    load();
  };
  const exportUrl = `/api/employees?${query || ""}&format=csv`;

  if (!f) return null;
  const c = data?.counts;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Employees</h1>
          <p>Everyone who can punch on your devices. The code must match the user ID on the terminal.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" size={16} />Import</button>
          <a className="btn" href={exportUrl}><Icon name="download" size={16} />Export</a>
          <button className="btn primary" onClick={() => setEditing({ ...EMPTY, shift_id: shifts[0]?.id || "" })}><Icon name="plus" size={16} />Add employee</button>
        </div>
      </div>

      <div className="tabs">
        {[["working", "Working", c?.working], ["inactive", "Inactive", c?.inactive], ["all", "All", c?.total]].map(([k, l, n]) => (
          <button key={k} className={f.status === k ? "active" : ""} onClick={() => setFilter("status", k)}>
            {l} {n !== undefined && <span className="badge" style={{ marginLeft: 4 }}>{n}</span>}
          </button>
        ))}
      </div>

      <div className="emp-filters">
        <div className="input-icon">
          <Icon name="search" size={15} />
          <input placeholder="Code" value={f.code} onChange={(e) => setFilter("code", e.target.value)} style={{ width: 110 }} aria-label="Employee code" />
        </div>
        <div className="input-icon">
          <Icon name="search" size={15} />
          <input placeholder="Name" value={f.name} onChange={(e) => setFilter("name", e.target.value)} style={{ width: 200 }} aria-label="Employee name" />
        </div>
        {DIMS.map(([k, label, plural]) => (
          <select key={k} value={f[k]} onChange={(e) => setFilter(k, e.target.value)} aria-label={label} className={f[k] ? "on" : ""}>
            <option value="">All {plural}</option>
            {(data?.options?.[k] || []).map((o) => <option key={o} value={o}>{o}</option>)}
            <option value="__none__">— Not set —</option>
          </select>
        ))}
        {filtersOn > 0 && <button className="btn ghost sm" onClick={() => { setF(FILTERS); setPage(1); }}><Icon name="x" size={14} />Clear</button>}
      </div>

      <UploadProgress tick={jobTick} />

      {marked.size > 0 && (
        <div className="selbar">
          <b>{marked.size} selected</b>
          <button className="btn sm link" onClick={() => setMarked(new Map())}>Clear</button>
          <div style={{ flex: 1 }} />
          <button className="btn sm" onClick={() => setAssigning(true)}><Icon name="hierarchy" size={14} />Assign…</button>
          <button className="btn sm" onClick={() => setBulk("upload")}>Upload to devices</button>
          <button className="btn sm" onClick={() => setBulk("enable")}>Enable on devices</button>
          <button className="btn sm" onClick={() => setBulk("disable")}>Disable on devices</button>
          <button className="btn sm" onClick={() => runSimple("activate")}>Mark working</button>
          <button className="btn sm" onClick={() => runSimple("deactivate")}>Mark inactive</button>
          <button className="btn sm danger" onClick={() => setBulk("delete")}><Icon name="trash" size={14} />Delete</button>
        </div>
      )}

      <div className="table-wrap">
        <table className="emp-table">
          <thead>
            <tr>
              <th style={{ width: 40 }}><input type="checkbox" checked={allMarked} onChange={toggleAll} aria-label="Select all on this page" /></th>
              <Th k="name" sort={sort} onSort={toggleSort}>Employee</Th>
              <Th k="code" sort={sort} onSort={toggleSort}>Code</Th>
              <Th k="branch" sort={sort} onSort={toggleSort}>Branch</Th>
              <Th k="department" sort={sort} onSort={toggleSort}>Department</Th>
              <Th k="category" sort={sort} onSort={toggleSort}>Category</Th>
              <Th k="location" sort={sort} onSort={toggleSort}>Location</Th>
              <th>Shift</th>
              <th>Reporting manager</th>
              <Th k="last_punch" sort={sort} onSort={toggleSort}>Last punch</Th>
              <th style={{ width: 48 }} />
            </tr>
          </thead>
          <tbody>
            {!data && Array.from({ length: 8 }, (_, i) => <tr key={i}><td colSpan={11}><div className="skeleton" style={{ height: 22 }} /></td></tr>)}
            {data?.employees.length === 0 && (
              <tr><td colSpan={11} className="empty">
                No employees match these filters.{filtersOn > 0 && <> <button className="btn link" onClick={() => setF(FILTERS)}>Clear filters</button></>}
              </td></tr>
            )}
            {data?.employees.map((e) => (
              <tr key={e.id} className={marked.has(e.id) ? "sel" : ""} onClick={() => { setProfileTab("overview"); setProfile(e.id); }} style={{ cursor: "pointer" }}>
                <td onClick={(ev) => ev.stopPropagation()}><input type="checkbox" checked={marked.has(e.id)} onChange={() => toggle(e)} aria-label={`Select ${e.name}`} /></td>
                <td>
                  <div className="person">
                    <span className="avatar" style={{ background: avatarColor(e.name), opacity: e.active ? 1 : 0.5 }}>{initials(e.name)}</span>
                    <div><b>{e.name}</b><span>{e.designation || "—"}{!e.active && " · Inactive"}</span></div>
                  </div>
                </td>
                <td className="mono">{e.enroll_no}</td>
                <td>{e.branch || <span className="muted">—</span>}</td>
                <td>{e.department || <span className="muted">—</span>}</td>
                <td>{e.category ? <span className="badge">{e.category}</span> : <span className="muted">—</span>}</td>
                <td>{e.location || <span className="muted">—</span>}</td>
                <td>{e.shift_name || <span className="muted">—</span>}</td>
                <td>{e.manager_name ? <span>{e.manager_name} <span className="muted small">{e.manager_code}</span></span> : <span className="muted">—</span>}</td>
                <td><LastPunch t={e.last_punch} /></td>
                <td onClick={(ev) => ev.stopPropagation()} style={{ position: "relative" }}>
                  <button className="icon-btn" style={{ width: 30, height: 30, border: 0, background: "none" }} onClick={(ev) => {
                    if (rowMenu === e.id) return setRowMenu(null);
                    // the table scrolls and would clip an absolute menu, so place it against the window
                    const r = ev.currentTarget.getBoundingClientRect();
                    const H = 290, W = 220;
                    const top = r.bottom + 6 + H > window.innerHeight ? Math.max(8, r.top - 6 - H) : r.bottom + 6;
                    setMenuPos({ top, left: Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8)) });
                    setRowMenu(e.id);
                  }} aria-label="Actions"><Icon name="more" /></button>
                  {rowMenu === e.id && (
                    <>
                      <div style={{ position: "fixed", inset: 0, zIndex: 30 }} onClick={() => setRowMenu(null)} onWheel={() => setRowMenu(null)} />
                      <div className="menu" style={{ position: "fixed", top: menuPos.top, left: menuPos.left, right: "auto" }}>
                        <button onClick={() => { setRowMenu(null); setEditing({ ...e, shift_id: e.shift_id || "", reporting_manager_id: e.reporting_manager_id || "" }); }}><Icon name="edit" size={16} />Edit details</button>
                        <button onClick={() => { setRowMenu(null); setPushing(e); }}><Icon name="fingerprint" size={16} />Device actions</button>
                        <Link href={`/attendance?enroll=${e.enroll_no}`}><Icon name="logs" size={16} />Punch history</Link>
                        <button onClick={() => { setRowMenu(null); setProfileTab("documents"); setProfile(e.id); }}><Icon name="reports" size={16} />Documents</button>
                        <button onClick={() => { setRowMenu(null); setProfileTab("bio"); setProfile(e.id); }}><Icon name="shield" size={16} />Bio details</button>
                        <div className="sep" />
                        <button onClick={() => { setRowMenu(null); setDeleting(e); }} style={{ color: "var(--red)" }}><Icon name="trash" size={16} />Delete</button>
                      </div>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && <Pager data={data} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { setPageSize(n); setPage(1); }} />}

      {profile && (
        <Profile id={profile} tab={profileTab} setTab={setProfileTab} onClose={() => { setProfile(null); const p = new URLSearchParams(window.location.search); if (p.has("open")) { p.delete("open"); window.history.replaceState(null, "", `?${p}`); } }}
          onEdit={(e) => setEditing({ ...e, shift_id: e.shift_id || "", reporting_manager_id: e.reporting_manager_id || "" })}
          onDevices={(e) => setPushing(e)} onOpen={setProfile} />
      )}
      {editing && (
        <EmployeeForm emp={editing} shifts={shifts} options={data?.options || {}} devices={devices}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); if (profile) { const p = profile; setProfile(null); setTimeout(() => setProfile(p)); } }} />
      )}
      {pushing && <DeviceActions emp={pushing} devices={devices} onClose={() => setPushing(null)} />}
      {deleting && <DeleteEmployee emp={deleting} devices={devices} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); setProfile(null); load(); }} />}
      {bulk === "delete" && (
        <BulkDelete emps={markedList} devices={devices} onClose={() => setBulk(null)}
          onDone={(remaining) => { setBulk(null); setMarked(new Map(markedList.filter((e) => remaining.includes(e.id)).map((e) => [e.id, e]))); setProfile(null); load(); }} />
      )}
      {bulk && bulk !== "delete" && (
        <BulkAction action={bulk} emps={markedList} devices={devices} onClose={() => setBulk(null)}
          onDone={(remaining) => { setBulk(null); setMarked(new Map(markedList.filter((e) => remaining.includes(e.id)).map((e) => [e.id, e]))); setJobTick((t) => t + 1); load(); }} />
      )}
      {assigning && <AssignDialog emps={markedList} shifts={shifts} options={data?.options || {}} onClose={() => setAssigning(false)} onDone={() => { setAssigning(false); load(); }} />}
      {importing && <ImportDialog devices={devices} onClose={() => setImporting(false)} onDone={() => { setImporting(false); setJobTick((t) => t + 1); load(); }} />}
    </>
  );
}

function Th({ k, sort, onSort, children }) {
  const on = sort.key === k;
  return (
    <th className="sortable" onClick={() => onSort(k)} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <span className="row" style={{ gap: 4, flexWrap: "nowrap" }}>{children}{on && <Icon name={sort.dir === "asc" ? "arrowUp" : "arrowDown"} size={12} />}</span>
    </th>
  );
}

function LastPunch({ t }) {
  if (!t) return <span className="muted">Never</span>;
  const d = new Date(t.replace(" ", "T"));
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  const label = days <= 0 ? `Today ${t.slice(11, 16)}` : days === 1 ? `Yesterday ${t.slice(11, 16)}` : days < 30 ? `${days} days ago` : t.slice(0, 10);
  return <span title={t} className={days > 7 ? "muted" : ""}>{days <= 0 && <span className="dot online" />}{label}</span>;
}

function Pager({ data, setPage, pageSize, setPageSize }) {
  const { page, pages, total } = data;
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const nums = [];
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) nums.push(i);
  return (
    <div className="pager-bar">
      <span className="muted">Showing <b className="tnum" style={{ color: "var(--text)" }}>{from}–{to}</b> of <b className="tnum" style={{ color: "var(--text)" }}>{total}</b></span>
      <div style={{ flex: 1 }} />
      <label className="row muted" style={{ gap: 6 }}>Rows
        <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>{[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select>
      </label>
      <div className="pages">
        <button disabled={page <= 1} onClick={() => setPage(1)} aria-label="First page"><Icon name="chevronsLeft" size={15} /></button>
        <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><Icon name="chevronLeft" size={15} /></button>
        {nums[0] > 1 && <span className="muted">…</span>}
        {nums.map((n) => <button key={n} className={n === page ? "on" : ""} onClick={() => setPage(n)}>{n}</button>)}
        {nums[nums.length - 1] < pages && <span className="muted">…</span>}
        <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><Icon name="chevronRight" size={15} /></button>
        <button disabled={page >= pages} onClick={() => setPage(pages)} aria-label="Last page"><Icon name="chevronsRight" size={15} /></button>
      </div>
    </div>
  );
}

// Side panel with the employee's details, this month and recent punches.
function Profile({ id, tab, setTab, onClose, onEdit, onDevices, onOpen }) {
  const [d, setD] = useState(null);
  const [docCount, setDocCount] = useState(null);
  useEffect(() => {
    setD(null);
    setDocCount(null);
    apiFetch(`/api/employees/${id}`).then((r) => setD(r.ok ? r : { error: r.error }));
  }, [id]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const e = d?.employee;
  const s = d?.summary;
  return (
    <>
      <div className="drawer-back" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Employee profile">
        <div className="drawer-head">
          <div className="row between" style={{ alignItems: "flex-start" }}>
            {e ? (
              <div className="person" style={{ gap: 14 }}>
                <span className="avatar lg" style={{ background: avatarColor(e.name) }}>{initials(e.name)}</span>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{e.name}</h2>
                  <span className="muted">{e.designation || "No designation"} · <span className="mono">#{e.enroll_no}</span></span>
                  <div style={{ marginTop: 6 }}><span className={`badge ${e.active ? "green" : ""}`}>{e.active ? "Working" : "Inactive"}</span>{e.category && <span className="badge" style={{ marginLeft: 6 }}>{e.category}</span>}</div>
                </div>
              </div>
            ) : <div className="skeleton" style={{ height: 56, width: 260 }} />}
            <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
          </div>
          {e && (
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn sm" onClick={() => onEdit(e)}><Icon name="edit" size={14} />Edit</button>
              <button className="btn sm" onClick={() => onDevices(e)}><Icon name="fingerprint" size={14} />Device actions</button>
              <Link className="btn sm" href={`/attendance?enroll=${e.enroll_no}`}><Icon name="logs" size={14} />All punches</Link>
            </div>
          )}
          {e && (
            <div className="tabs drawer-tabs" role="tablist">
              {[["overview", "Overview"], ["credentials", "Credentials"], ["documents", `Documents${docCount !== null ? ` (${docCount})` : ""}`], ["bio", "Bio details"]].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
          )}
        </div>
        <div className="drawer-body">
          {d?.error && <p className="err">{d.error}</p>}
          {e && tab === "credentials" && <>
            <div className="form-section" style={{ marginTop: 0 }}>Status</div>
            <LifecycleControl employee={e} onChanged={() => apiFetch(`/api/employees/${id}`).then((r) => r.ok && setD(r))} />
            <div className="form-section">Credentials</div>
            <CredentialsPanel employeeId={e.id} />
          </>}
          {e && tab === "documents" && <DocumentsPanel employeeId={e.id} onCount={setDocCount} />}
          {e && tab === "bio" && <BiometricsPanel employeeId={e.id} />}
          {e && tab === "overview" && (
            <>
              {s && (
                <>
                  <div className="form-section">This month</div>
                  <div className="mini-stats">
                    <div><b>{s.present + s.missing_out}</b><span>Present</span></div>
                    <div><b>{s.absent}</b><span>Absent</span></div>
                    <div><b>{s.late_days}</b><span>Late</span></div>
                    <div><b>{s.total_hours || "0:00"}</b><span>Hours</span></div>
                  </div>
                  <div className="month-strip">
                    {s.days.map((x) => <span key={x.date} className={`ms ms-${x.code}`} title={`${x.date}: ${x.code}`}>{Number(x.date.slice(8))}</span>)}
                  </div>
                  <div className="legend small" style={{ marginTop: 8 }}>
                    <span><i style={{ background: "var(--green)" }} />Present</span><span><i style={{ background: "var(--red)" }} />Absent</span>
                    <span><i style={{ background: "var(--amber)" }} />Half / missed out</span><span><i style={{ background: "var(--violet)" }} />Leave</span><span><i style={{ background: "var(--border-strong)" }} />Off / holiday</span>
                  </div>
                </>
              )}
              <div className="form-section">Organisation</div>
              <dl className="kv">
                <dt>Branch</dt><dd>{e.branch || "—"}</dd>
                <dt>Department</dt><dd>{e.department || "—"}</dd>
                <dt>Location</dt><dd>{e.location || "—"}</dd>
                <dt>Shift</dt><dd>{e.shift_name ? `${e.shift_name} (${e.start_time}–${e.end_time})` : "—"}</dd>
                <dt>Reports to</dt><dd>{e.manager_name ? <button className="btn link" style={{ padding: 0 }} onClick={() => onOpen(e.reporting_manager_id)}>{e.manager_name} ({e.manager_code})</button> : "—"}</dd>
                <dt>Joined</dt><dd>{e.join_date || "—"}</dd>
              </dl>
              <div className="form-section">Contact &amp; device</div>
              <dl className="kv">
                <dt>Phone</dt><dd>{e.phone || "—"}</dd>
                <dt>Email</dt><dd>{e.email || "—"}</dd>
                <dt>Gender</dt><dd>{e.gender || "—"}</dd>
                <dt>Card no.</dt><dd className="mono">{e.card_no || "—"}</dd>
              </dl>
              {d.reportees.length > 0 && (
                <>
                  <div className="form-section">Team ({d.reportees.length})</div>
                  <div className="chips">
                    {d.reportees.map((r) => <button key={r.id} className="chip" onClick={() => onOpen(r.id)}>{r.name}</button>)}
                  </div>
                </>
              )}
              <div className="form-section">Recent punches</div>
              {d.recent.length === 0 && <p className="muted">No punches yet.</p>}
              {d.recent.map((r) => (
                <div key={r.id} className="list-row">
                  <span className="mono" style={{ width: 128 }}>{r.punch_time.slice(0, 16)}</span>
                  <span className="grow">{r.verify || (r.source === "manual" ? "Manual entry" : "—")}</span>
                  <span className="muted small">{r.device_name || ""}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </aside>
    </>
  );
}

// Bulk-assign organisation fields / reporting manager (SmartOffice "Assign")
function AssignDialog({ emps, shifts, options, onClose, onDone }) {
  const toast = useToast();
  const [on, setOn] = useState({});
  const [v, setV] = useState({ branch: "", department: "", category: "", location: "", shift_id: shifts[0]?.id || "", reporting_manager_id: "" });
  const [managers, setManagers] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiFetch("/api/employees?status=working&sort=name").then((r) => r.ok && setManagers(r.employees)); }, []);
  const fields = [
    ...DIMS.map(([k, label]) => [k, label]),
    ["shift_id", "Shift"],
    ["reporting_manager_id", "Reporting manager"],
  ];
  const run = async () => {
    const chosen = Object.fromEntries(fields.filter(([k]) => on[k]).map(([k]) => [k, v[k]]));
    if (!Object.keys(chosen).length) return toast("Tick at least one field to assign", "error");
    setBusy(true);
    const r = await apiFetch("/api/employees/bulk", { method: "POST", data: { action: "assign", ids: emps.map((e) => e.id), fields: chosen } });
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    toast(`Updated ${r.done} employee(s)`, "success");
    onDone();
  };
  return (
    <Modal title={`Assign to ${emps.length} employee(s)`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={run}>{busy ? "Saving…" : "Apply"}</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Tick the fields to change. Unticked fields are left as they are. Leave a ticked field empty to clear it.</p>
      <div className="grid" style={{ gap: 12 }}>
        {fields.map(([k, label]) => (
          <div key={k} className="assign-row">
            <label className="check"><input type="checkbox" checked={!!on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />{label}</label>
            {k === "shift_id" ? (
              <select value={v[k]} disabled={!on[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
                {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time}–{s.end_time})</option>)}
              </select>
            ) : k === "reporting_manager_id" ? (
              <select value={v[k]} disabled={!on[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })}>
                <option value="">— No manager —</option>
                {managers.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.enroll_no})</option>)}
              </select>
            ) : (
              <>
                <input list={`assign-${k}`} value={v[k]} disabled={!on[k]} placeholder={`Type or pick a ${label.toLowerCase()}`} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
                <datalist id={`assign-${k}`}>{(options[k] || []).map((o) => <option key={o} value={o} />)}</datalist>
              </>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function ImportDialog({ devices, onClose, onDone }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip && d.enabled);
  const [file, setFile] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [mode, setMode] = useState("upsert");
  const [toDevices, setToDevices] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const read = async (fl) => {
    setFile(fl);
    setResult(null);
    // Excel files are read on the server (no preview); CSV is previewed here first
    if (/\.xlsx$/i.test(fl.name)) return setParsed({ xlsx: true });
    if (!/\.csv$/i.test(fl.name)) return setParsed({ error: "Choose an Excel (.xlsx) or CSV file. Old .xls files: open in Excel and Save As .xlsx." });
    const rows = parseCsv(await fl.text());
    if (rows.length < 2) return setParsed({ error: "The file needs a header row and at least one employee." });
    const header = rows[0].map((h) => CSV_MAP[h.trim().toLowerCase()] || null);
    if (!header.includes("enroll_no") || !header.includes("name")) return setParsed({ error: "Columns “Enroll No” (or “Code”) and “Name” are required." });
    const data = rows.slice(1).map((r) => Object.fromEntries(header.map((k, i) => [k, r[i]?.trim()]).filter(([k]) => k)));
    setParsed({ data, columns: rows[0].filter((_, i) => header[i]), ignored: rows[0].filter((_, i) => !header[i]) });
  };
  const run = async () => {
    setBusy(true);
    const deviceIds = toDevices ? sdkDevices.map((d) => d.id) : [];
    let r;
    if (parsed.xlsx) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      fd.append("deviceIds", JSON.stringify(deviceIds));
      try {
        r = await (await fetch("/api/employees/import", { method: "POST", body: fd })).json();
      } catch (e) {
        r = { ok: false, error: e.message };
      }
    } else {
      r = await apiFetch("/api/employees/import", { method: "POST", data: { rows: parsed.data, mode, deviceIds } });
    }
    setBusy(false);
    if (!r.ok) return toast(r.error, "error");
    setResult(r);
    toast(`Imported: ${r.inserted} added, ${r.updated} updated`, r.errors.length ? "error" : "success");
  };
  const template = "Enroll No,Name,Card No,Branch,Department,Category,Location,Designation,Gender,Phone,Email,Shift,Reporting Manager Code,Join Date,Status\r\n101,Sample Person,,Head Office,Accounts,Staff,Ahmedabad,Executive,Female,9800000000,,General,,2026-01-15,Working\r\n";
  return (
    <Modal title="Import employees" onClose={result ? onDone : onClose} wide
      footer={result ? <button className="btn primary" onClick={onDone}>Done</button>
        : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!(parsed?.data || parsed?.xlsx) || busy} onClick={run}>{busy ? "Importing…" : parsed?.xlsx ? "Import" : `Import ${parsed?.data?.length || ""} rows`}</button></>}>
      <p style={{ marginTop: 0 }}>Upload an Excel (<b>.xlsx</b>) or <b>.csv</b> file with the same columns as <b>Export</b>
        (Excel files may also use headings like “Employee Code”, “Emp Code”, “Dept”).
        {" "}<a href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="employees-template.csv">Download template</a></p>
      <label className="dropzone">
        <input type="file" accept=".csv,text/csv,.xlsx" onChange={(e) => e.target.files[0] && read(e.target.files[0])} />
        <Icon name="upload" size={22} />
        <span>{file ? <b>{file.name}</b> : <>Choose an <b>.xlsx</b> or <b>.csv</b> file</>}</span>
      </label>
      {parsed?.error && <p className="err">{parsed.error}</p>}
      {(parsed?.data || parsed?.xlsx) && !result && (
        <>
          {parsed.xlsx && (
            <div className="seg" style={{ margin: "12px 0" }}>
              <button className={mode === "upsert" ? "on" : ""} onClick={() => setMode("upsert")}>Add new &amp; update existing</button>
              <button className={mode === "insert" ? "on" : ""} onClick={() => setMode("insert")}>Only add new</button>
            </div>
          )}
          <label className="check" style={{ margin: "8px 0 12px" }}>
            <input type="checkbox" checked={toDevices && sdkDevices.length > 0} disabled={!sdkDevices.length} onChange={(e) => setToDevices(e.target.checked)} />
            Add them to the devices after import {sdkDevices.length ? <span className="muted small">({sdkDevices.map((d) => d.name).join(", ")})</span> : <span className="muted small">(no devices with an IP)</span>}
          </label>
        </>
      )}
      {parsed?.data && !result && (
        <>
          <p><b>{parsed.data.length}</b> rows · columns: {parsed.columns.join(", ")}{parsed.ignored.length > 0 && <span className="muted"> · ignored: {parsed.ignored.join(", ")}</span>}</p>
          <div className="seg" style={{ marginBottom: 12 }}>
            <button className={mode === "upsert" ? "on" : ""} onClick={() => setMode("upsert")}>Add new &amp; update existing</button>
            <button className={mode === "insert" ? "on" : ""} onClick={() => setMode("insert")}>Only add new</button>
          </div>
          <div className="table-wrap" style={{ maxHeight: 220 }}>
            <table>
              <thead><tr>{["enroll_no", "name", "branch", "department", "category", "location"].map((k) => <th key={k}>{k.replace("_", " ")}</th>)}</tr></thead>
              <tbody>{parsed.data.slice(0, 6).map((r, i) => <tr key={i}>{["enroll_no", "name", "branch", "department", "category", "location"].map((k) => <td key={k}>{r[k] || <span className="muted">—</span>}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {parsed.data.length > 6 && <p className="muted small">…and {parsed.data.length - 6} more</p>}
        </>
      )}
      {result && (
        <div>
          <div className="row"><span className="badge green">{result.inserted} added</span><span className="badge blue">{result.updated} updated</span>{result.skipped > 0 && <span className="badge">{result.skipped} skipped</span>}{result.errors.length > 0 && <span className="badge red">{result.errors.length} errors</span>}</div>
          {result.job && <p className="small">Adding them to {result.job.devices.map((d) => d.name).join(", ")} in the background — progress is shown above the employee list.</p>}
          {result.errors.length > 0 && (
            <div style={{ marginTop: 10, maxHeight: 200, overflow: "auto" }}>
              {result.errors.map((er, i) => <div key={i} className="err">Line {er.line}: {er.error}</div>)}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function EmployeeForm({ emp, shifts, options, devices, onClose, onSaved }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [f, setF] = useState({ ...EMPTY, ...emp, card_no: emp.card_no || "", device_password: "" });
  const [sel, setSel] = useState(emp.id ? [] : sdkDevices.map((d) => d.id));
  const [saving, setSaving] = useState(false);
  const [results, setResults] = useState(null);
  const [managers, setManagers] = useState([]);
  useEffect(() => { apiFetch("/api/employees?status=working&sort=name").then((r) => r.ok && setManagers(r.employees.filter((m) => m.id !== emp.id))); }, [emp.id]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target.checked ? 1 : 0) : e.target.value });
  const save = async (extra = {}) => {
    setSaving(true);
    setResults(null);
    const r = await apiFetch(f.id ? `/api/employees/${f.id}` : "/api/employees", {
      method: f.id ? "PUT" : "POST", data: { ...f, deviceIds: sel, ...extra },
    });
    setSaving(false);
    if (!r.ok && r.code === "suppressed" && !extra.reenroll) {
      // the code belonged to a deleted employee: only reuse it deliberately
      const s = r.suppressed || {};
      if (!confirm(`Code ${f.enroll_no} belonged to ${s.former_name || "a deleted employee"} and is blocked so devices can't bring them back.\n\nRe-enroll this code for ${f.name || "this person"}?`)) return;
      const restore = s.held_punches > 0 && confirm(`${s.held_punches} punch(es) were held while the code was blocked.\nOK = restore them (same person returning)\nCancel = leave them out (someone new)`);
      return save({ reenroll: true, restore_punches: restore });
    }
    if (!r.ok) return toast(r.error, "error");
    const failed = (r.devices || []).filter((d) => !d.ok);
    if (failed.length) {
      // keep the dialog open so the device errors can be read; the record itself is saved
      toast(`Saved in software, but ${failed.length} device(s) failed`, "error");
      setResults(r.devices);
      if (!f.id) setF({ ...f, id: r.id });
      return;
    }
    const n = (r.devices || []).length;
    toast(`${f.id ? "Employee updated" : "Employee added"}${n ? ` and saved to ${n} device(s)` : ""}`, "success");
    onSaved();
  };
  const dim = (k, label) => (
    <Field label={label}>
      <input list={`dl-${k}`} value={f[k] || ""} onChange={set(k)} />
      <datalist id={`dl-${k}`}>{(options[k] || []).map((o) => <option key={o} value={o} />)}</datalist>
    </Field>
  );
  return (
    <Modal title={f.id ? `Edit ${emp.name}` : "Add employee"} onClose={results ? onSaved : onClose} wide
      footer={<><button className="btn" onClick={results ? onSaved : onClose}>{results ? "Close" : "Cancel"}</button><button className="btn primary" disabled={saving} onClick={() => save()}>{saving ? "Saving…" : results ? "Retry" : "Save"}</button></>}>
      <div className="form-section">Identity</div>
      <div className="form-grid">
        <Field label="Employee code" hint="User ID on the device"><input value={f.enroll_no} onChange={set("enroll_no")} autoFocus={!f.id} inputMode="numeric" /></Field>
        <Field label="Full name"><input value={f.name} onChange={set("name")} /></Field>
        <Field label="Gender">
          <select value={f.gender || ""} onChange={set("gender")}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select>
        </Field>
        <Field label="Joining date"><input type="date" value={f.join_date || ""} onChange={set("join_date")} /></Field>
      </div>
      <div className="form-section">Organisation</div>
      <div className="form-grid">
        {dim("branch", "Branch")}
        {dim("department", "Department")}
        {dim("category", "Category")}
        {dim("location", "Location")}
        <Field label="Designation"><input value={f.designation || ""} onChange={set("designation")} /></Field>
        <Field label="Shift">
          <select value={f.shift_id || ""} onChange={set("shift_id")}>
            <option value="">— none —</option>
            {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time}–{s.end_time})</option>)}
          </select>
        </Field>
        <Field label="Reporting manager">
          <select value={f.reporting_manager_id || ""} onChange={set("reporting_manager_id")}>
            <option value="">— none —</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.enroll_no})</option>)}
          </select>
        </Field>
      </div>
      <div className="form-section">Contact</div>
      <div className="form-grid">
        <Field label="Phone"><input value={f.phone || ""} onChange={set("phone")} /></Field>
        <Field label="Email"><input type="email" value={f.email || ""} onChange={set("email")} /></Field>
      </div>
      <label className="check" style={{ marginTop: 16 }}><input type="checkbox" checked={!!f.active} onChange={set("active")} /> Working (included in attendance and reports)</label>

      <div className="form-section">Biometric device</div>
      <div className="form-grid">
        <Field label="Card number" hint="Optional RFID card"><input value={f.card_no} onChange={set("card_no")} inputMode="numeric" /></Field>
        <Field label="Device password (PIN)" hint="Optional, sent to the device only, not stored">
          <input type="password" value={f.device_password} onChange={set("device_password")} inputMode="numeric" autoComplete="new-password" />
        </Field>
      </div>
      <div className="field" style={{ margin: "14px 0 6px" }}>{f.id ? "Also update on devices" : "Save to devices"}</div>
      {sdkDevices.length === 0 ? <p className="muted small" style={{ margin: 0 }}>No devices with an IP address.</p> : (
        <div className="grid" style={{ gap: 6 }}>
          {sdkDevices.map((d) => (
            <label key={d.id} className="check">
              <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
              <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
            </label>
          ))}
        </div>
      )}
      <p className="muted small" style={{ marginBottom: 0 }}>
        On Biomax devices a new user needs a card number or PIN to be created (ZKTeco accepts name only). Fingerprint and face are enrolled on the terminal
        under the same employee code.
      </p>
      {results && <DeviceResults results={results} />}
    </Modal>
  );
}

// Shows the background "upload to devices" job while it runs (and its result afterwards).
function UploadProgress({ tick }) {
  const [job, setJob] = useState(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let alive = true, timer;
    setHidden(false);
    const poll = async () => {
      const r = await apiFetch("/api/employees/upload-job");
      if (!alive) return;
      setJob(r.ok ? r.job : null);
      if (r.ok && r.job && r.job.running) timer = setTimeout(poll, 1500);
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [tick]);
  if (!job || hidden) return null;
  const pct = job.total ? Math.round((job.done / job.total) * 100) : 100;
  const failed = job.done - job.ok;
  return (
    <div className="card" style={{ marginBottom: 12, padding: "12px 16px" }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{job.running ? "Adding employees to devices…" : "Last upload to devices"} <span className="muted small">({job.label})</span></b>
        {!job.running && <button className="btn sm link" onClick={() => setHidden(true)}>Hide</button>}
      </div>
      <div style={{ background: "#e9ecf3", borderRadius: 6, height: 8, margin: "10px 0 8px", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: failed ? "var(--amber)" : "var(--green)", transition: "width .4s" }} />
      </div>
      <div className="row small">
        {job.devices.map((d) => <span key={d.id} className="badge">{d.name}: {d.ok}/{d.total}</span>)}
        <span className="muted">{job.done} of {job.total} done · {job.ok} added/updated{failed ? ` · ${failed} failed` : ""}{job.running ? "" : ` · finished ${job.finished_at}`}</span>
      </div>
      {!job.running && job.failures.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="small">Show failures</summary>
          <div style={{ maxHeight: 180, overflow: "auto", marginTop: 6 }}>
            {job.failures.map((f, i) => <div key={i} className="err">{f.device} · {f.enroll_no}: {f.error}</div>)}
          </div>
        </details>
      )}
    </div>
  );
}

const BULK = {
  upload: { title: "Upload to devices", button: "Upload", note: "Names and card numbers are written to the devices. New users without a card get a hidden random PIN so they appear on the terminal. Runs in the background." },
  enable: { title: "Enable on devices", button: "Enable", note: "Allows these users to punch on the selected devices." },
  disable: { title: "Disable on devices", button: "Disable", note: "Blocks these users from punching on the selected devices. Their data stays on the device." },
  delete: { title: "Delete selected employees", button: "Delete", note: "Removed from the software. Their past punch logs are kept. On the ticked devices their fingerprints, face, card and PIN are erased." },
};

function BulkAction({ action, emps, devices, onClose, onDone }) {
  const toast = useToast();
  const cfg = BULK[action];
  const sdkDevices = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [block, setBlock] = useState(true);
  const run = async () => {
    if (action !== "delete" && !sel.length) return toast("Select at least one device", "error");
    setBusy(true);
    const r = await apiFetch("/api/employees/bulk", { method: "POST", data: { action, ids: emps.map((e) => e.id), deviceIds: sel, ...(action === "delete" ? { suppress: block } : {}) } });
    setBusy(false);
    if (r.ok && r.background) {
      toast(`Uploading ${emps.length} employee(s) in the background — progress shown above the list`, "success");
      return onDone([]);
    }
    if (r.ok) {
      toast(`${cfg.button}: ${r.done} employee(s) done`, "success");
      return onDone([]);
    }
    if (!r.failed) return toast(r.error, "error");
    toast(`${r.done} done, ${r.failed.length} failed`, "error");
    setResult(r);
  };
  return (
    <Modal title={`${cfg.title} (${emps.length})`} onClose={result ? () => onDone(result.failed.map((f) => f.id)) : onClose}
      footer={result
        ? <button className="btn" onClick={() => onDone(result.failed.map((f) => f.id))}>Close</button>
        : <><button className="btn" onClick={onClose}>Cancel</button>
            <button className={`btn ${action === "delete" ? "danger" : "primary"}`} disabled={busy} onClick={run}>{busy ? "Working…" : `${cfg.button} ${emps.length}`}</button></>}>
      <p style={{ marginTop: 0 }}>{cfg.note}</p>
      <div className="muted small" style={{ marginBottom: 12, maxHeight: 90, overflow: "auto" }}>
        {emps.map((e) => `${e.enroll_no} ${e.name}`).join(" · ")}
      </div>
      {sdkDevices.length > 0 ? (
        <>
          <div className="field" style={{ marginBottom: 6 }}>{action === "delete" ? "Also delete from devices:" : "Devices:"}</div>
          <div className="grid" style={{ gap: 6 }}>
            {sdkDevices.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
        </>
      ) : <p className="muted">No devices with an IP address.</p>}
      {action === "delete" && <BlockIdOption block={block} setBlock={setBlock} plural />}
      {busy && <p className="muted">Working through {emps.length} employee(s) — this can take a few seconds per employee…</p>}
      {result && (
        <div style={{ marginTop: 14 }}>
          <span className="badge green">{result.done} done</span> <span className="badge red">{result.failed.length} failed</span>
          <div style={{ marginTop: 8, maxHeight: 200, overflow: "auto" }}>
            {result.failed.map((f) => (
              <div key={f.id} style={{ padding: "4px 0" }}>
                <b>{f.enroll_no} {f.name}</b>
                {f.errors.map((er, i) => <div key={i} className="err">{er}</div>)}
              </div>
            ))}
          </div>
          {action === "delete" && <p className="muted small">Failed employees were kept in the software and stay selected so you can retry.</p>}
        </div>
      )}
    </Modal>
  );
}

function DeleteEmployee({ emp, devices, onClose, onDone }) {
  const toast = useToast();
  const sdkDevices = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const [block, setBlock] = useState(true);
  const run = async () => {
    setBusy(true);
    const r = await apiFetch(`/api/employees/${emp.id}?devices=${sel.join(",")}&suppress=${block ? 1 : 0}`, { method: "DELETE" });
    setBusy(false);
    if (r.ok) {
      toast(`${emp.name} deleted${sel.length ? ` from the software and ${sel.length} device(s)` : ""}`, "success");
      return onDone();
    }
    toast(r.error, "error");
    if (r.devices) setResults(r.devices);
  };
  return (
    <Modal title={`Delete ${emp.name} (${emp.enroll_no})`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={busy} onClick={run}>{busy ? "Deleting…" : "Delete"}</button></>}>
      <p style={{ marginTop: 0 }}>The employee is removed from the software. Their past punch logs are kept.</p>
      {sdkDevices.length > 0 && (
        <>
          <div className="field" style={{ marginBottom: 6 }}>Also delete from devices (fingerprints, face, card and PIN are erased):</div>
          <div className="grid" style={{ gap: 6 }}>
            {sdkDevices.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <BlockIdOption block={block} setBlock={setBlock} code={emp.enroll_no} />
      {results && <DeviceResults results={results} />}
    </Modal>
  );
}

// Bulk delete with live progress: employees are deleted one at a time (each call removes them from the ticked
// devices, blocks the ID if chosen, then deletes the record), so progress and per-device results show as they happen.
function BulkDelete({ emps, devices, onClose, onDone }) {
  const sdkDevices = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(sdkDevices.map((d) => d.id));
  const [block, setBlock] = useState(true);
  const [phase, setPhase] = useState("confirm"); // confirm | running | done
  const [items, setItems] = useState(() => emps.map((e) => ({ id: e.id, name: e.name, enroll_no: e.enroll_no, state: "queued", devices: [], error: "" })));
  const [current, setCurrent] = useState(null);
  const stopRef = useRef(false);
  const [stopping, setStopping] = useState(false);
  const devName = Object.fromEntries(devices.map((d) => [d.id, d.name]));

  const run = async (only) => {
    const ids = only || items.map((i) => i.id);
    stopRef.current = false;
    setStopping(false);
    setPhase("running");
    setItems((list) => list.map((i) => (ids.includes(i.id) ? { ...i, state: "queued", devices: [], error: "" } : i)));
    for (const id of ids) {
      if (stopRef.current) {
        setItems((list) => list.map((i) => (i.id === id ? { ...i, state: "skipped", error: "Stopped before this employee" } : i)));
        continue;
      }
      const emp = items.find((i) => i.id === id);
      setCurrent({ ...emp, step: sel.length ? `Removing from ${sel.length} device${sel.length === 1 ? "" : "s"}${block ? " and blocking the ID" : ""}…` : block ? "Blocking the ID and deleting the record…" : "Deleting the record…" });
      setItems((list) => list.map((i) => (i.id === id ? { ...i, state: "running", devices: sel.map((d) => ({ deviceId: d, device: devName[d], state: "running" })) } : i)));
      const r = await apiFetch(`/api/employees/${id}?devices=${sel.join(",")}&suppress=${block ? 1 : 0}`, { method: "DELETE" });
      const devs = (r.devices || []).map((d) => ({ ...d, state: d.ok ? "done" : "error" }));
      setItems((list) => list.map((i) => (i.id === id ? {
        ...i, state: r.ok ? "done" : "error", blocked: !!r.suppressed, error: r.ok ? "" : r.error || "Failed",
        devices: devs.length ? devs : r.ok ? [] : sel.map((d) => ({ deviceId: d, device: devName[d], state: "skipped" })),
      } : i)));
    }
    setCurrent(null);
    setPhase("done");
  };

  const total = items.length;
  const finished = items.filter((i) => ["done", "error", "skipped"].includes(i.state)).length;
  const counts = {
    deleted: items.filter((i) => i.state === "done").length,
    blocked: items.filter((i) => i.state === "done" && i.blocked).length,
    errors: items.filter((i) => i.state === "error").length,
    skipped: items.filter((i) => i.state === "skipped").length,
    devOk: items.reduce((a, i) => a + i.devices.filter((d) => d.state === "done").length, 0),
    devErr: items.reduce((a, i) => a + i.devices.filter((d) => d.state === "error").length, 0),
  };
  const unfinished = items.filter((i) => i.state === "error" || i.state === "skipped").map((i) => i.id);
  const close = () => onDone(unfinished);
  const tone = phase === "done" ? (counts.errors ? "amber" : "green") : "primary";

  return (
    <Modal title={phase === "confirm" ? `Delete ${total} employee${total === 1 ? "" : "s"}` : phase === "running" ? "Deleting employees…" : "Bulk delete finished"}
      onClose={phase === "running" ? () => {} : phase === "done" ? close : onClose} wide
      footer={phase === "confirm" ? <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn danger" onClick={() => run()}><Icon name="trash" size={15} />Delete {total}</button>
        </> : phase === "running" ? <>
          <span className="muted small" style={{ marginRight: "auto" }}>Keep this window open until it finishes.</span>
          <button className="btn" disabled={stopping} onClick={() => { stopRef.current = true; setStopping(true); }}>{stopping ? "Stopping after this one…" : "Stop"}</button>
        </> : <>
          {unfinished.length > 0 && <button className="btn" onClick={() => run(unfinished)}><Icon name="refresh" size={15} />Retry {unfinished.length} unfinished</button>}
          <button className="btn primary" onClick={close}>Close &amp; refresh</button>
        </>}>

      {phase === "confirm" && <>
        <p style={{ marginTop: 0 }}>{BULK.delete.note}</p>
        <div className="bd-names">{items.map((e) => <span key={e.id} className="chip">{e.enroll_no} · {e.name}</span>)}</div>
        {sdkDevices.length > 0 ? (
          <>
            <div className="field" style={{ margin: "14px 0 6px" }}>Also delete from devices:</div>
            <div className="grid" style={{ gap: 6 }}>
              {sdkDevices.map((d) => (
                <label key={d.id} className="check">
                  <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                  <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
                </label>
              ))}
            </div>
          </>
        ) : <p className="muted">No devices with an IP address; employees are removed from the software only.</p>}
        <BlockIdOption block={block} setBlock={setBlock} plural={total > 1} code={items[0]?.enroll_no} />
      </>}

      {phase !== "confirm" && <>
        <ProgressBar value={finished} maxValue={total || 1} valueLabel={`${finished} of ${total} · ${Math.round((finished / (total || 1)) * 100)}%`} tone={tone}>
          <ProgressBarHeader>
            <ProgressBarLabel>{phase === "running" ? "Deleting employees" : counts.errors ? "Finished with errors" : "All done"}</ProgressBarLabel>
            <ProgressBarValue />
          </ProgressBarHeader>
          <ProgressBarTrack />
        </ProgressBar>

        {phase === "running" && current && (
          <div className="bd-current" aria-live="polite">
            <span className="spinner" />
            <div><b>{current.name}</b> <span className="muted mono">#{current.enroll_no}</span><div className="muted small">{current.step}</div></div>
          </div>
        )}

        {phase === "done" && (
          <div className="bd-summary">
            <div><b className="tnum" style={{ color: "var(--green)" }}>{counts.deleted}</b><span>deleted</span></div>
            <div><b className="tnum">{counts.blocked}</b><span>IDs blocked</span></div>
            <div><b className="tnum">{counts.devOk}</b><span>device removals</span></div>
            <div><b className="tnum" style={{ color: counts.errors ? "var(--red)" : undefined }}>{counts.errors}</b><span>errors</span></div>
            {counts.skipped > 0 && <div><b className="tnum" style={{ color: "var(--amber)" }}>{counts.skipped}</b><span>skipped</span></div>}
          </div>
        )}

        <div className="bd-list" role="list">
          {items.map((i) => (
            <div key={i.id} className={`bd-item st-${i.state}`} role="listitem">
              <span className="bd-ic" aria-label={i.state}>
                {i.state === "running" ? <span className="spinner" /> : <Icon name={i.state === "done" ? "check" : i.state === "error" ? "alert" : i.state === "skipped" ? "x" : "clock"} size={14} />}
              </span>
              <div className="bd-main">
                <div><b>{i.name}</b> <span className="muted mono small">#{i.enroll_no}</span>
                  {i.state === "done" && i.blocked && <span className="badge red" style={{ marginLeft: 6 }}>ID blocked</span>}
                  {i.state === "done" && !i.blocked && <span className="badge" style={{ marginLeft: 6 }}>ID not blocked</span>}
                </div>
                {i.devices.length > 0 && (
                  <div className="bd-devs">
                    {i.devices.map((d) => (
                      <span key={d.deviceId} className={`bd-dev st-${d.state}`} title={d.error || ""}>
                        {d.state === "running" ? <span className="spinner" style={{ width: 10, height: 10 }} /> : <Icon name={d.state === "done" ? "check" : d.state === "error" ? "x" : "clock"} size={11} />}
                        {d.device || `#${d.deviceId}`}
                      </span>
                    ))}
                  </div>
                )}
                {i.error && <div className={i.state === "error" ? "err" : "muted small"}>{i.error}</div>}
              </div>
              <span className="bd-state">{{ queued: "Waiting", running: "Working…", done: "Deleted", error: "Failed", skipped: "Skipped" }[i.state]}</span>
            </div>
          ))}
        </div>
        {phase === "done" && counts.errors > 0 && <p className="muted small" style={{ marginBottom: 0 }}>Employees that failed were kept in the software (usually because a device couldn't be reached) and stay selected so you can retry.</p>}
      </>}
    </Modal>
  );
}

// Deleted employees' IDs are blocked by default so a later punch or user import can't re-create them.
function BlockIdOption({ block, setBlock, code, plural }) {
  return (
    <div className="block-opt">
      <label className="check">
        <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />
        Block {plural ? "these IDs" : `ID ${code}`} so devices can't bring {plural ? "them" : "this employee"} back
      </label>
      <p className="muted small">{block
        ? "Recommended. Punches from the ID are held instead of recreating the employee. You can re-enroll or unblock it later under Settings → Integrations → Device users."
        : "If the person is still enrolled on a terminal, their next punch or user import will create the employee again."}</p>
    </div>
  );
}

function DeviceResults({ results }) {
  return (
    <div style={{ marginTop: 14 }}>
      {results.map((r) => (
        <div key={r.deviceId} style={{ padding: "4px 0" }}>
          <span className={`badge ${r.ok ? "green" : "red"}`}>{r.ok ? "OK" : "Failed"}</span> {r.device}
          {r.error && <div className="err">{r.error}</div>}
          {r.note && <div className="muted small">{r.note}</div>}
        </div>
      ))}
    </div>
  );
}

function DeviceActions({ emp, devices, onClose }) {
  const toast = useToast();
  const pull = devices.filter((d) => d.ip);
  const [sel, setSel] = useState(pull.map((d) => d.id));
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const [source, setSource] = useState(pull[0]?.id || "");
  const targets = sel.filter((x) => x !== Number(source));
  const run = async (action) => {
    if (action === "delete" && !confirm(`Delete ${emp.name} (${emp.enroll_no}) and all their fingerprints/face/card data from the selected device(s)?`)) return;
    setBusy(true);
    setResults(null);
    const r = await apiFetch(`/api/employees/${emp.id}`, { method: "POST", data: { action, deviceIds: action === "copy" ? targets : sel, device_password: pin, sourceId: Number(source) } });
    setBusy(false);
    if (r.results) setResults(r.results);
    else toast(r.error, "error");
  };
  return (
    <Modal title={`Device actions – ${emp.name} (${emp.enroll_no})`} onClose={onClose}>
      {pull.length === 0 ? <p className="muted">No devices with an IP address configured.</p> : (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Select devices:</p>
          <div className="grid" style={{ gap: 6, marginBottom: 16 }}>
            {pull.map((d) => (
              <label key={d.id} className="check">
                <input type="checkbox" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
                <span className={`dot ${d.status}`} />{d.name} <span className="muted small">{d.ip}</span>
              </label>
            ))}
          </div>
          <div className="filters" style={{ marginBottom: 12 }}>
            <Field label="Device password (PIN)" hint={`Optional. Card on file: ${emp.card_no || "none"}`}>
              <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" autoComplete="new-password" />
            </Field>
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy || !sel.length} onClick={() => run("upload")}>Upload to device</button>
            <button className="btn" disabled={busy || !sel.length} onClick={() => run("enable")}>Enable on device</button>
            <button className="btn" disabled={busy || !sel.length} onClick={() => run("disable")}>Disable on device</button>
            <button className="btn danger" disabled={busy || !sel.length} onClick={() => run("delete")}>Delete from device</button>
          </div>
          {pull.length > 1 && (
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
              <b>Copy from device</b>
              <p className="muted small" style={{ margin: "4px 0 10px" }}>Enrolled on one terminal? Copy the card, PIN, fingerprints and face from it to the devices ticked above.</p>
              <div className="row">
                <select value={source} onChange={(e) => setSource(Number(e.target.value))} aria-label="Copy from device">
                  {pull.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.brand === "zkteco" ? "ZKTeco" : "BioMax"})</option>)}
                </select>
                <button className="btn primary" disabled={busy || !targets.length} onClick={() => run("copy")}>
                  Copy to {targets.length} device{targets.length === 1 ? "" : "s"}
                </button>
              </div>
            </div>
          )}
          {busy && <p className="muted">Working…</p>}
          {results && <DeviceResults results={results} />}
          <p className="muted small" style={{ marginBottom: 0 }}>Fingerprints and faces copy only between terminals of the same brand. Between BioMax and ZKTeco, the name, card and PIN are copied, and fingerprints or faces must be enrolled on that terminal with the same enroll number.</p>
        </>
      )}
    </Modal>
  );
}
