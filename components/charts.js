"use client";
// Lightweight SVG charts (no dependency). Colours come from CSS tokens so light/dark both work.
import { useRef, useState } from "react";

const fmtDate = (d) => {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const dowShort = (d) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  const cb = (el) => {
    if (!el || ref.current === el) return;
    ref.current = el;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(el);
  };
  return [cb, w];
}

function Tooltip({ x, y, width, children }) {
  if (x === null) return null;
  const left = Math.min(Math.max(x - 90, 0), width - 180);
  return <div className="viz-tip" style={{ left, top: y }}>{children}</div>;
}

// Attendance-rate line (%) with the daily headcount as recessive columns underneath (same % axis: share of expected).
export function TrendChart({ data, height = 240 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 40, r: 12, t: 12, b: 26 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const n = data.length || 1;
  const step = iw / n;
  const x = (i) => pad.l + step * i + step / 2;
  const y = (v) => pad.t + ih - (v / 100) * ih;
  const pts = data.map((d, i) => (d.rate === null ? null : [x(i), y(d.rate)]));
  // break the line on non-working days
  const segs = [];
  let cur = [];
  pts.forEach((p) => { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } });
  if (cur.length) segs.push(cur);
  const lateY = (d) => (d.expected ? y((d.late / d.expected) * 100) : null);
  const latePts = data.map((d, i) => (d.dayType === "work" && d.expected ? [x(i), lateY(d)] : null));
  const lateSegs = [];
  cur = [];
  latePts.forEach((p) => { if (p) cur.push(p); else if (cur.length) { lateSegs.push(cur); cur = []; } });
  if (cur.length) lateSegs.push(cur);
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(iw / 64)));
  const h = hover !== null ? data[hover] : null;

  return (
    <div ref={ref} className="viz" style={{ height }} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label="Attendance rate by day">
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="viz-axis">{v}%</text>
          </g>
        ))}
        {data.map((d, i) => d.dayType !== "work" && (
          <rect key={d.date} x={x(i) - step / 2} y={pad.t} width={step} height={ih} fill="var(--hover)" opacity=".7" />
        ))}
        {segs.map((s, i) => (
          <g key={i}>
            <path d={`M${s[0][0]},${y(0)} ${s.map((p) => `L${p[0]},${p[1]}`).join(" ")} L${s[s.length - 1][0]},${y(0)} Z`} fill="var(--series-1)" opacity=".10" />
            <path d={`M${s.map((p) => `${p[0]},${p[1]}`).join(" L")}`} fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round" />
          </g>
        ))}
        {lateSegs.map((s, i) => (
          <path key={i} d={`M${s.map((p) => `${p[0]},${p[1]}`).join(" L")}`} fill="none" stroke="var(--series-2)" strokeWidth="2" strokeDasharray="4 3" strokeLinejoin="round" />
        ))}
        {data.map((d, i) => (i % labelEvery === 0 || (i === n - 1 && (n - 1) % labelEvery >= Math.max(2, labelEvery * 0.75))) && (
          <text key={d.date} x={x(i)} y={height - 8} textAnchor="middle" className="viz-axis">{fmtDate(d.date)}</text>
        ))}
        {h && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--border-strong)" />
            {h.rate !== null && <circle cx={x(hover)} cy={y(h.rate)} r="5" fill="var(--series-1)" stroke="var(--panel)" strokeWidth="2" />}
            {lateY(h) !== null && h.dayType === "work" && <circle cx={x(hover)} cy={lateY(h)} r="4.5" fill="var(--series-2)" stroke="var(--panel)" strokeWidth="2" />}
          </g>
        )}
        {data.map((d, i) => (
          <rect key={d.date} x={x(i) - step / 2} y={0} width={step} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      <Tooltip x={hover !== null ? x(hover) : null} y={4} width={width}>
        {h && <>
          <div className="viz-tip-title">{dowShort(h.date)}, {fmtDate(h.date)}{h.dayType !== "work" && <span className="muted"> · {h.dayType === "holiday" ? "Holiday" : "Weekly off"}</span>}</div>
          {h.dayType === "work" ? <>
            <TipRow color="var(--series-1)" label="Attendance" value={h.rate === null ? "–" : `${h.rate}%`} />
            <TipRow color="var(--series-2)" label="Late arrivals" value={h.late} dash />
            <TipRow label="Present" value={`${h.present} / ${h.expected}`} />
            <TipRow label="Absent" value={h.absent} />
            {h.missingOut > 0 && <TipRow label="Missed punch-out" value={h.missingOut} />}
          </> : <TipRow label="Worked anyway" value={h.present} />}
        </>}
      </Tooltip>
    </div>
  );
}

function TipRow({ color, label, value, dash }) {
  return (
    <div className="viz-tip-row">
      {color ? <i style={{ background: dash ? "none" : color, borderTop: dash ? `2px dashed ${color}` : undefined, height: dash ? 0 : 8 }} /> : <i style={{ background: "none" }} />}
      <span>{label}</span><b>{value}</b>
    </div>
  );
}

// Vertical histogram of first-punch times, split into on-time / late (stacked, 2px surface gap).
export function ArrivalChart({ data, shiftStart, height = 220 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 34, r: 8, t: 12, b: 26 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const max = Math.max(1, ...data.map((d) => d.count));
  const nice = niceMax(max);
  const step = iw / data.length;
  const bw = Math.max(3, step - 3);
  const y = (v) => pad.t + ih - (v / nice) * ih;
  const shiftIdx = data.findIndex((d) => d.from === shiftStart);
  const h = hover !== null ? data[hover] : null;
  return (
    <div ref={ref} className="viz" style={{ height }} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label="Arrival time distribution">
        {[0, nice / 4, nice / 2, (nice * 3) / 4, nice].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="viz-axis">{v}</text>
          </g>
        ))}
        {shiftIdx >= 0 && (
          <g>
            <line x1={pad.l + step * shiftIdx} x2={pad.l + step * shiftIdx} y1={pad.t - 4} y2={pad.t + ih} stroke="var(--text-2)" strokeDasharray="3 3" />
            <text x={pad.l + step * shiftIdx + 4} y={pad.t + 6} className="viz-axis" style={{ fill: "var(--text-2)" }}>Shift {shiftStart}</text>
          </g>
        )}
        {data.map((d, i) => {
          const x0 = pad.l + step * i + (step - bw) / 2;
          const onTime = d.count - d.late;
          const yOn = y(onTime);
          const yAll = y(d.count);
          return (
            <g key={d.from} opacity={hover === null || hover === i ? 1 : 0.55}>
              {onTime > 0 && <path d={roundTop(x0, yOn, bw, y(0) - yOn, d.late ? 0 : 3)} fill="var(--series-1)" />}
              {d.late > 0 && <path d={roundTop(x0, yAll, bw, Math.max(0, yOn - yAll - (onTime ? 2 : 0)), 3)} fill="var(--series-2)" />}
            </g>
          );
        })}
        {data.map((d, i) => (i % 4 === 0) && (
          <text key={d.from} x={pad.l + step * i} y={height - 8} textAnchor="middle" className="viz-axis">{d.from}</text>
        ))}
        {data.map((d, i) => (
          <rect key={d.from} x={pad.l + step * i} y={0} width={step} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      <Tooltip x={h ? pad.l + step * hover + step / 2 : null} y={4} width={width}>
        {h && <>
          <div className="viz-tip-title">{h.from} – {h.to}</div>
          <TipRow color="var(--series-1)" label="On time" value={h.count - h.late} />
          <TipRow color="var(--series-2)" label="Late" value={h.late} />
        </>}
      </Tooltip>
    </div>
  );
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, v))));
  for (const m of [1, 2, 2.5, 4, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function roundTop(x, y, w, h, r) {
  if (h <= 0) return "";
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

// Weekday x hour punch heatmap, single-hue sequential scale.
export function Heatmap({ data, fromHour = 5, toHour = 23 }) {
  const [hover, setHover] = useState(null);
  const days = [1, 2, 3, 4, 5, 6, 0];
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const hours = [];
  for (let h = fromHour; h <= toHour; h++) hours.push(h);
  const max = Math.max(1, ...data.flat());
  const level = (v) => (v === 0 ? 0 : Math.min(6, 1 + Math.floor((v / max) * 5.999)));
  return (
    <div className="heat" onMouseLeave={() => setHover(null)}>
      <div className="heat-grid" style={{ gridTemplateColumns: `36px repeat(${hours.length}, minmax(10px, 1fr))` }}>
        <span />
        {hours.map((h) => <span key={h} className="heat-h">{h % 3 === 0 ? `${String(h).padStart(2, "0")}` : ""}</span>)}
        {days.map((d) => (
          <div key={d} style={{ display: "contents" }}>
            <span className="heat-d">{names[d]}</span>
            {hours.map((h) => (
              <span key={h} className="heat-c" style={{ background: `var(--seq-${level(data[d][h])})` }}
                onMouseEnter={() => setHover({ d, h, v: data[d][h] })} />
            ))}
          </div>
        ))}
      </div>
      <div className="row between small muted" style={{ marginTop: 10 }}>
        <span>{hover ? <><b style={{ color: "var(--text)" }}>{hover.v}</b> punches · {names[hover.d]} {String(hover.h).padStart(2, "0")}:00–{String(hover.h + 1).padStart(2, "0")}:00</> : "Hover a cell for the count"}</span>
        <span className="row" style={{ gap: 3 }}>Fewer {[1, 2, 3, 4, 5, 6].map((l) => <i key={l} className="heat-key" style={{ background: `var(--seq-${l})` }} />)} More</span>
      </div>
    </div>
  );
}

// Horizontal bar list: label, bar, value. Single hue; values are labelled so colour isn't needed for reading.
export function BarList({ items, max, format = (v) => v, color = "var(--series-1)", sub }) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value || 0));
  return (
    <div className="barlist">
      {items.map((it) => (
        <div key={it.label} className="barlist-row" title={`${it.label}: ${format(it.value)}`}>
          <div className="barlist-label"><span>{it.label}</span>{sub && <small>{sub(it)}</small>}</div>
          <div className="barlist-track"><div className="barlist-fill" style={{ width: `${Math.max(0, ((it.value || 0) / m) * 100)}%`, background: it.color || color }} /></div>
          <div className="barlist-val">{it.value === null || it.value === undefined ? "–" : format(it.value)}</div>
        </div>
      ))}
    </div>
  );
}

