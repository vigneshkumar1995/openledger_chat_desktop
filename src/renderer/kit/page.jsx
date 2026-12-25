/**
 * The desktop page. Every screen that is not a chat is made of these parts, so
 * new ones look and behave like the rest without styles of their own:
 *
 *   window bar   title · count            search · view · main button · details
 *   scope bar    tabs and filters
 *   body         a collection (use-collection.js), a table, or anything else
 *   status bar   what is shown or selected, actions, tile size
 *   details      the panel on the right (views.js: details: "page")
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ChevronsUpDown, LayoutGrid, List, Loader2 } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useOnReconnect } from "../app/connection";
import { layoutStore } from "../workbench/layout";
import { useSlot } from "../workbench/screen-controls";

export function PageFrame({ title, count, tools, scope, status, details, children, bodyRef, wide = true, ...rest }) {
  const titleSlot = useSlot("title");
  const detailsSlot = useSlot("inspector");
  return (
    <AppShell headerActions={tools}>
      {titleSlot ? createPortal(<><h1 className="truncate">{title}</h1>{count ? <span className="kit-count">{count}</span> : null}</>, titleSlot) : null}
      <div className="kit-page" {...rest}>
        {scope ? <div className="kit-scope">{scope}</div> : null}
        <div ref={bodyRef} className="kit-body wb-scroll" data-reading={wide ? undefined : ""}>{children}</div>
        {status ? <footer className="kit-status">{status}</footer> : null}
      </div>
      {details && detailsSlot ? createPortal(<div className="kit-details">{details}</div>, detailsSlot) : null}
    </AppShell>
  );
}
export const Spacer = () => <span className="flex-1" />;
export const showDetails = () => layoutStore.set({ pageDetailsOpen: true });

/** Nothing to show, still loading, or failed: always the same place and words. */
export function PageState({ icon: Icon, title, detail, action, busy = false, ...rest }) {
  return (
    <div className="kit-state" role={busy ? "status" : undefined} {...rest}>
      {busy ? <Loader2 aria-hidden className="animate-spin" /> : Icon ? <Icon aria-hidden /> : null}
      <p className="font-medium text-ink">{title}</p>
      {detail ? <p>{detail}</p> : null}
      {action}
    </div>
  );
}

/** Loads the next page as the end of the list comes near; after a failure it waits to be asked. */
export function MoreItems({ list, error = "Couldn’t load more." }) {
  const end = useRef(null);
  const { more, status, next, items } = list;
  useEffect(() => {
    if (next === null || status !== "ready") return undefined;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && more(), { root: end.current.closest(".wb-scroll"), rootMargin: "800px" });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [more, next, status, items?.length]);
  return (
    <div ref={end} className="kit-more">
      {status === "more" ? <Loader2 aria-label="Loading more" className="size-4 animate-spin" /> : status === "more-error" ? <span role="alert">{error} <button type="button" className="wb-link" onClick={more}>Try again</button></span> : null}
    </div>
  );
}

export const ViewSwitch = ({ value, onChange }) => (
  <div className="wb-segments kit-views" role="group" aria-label="Show as">
    {[["grid", "Grid", LayoutGrid], ["list", "List", List]].map(([id, label, Icon]) => <button key={id} type="button" aria-label={label} title={label} aria-pressed={value === id} onClick={() => onChange(id)}><Icon aria-hidden /></button>)}
  </div>
);
export const SizeSlider = ({ value, onChange, min, max }) => <input type="range" aria-label="Tile size" title="Tile size" className="kit-range" min={min} max={max} step={10} value={value} style={{ "--at": `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} />;

/** A native list of choices: it opens the system's own menu. options: [[value, label]] */
export const Choice = ({ label, value, options, onChange, ...rest }) => (
  <span className="kit-choice" data-on={value ? "" : undefined}>
    <select aria-label={label} title={label} value={value} onChange={(e) => onChange(e.target.value)} {...rest}>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
    <ChevronsUpDown aria-hidden />
  </span>
);

/**
 * Rows and columns. columns: [{ id, label, width?, min?, sort?, cell(item) }]
 * `min` hides a column while the page is narrower than that many pixels (480, 640 or 800).
 */
export function Table({ label, columns, items, collection, sort, onSort, rowProps, headless = false }) {
  const { rootProps, itemProps } = collection;
  return (
    <table className="kit-table" role="grid" aria-multiselectable="true" aria-label={label} {...rootProps}>
      <thead className={headless ? "sr-only" : undefined}>
        <tr>
          {columns.map((c) => (
            <th key={c.id} data-min={c.min} style={{ width: c.width }} aria-sort={sort && c.sort ? (sort.by === c.id ? (sort.down ? "descending" : "ascending") : "none") : undefined}>
              {onSort && c.sort ? <button type="button" onClick={() => onSort({ by: c.id, down: sort.by === c.id ? !sort.down : c.sort === "down" })}>{c.label} {sort.by === c.id ? sort.down ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden /> : null}</button> : <span>{c.label}</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const props = itemProps(item);
          return <tr key={props["data-key"]} {...props} {...rowProps?.(item)}>{columns.map((c) => <td key={c.id} data-min={c.min}>{c.cell(item)}</td>)}</tr>;
        })}
      </tbody>
    </table>
  );
}

/* ---- the details panel */
export function Details({ media, title, subtitle, badge, children, footer }) {
  return (
    <>
      <div className="wb-scroll min-h-0 flex-1 px-4 pb-5 pt-4">
        {media ? <div className="kit-preview">{media}</div> : null}
        <h2 className="break-words text-sm font-semibold text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
        {badge}
        {children}
      </div>
      {footer ? <div className="kit-details-foot">{footer}</div> : null}
    </>
  );
}
export const DetailsEmpty = ({ children }) => <p className="px-4 py-4 text-xs leading-relaxed text-muted">{children}</p>;
export const Section = ({ title, children }) => <section className="mt-5"><h3 className="mb-1.5 text-xs font-medium text-muted">{title}</h3>{children}</section>;
/** rows: [[name, value]]; the ones without a value are left out. */
export const Facts = ({ rows }) => <dl className="kit-facts">{rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

/** A picture that says what it is when it cannot be shown. */
export function Picture({ src, fallback, alt = "", onSize, ...rest }) {
  const [failed, setFailed] = useState(null);
  useOnReconnect(() => setFailed(null));
  if (!src || failed === src) return fallback ?? null;
  return <img src={src} alt={alt} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} onLoad={(e) => onSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)} {...rest} />;
}
