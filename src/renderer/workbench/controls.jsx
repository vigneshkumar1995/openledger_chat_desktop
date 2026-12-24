/** Small pieces every part of the frame shares. */
import { Search } from "lucide-react";
import { commandById, keysLabel } from "../../common/commands.js";

export const mac = window.heyopen.platform === "darwin";
export const keysOf = (id) => keysLabel(commandById(id).keys, mac);
export const tip = (id) => (keysOf(id) ? `${commandById(id).label} (${keysOf(id)})` : commandById(id).label);

export const IconButton = ({ label, children, className = "", ...rest }) => (
  <button type="button" aria-label={label} title={rest.title ?? label} className={`wb-icon ${className}`} {...rest}>{children}</button>
);

export function SearchBox({ value, onChange, placeholder, onDown, page = false, className = "", ...rest }) {
  return (
    <label className={`wb-searchbox ${className}`}>
      <Search aria-hidden />
      <input
        type="search"
        data-page-search={page || undefined}
        data-pane-filter={page ? undefined : ""}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            onDown?.();
          } else if (e.key === "Escape" && value) {
            e.stopPropagation();
            onChange("");
          }
        }}
        {...rest}
      />
      {page && !value ? <kbd>{keysOf("focus.search")}</kbd> : null}
    </label>
  );
}

/** Tabs under a page title. Left and right move between them. */
export function Tabs({ label, tabs, value, onChange }) {
  const onKeyDown = (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (tabs.findIndex(([id]) => id === value) + by + tabs.length) % tabs.length;
    onChange(tabs[next][0]);
    e.currentTarget.children[next].focus();
  };
  return (
    <div role="tablist" aria-label={label} className="wb-tabs" onKeyDown={onKeyDown}>
      {tabs.map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>{text}</button>)}
    </div>
  );
}

/** A page with a title: the same column, title line and spacing for every one. */
export function Page({ title, actions, toolbar, children, ...rest }) {
  return (
    <div className="wb-scroll h-full" {...rest}>
      <div className="wb-page">
        <header className="wb-page-head"><h1>{title}</h1>{actions}</header>
        {toolbar ? <div className="wb-page-bar">{toolbar}</div> : null}
        {children}
      </div>
    </div>
  );
}