// Tiny inline sparkline for KPI tiles.
export function Sparkline({ values, width = 96, height = 28, color = "var(--series-1)" }) {
  const v = values.filter((x) => x !== null && x !== undefined);
  if (v.length < 2) return null;
  const min = Math.min(...v), max = Math.max(...v);
  const span = max - min || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * width},${height - 3 - ((x - min) / span) * (height - 6)}`);
  return (
    <svg width={width} height={height} aria-hidden="true">
      <path d={`M${pts.join(" L")}`} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// One metric over days (single axis): line + area for rates, columns for counts/hours. Non-working days are shaded.
export function MetricTrend({ data, metric, height = 260 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 44, r: 12, t: 14, b: 26 };
  const iw = width - pad.l - pad.r, ih = height - pad.t - pad.b;
  const n = data.length || 1, step = iw / n;
  const vals = data.map((d) => d[metric.key]);
  const max = metric.max ?? niceMax(Math.max(1, ...vals.filter((v) => v !== null && v !== undefined)));
  const x = (i) => pad.l + step * i + step / 2;
  const y = (v) => pad.t + ih - (v / max) * ih;
  const fmtV = metric.format || ((v) => v);
  const line = metric.kind === "line";
  const segs = [];
  let cur = [];
  data.forEach((d, i) => { const v = d[metric.key]; if (v === null || v === undefined) { if (cur.length) segs.push(cur); cur = []; } else cur.push([x(i), y(v)]); });
  if (cur.length) segs.push(cur);
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(iw / 64)));
  const h = hover !== null ? data[hover] : null;
  const bw = Math.max(2, Math.min(28, step - 3));
  return (
    <div ref={ref} className="viz" style={{ height }} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label={`${metric.label} by day`}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={width - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="var(--grid)" />
            <text x={pad.l - 8} y={y(max * f) + 4} textAnchor="end" className="viz-axis">{fmtV(Math.round(max * f * 10) / 10)}</text>
          </g>
        ))}
        {data.map((d, i) => !d.workDay && <rect key={d.date} x={x(i) - step / 2} y={pad.t} width={step} height={ih} fill="var(--hover)" opacity=".7" />)}
        {line ? segs.map((s, i) => (
          <g key={i}>
            <path d={`M${s[0][0]},${y(0)} ${s.map((p) => `L${p[0]},${p[1]}`).join(" ")} L${s[s.length - 1][0]},${y(0)} Z`} fill={metric.color} opacity=".1" />
            <path d={`M${s.map((p) => `${p[0]},${p[1]}`).join(" L")}`} fill="none" stroke={metric.color} strokeWidth="2" strokeLinejoin="round" />
            {s.length === 1 && <circle cx={s[0][0]} cy={s[0][1]} r="4" fill={metric.color} />}
          </g>
        )) : data.map((d, i) => {
          const v = d[metric.key];
          if (!v) return null;
          const top = y(v);
          return <path key={d.date} d={roundTop(x(i) - bw / 2, top, bw, y(0) - top, 3)} fill={metric.color} opacity={hover === null || hover === i ? 1 : 0.55} />;
        })}
        {data.map((d, i) => (i % labelEvery === 0 || (i === n - 1 && (n - 1) % labelEvery >= Math.max(2, labelEvery * 0.75))) && (
          <text key={d.date} x={x(i)} y={height - 8} textAnchor="middle" className="viz-axis">{fmtDate(d.date)}</text>
        ))}
        {h && line && h[metric.key] !== null && h[metric.key] !== undefined && (
          <g><line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--border-strong)" />
            <circle cx={x(hover)} cy={y(h[metric.key])} r="5" fill={metric.color} stroke="var(--panel)" strokeWidth="2" /></g>
        )}
        {data.map((d, i) => <rect key={d.date} x={x(i) - step / 2} y={0} width={step} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />)}
      </svg>
      <Tooltip x={hover !== null ? x(hover) : null} y={4} width={width}>
        {h && <>
          <div className="viz-tip-title">{dowShort(h.date)}, {fmtDate(h.date)}{!h.workDay && <span className="muted"> · off day</span>}</div>
          <TipRow color={metric.color} label={metric.label} value={h[metric.key] === null || h[metric.key] === undefined ? "–" : fmtV(h[metric.key])} />
          {metric.key !== "late" && <TipRow label="Late arrivals" value={h.late} />}
          {metric.key !== "absent" && <TipRow label="Absent" value={h.absent} />}
          {metric.key !== "onLeave" && h.onLeave > 0 && <TipRow label="On leave" value={h.onLeave} />}
        </>}
      </Tooltip>
    </div>
  );
}
