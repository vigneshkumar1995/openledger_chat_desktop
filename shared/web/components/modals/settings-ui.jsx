"use client";

import { useCallback, useId, useState } from "react";

export const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
export const buttonPrimary = `inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[13px] font-medium text-on-accent shadow-sm transition hover:bg-accent-hover disabled:opacity-50 ${focusRing}`;
export const buttonSecondary = `inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-2 text-[13px] font-medium text-ink shadow-sm transition hover:bg-raised disabled:opacity-50 ${focusRing}`;
export const buttonDanger = `inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-danger/40 bg-canvas px-3 py-2 text-[13px] font-medium text-danger transition hover:bg-danger/10 disabled:opacity-50 ${focusRing}`;
export const linkDanger = `rounded text-[13px] text-danger hover:underline ${focusRing}`;
export const textInput = "min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none";
export const selectInput = "shrink-0 rounded-lg border border-line bg-canvas px-2 py-2 text-[13px] text-ink focus:border-accent focus:outline-none";
export const cardTitle = "text-sm font-bold text-ink";

export const tableFrame = "overflow-hidden rounded-xl border border-line";
export const table = "w-full text-left text-xs";
export const tableHeadRow = "border-b border-line bg-sunken text-muted";
export const th = "px-3 py-2 font-semibold";
export const tableRow = "border-b border-line last:border-b-0";
export const td = "px-3 py-2.5";

const pillTrack = "inline-flex max-w-full rounded-full border border-line bg-sunken p-0.5";
const pillSizes = { md: "px-4 py-1.5 text-[13px]", sm: "px-3 py-1 text-xs" };
const pill = (active, size) =>
  `whitespace-nowrap rounded-full font-medium transition ${pillSizes[size]} ${active ? "bg-canvas text-ink shadow-sm" : "text-muted hover:text-ink"}`;

export function PageHeader({ title, description }) {
  return (
    <div>
      <h2 className="text-xl font-medium text-ink">{title}</h2>
      {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
    </div>
  );
}

export function SectionHeader({ title, count, description, action }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h3 className="text-[15px] font-medium text-ink">
          {title}
          {count !== undefined ? <span className="font-normal text-muted"> ({count})</span> : null}
        </h3>
        {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function SettingGroup({ children }) {
  return <div className="divide-y divide-line rounded-xl border border-line bg-canvas px-4">{children}</div>;
}

export function SettingRow({ title, description, children }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h4 className="text-sm font-medium text-ink">{title}</h4>
        {description ? <div className="mt-1 text-[13px] text-muted">{description}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Radio pills: native radios keep the arrow-key and form semantics, the label carries the look. */
export function OptionGroup({ name, label, options, value, onChange, disabled = false, testIdPrefix }) {
  return (
    <fieldset className={pillTrack} aria-label={label} disabled={disabled}>
      {options.map((o) => (
        <label
          key={o.value}
          title={o.hint}
          className={`${pill(value === o.value, "sm")} cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60`}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className="sr-only"
            data-testid={testIdPrefix ? `${testIdPrefix}${o.value}` : undefined}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

const TAB_KEYS = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function SegmentedTabs({ label, options, value, onChange, size = "md", panelId }) {
  const baseId = useId();
  const onKeyDown = (e) => {
    const index = options.findIndex((o) => o.id === value);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : e.key in TAB_KEYS ? (index + TAB_KEYS[e.key] + options.length) % options.length : null;
    if (next === null) return;
    e.preventDefault();
    onChange(options[next].id);
    e.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={pillTrack} onKeyDown={onKeyDown}>
      {options.map((o) => (
        <button
          key={o.id}
          id={`${baseId}-${o.id}`}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          aria-controls={panelId}
          tabIndex={value === o.id ? 0 : -1}
          onClick={() => onChange(o.id)}
          className={`${pill(value === o.id, size)} ${focusRing}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function readChoice(key, allowed, fallback) {
  try {
    const stored = window.localStorage.getItem(key);
    return allowed.includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function useStoredChoice(key, allowed, fallback) {
  const [value, setValue] = useState(() => readChoice(key, allowed, fallback));
  const choose = useCallback(
    (next) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, next);
      } catch {
        /* private mode or quota: the choice still applies for this session */
      }
    },
    [key],
  );
  return [value, choose];
}

export function NoteList({ children, testId }) {
  return (
    <ul className="space-y-2" data-testid={testId}>
      {children}
    </ul>
  );
}

export function NoteRow({ text, title, muted = false, leading, chips, meta, actions, editor, ...rest }) {
  return (
    <li className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3" {...rest}>
      {leading ? <span className="mt-0.5 shrink-0 text-muted">{leading}</span> : null}
      <div className="min-w-0 flex-1">
        {editor ?? (
          <p className={`break-words text-sm ${muted ? "text-muted line-through" : "text-ink"}`} title={title}>
            {text}
          </p>
        )}
        {chips || meta ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            {chips}
            {meta ? <span>{meta}</span> : null}
          </div>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </li>
  );
}

export function Chip({ children, title, testId }) {
  return (
    <span className="inline-flex items-center rounded-full border border-line bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted" title={title} data-testid={testId}>
      {children}
    </span>
  );
}

export function IconAction({ label, onClick, disabled, danger = false, children }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-8 w-8 place-items-center rounded-md text-muted transition disabled:opacity-50 ${danger ? "hover:bg-danger/10 hover:text-danger" : "hover:bg-raised hover:text-ink"} ${focusRing}`}
    >
      {children}
    </button>
  );
}

export function EmptyState({ children, testId }) {
  return (
    <div className="flex min-h-[100px] flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface/30 px-4 text-center" data-testid={testId}>
      <p className="text-[13px] text-muted">{children}</p>
    </div>
  );
}

export function SettingsCard({ children, className = "" }) {
  return <div className={`@container rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6 ${className}`}>{children}</div>;
}

export function CenteredPanel({ children }) {
  return <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-surface p-10 text-center shadow-sm">{children}</div>;
}

export function StatCard({ label, value, hint, testId }) {
  return (
    <div className="rounded-xl border border-line bg-sunken px-3 py-2.5">
      <div className="text-sm font-bold tabular-nums text-ink" data-testid={testId}>
        {value}
      </div>
      <div className="text-[11px] text-muted">{label}</div>
      {hint ? <div className="mt-0.5 text-[11px] text-faint">{hint}</div> : null}
    </div>
  );
}
