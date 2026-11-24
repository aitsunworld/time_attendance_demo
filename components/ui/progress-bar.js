"use client";
// Progress bar with the same API as the shadcn/react-aria ProgressBar (ProgressBar, ProgressBarHeader,
// ProgressBarValue, ProgressBarTrack), written in plain React + the app's CSS tokens so it works without
// Tailwind/TypeScript and doesn't change the styling of existing pages.
//
//   <ProgressBar value={42} label="Deleting employees">
//     <ProgressBarHeader><ProgressBarLabel>Deleting…</ProgressBarLabel><ProgressBarValue /></ProgressBarHeader>
//     <ProgressBarTrack />
//   </ProgressBar>
//
// value: 0-100 (or between minValue/maxValue). isIndeterminate shows a sliding bar.
import { createContext, useContext, useId } from "react";

const Ctx = createContext(null);

export function ProgressBar({ value = 0, minValue = 0, maxValue = 100, isIndeterminate = false, valueLabel, label,
  className = "", tone = "primary", children, ...props }) {
  const id = useId();
  const span = maxValue - minValue || 1;
  const percentage = isIndeterminate ? null : Math.max(0, Math.min(100, ((value - minValue) / span) * 100));
  const valueText = isIndeterminate ? "" : valueLabel ?? `${Math.round(percentage)}%`;
  const ctx = { percentage, isIndeterminate, valueText, labelId: `${id}-label`, tone };
  return (
    <div role="progressbar" aria-valuemin={minValue} aria-valuemax={maxValue}
      aria-valuenow={isIndeterminate ? undefined : value} aria-valuetext={valueText || undefined}
      aria-labelledby={label ? undefined : ctx.labelId} aria-label={label}
      data-slot="control" className={`pb ${className}`} {...props}>
      <Ctx.Provider value={ctx}>{typeof children === "function" ? children(ctx) : children}</Ctx.Provider>
    </div>
  );
}

export function ProgressBarHeader({ className = "", ...props }) {
  return <div data-slot="progress-bar-header" className={`pb-header ${className}`} {...props} />;
}

export function ProgressBarLabel({ className = "", ...props }) {
  const { labelId } = useContext(Ctx);
  return <span id={labelId} className={`pb-label ${className}`} {...props} />;
}

export function ProgressBarValue({ className = "", ...props }) {
  const { valueText } = useContext(Ctx);
  return <span data-slot="progress-bar-value" className={`pb-value ${className}`} {...props}>{valueText}</span>;
}

export function ProgressBarTrack({ className = "", ...props }) {
  const { isIndeterminate, percentage, tone } = useContext(Ctx);
  return (
    <span data-slot="progress-bar-track" className="pb-track-wrap">
      <span data-slot="progress-container" className={`pb-track ${className}`} {...props}>
        {isIndeterminate
          ? <span data-slot="progress-content" className={`pb-fill pb-indeterminate tone-${tone}`} />
          : <span data-slot="progress-content" className={`pb-fill tone-${tone}`} style={{ width: `${percentage}%` }} />}
      </span>
    </span>
  );
}

export default ProgressBar;
