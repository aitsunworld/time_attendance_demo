"use client";
// Ranked workforce signals: repeatedly late, extra hours, most punctual. Used on Insights and the Dashboard.
import Link from "next/link";
import { initials } from "./ui";
import { avatarColor } from "./Topbar";
import Icon from "./icons";

function Row({ x, main, sub, bar, tone }) {
  return (
    <Link href={`/employees?open=${x.id}`} className="sig-row">
      <span className="avatar" style={{ width: 30, height: 30, fontSize: 11, background: avatarColor(x.name) }}>{initials(x.name)}</span>
      <div className="grow">
        <b>{x.name}</b>
        <span>{x.enroll_no} · {x.department || "No department"}</span>
        {bar !== undefined && <div className="sig-track"><div style={{ width: `${Math.max(3, Math.min(100, bar))}%`, background: `var(--${tone})` }} /></div>}
      </div>
      <div className="sig-val"><b className="tnum">{main}</b><span>{sub}</span></div>
    </Link>
  );
}

function Panel({ icon, tone, title, hint, empty, children, footer }) {
  return (
    <div className="card sig-card">
      <div className="card-head" style={{ marginBottom: 8 }}>
        <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
          <span className="sig-ic" style={{ background: `var(--${tone}-soft)`, color: `var(--${tone})` }}><Icon name={icon} size={16} /></span>
          <div><h2 style={{ margin: 0 }}>{title}</h2><p>{hint}</p></div>
        </div>
      </div>
      {children.length ? children : <div className="empty" style={{ padding: 22 }}>{empty}</div>}
      {footer && <div className="muted small sig-foot">{footer}</div>}
    </div>
  );
}

export default function SignalPanels({ signals, compact = false }) {
  if (!signals) return null;
  const { summary: s, late, extra, punctual } = signals;
  const maxLate = Math.max(1, ...late.map((x) => x.lateDays));
  const maxExtra = Math.max(1, ...extra.map((x) => x.totalExtra));
  return (
    <>
      {!compact && (
        <div className="sig-summary">
          <div><span>On-time arrivals</span><b>{s.onTimeRate === null ? "–" : `${s.onTimeRate}%`}</b><small>of {s.measuredDays.toLocaleString()} worked shift days</small></div>
          <div><span>Late arrivals</span><b>{s.lateDays.toLocaleString()}</b><small>{s.lateTotal} in total · avg {s.avgLate}</small></div>
          <div><span>Repeatedly late</span><b>{s.repeatLateCount}</b><small>employees late 2+ times</small></div>
          <div><span>Extra hours</span><b>{s.extraTotal}</b><small>{s.withExtra} employees · {s.offDayMinutes ? "incl. off-day work" : "beyond scheduled shifts"}</small></div>
          <div><span>Hours vs scheduled</span><b>{s.utilisation === null ? "–" : `${s.utilisation}%`}</b><small>{s.shortTotal} short on some days</small></div>
        </div>
      )}
      <div className={`grid ${compact ? "cols-3" : "cols-3"} sig-grid`}>
        <Panel icon="clock" tone="red" title="Repeatedly late" hint="Late 2+ times, after shift start + grace"
          empty="Nobody was late more than once"
          footer={!compact && "Holidays, weekly offs, approved leave and half-day-leave days are not counted."}>
          {late.map((x) => <Row key={x.id} x={x} tone="red" bar={(x.lateDays / maxLate) * 100}
            main={`${x.lateDays}×`} sub={`avg ${x.avgLateHm} · total ${x.lateTotal}`} />)}
        </Panel>
        <Panel icon="insights" tone="amber" title="Extra hours" hint="Worked beyond the scheduled shift"
          empty="No extra hours in this period"
          footer={!compact && "Includes all time worked on off days. Single-punch days are left out."}>
          {extra.map((x) => <Row key={x.id} x={x} tone="amber" bar={(x.totalExtra / maxExtra) * 100}
            main={x.extra} sub={x.offDayMinutes ? `${x.offDays} off-day shift${x.offDays === 1 ? "" : "s"}` : `${x.utilisation ?? "–"}% of scheduled`} />)}
        </Panel>
        <Panel icon="check" tone="green" title="Most punctual" hint={`On-time rate, min. ${s.minDays} worked days`}
          empty="Not enough worked days yet"
          footer={!compact && s.noShiftDays > 0 && `${s.noShiftDays} worked day(s) had no shift assigned and can't be rated.`}>
          {punctual.map((x) => <Row key={x.id} x={x} tone="green" bar={x.onTimeRate}
            main={`${x.onTimeRate}%`} sub={`${x.onTimeDays}/${x.workedDays} days · best streak ${x.bestStreak}`} />)}
        </Panel>
      </div>
    </>
  );
}
