"use client";

/**
 * A themed single-choice dropdown: a labelled trigger and a listbox under it
 * (or above it, when there is no room below).
 *
 * It replaces a native <select> where the OS-drawn option list (grey menu,
 * system-blue highlight) clashed with the app's light and dark themes; only
 * the theme tokens are used, so both themes follow the design system.
 *
 * Keyboard: Enter / Space / ↓ / ↑ open it; ↑ ↓ Home End move; Enter or Space
 * picks; Esc closes without leaving the dialog it sits in; Tab closes; typing
 * jumps to the first option that starts with what was typed.
 *
 * Hooks for tests and the harness: the trigger carries `data-testid` and
 * `data-value` (the current value), the list `${testId}-list`, and each
 * option `role="option"` with its own `data-value`.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

const ROW = 36; // h-9
const PAD = 8; // the list's p-1, top and bottom
const MAX = 256; // max-h-64

export function Dropdown({ label, value, options, format = String, onChange, testId }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [up, setUp] = useState(false);
  const wrap = useRef(null);
  const trigger = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: "", at: -Infinity });
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const optionId = (i) => `${id}-option-${i}`;
  const selected = options.findIndex((o) => String(o) === String(value));

  const show = (at) => {
    setActive(at >= 0 ? at : 0);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const choose = (i) => {
    const picked = options[i];
    if (picked === undefined) return;
    close();
    if (String(picked) !== String(value)) onChange(picked);
  };

  // Above or below: whichever has room for the list (below wins a tie).
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const box = trigger.current.getBoundingClientRect();
    const need = Math.min(options.length * ROW + PAD, MAX) + 8;
    const below = window.innerHeight - box.bottom;
    setUp(below < need && box.top > below);
  }, [open, options.length]);

  // Focus the list once it opens, so the keys below reach it.
  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true });
  }, [open]);

  // Keep the highlighted row in view as the keys move it.
  useEffect(() => {
    if (!open || active < 0) return;
    list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  // A click anywhere else closes it. `click`, not `mousedown`, so the click
  // that closed it still lands on what it was aimed at; composedPath, because
  // the row a click picked is already gone by the time it reaches document.
  useEffect(() => {
    if (!open) return;
    const onClick = (e) => {
      if (!e.composedPath().includes(wrap.current)) setOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);

  const onTriggerKey = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      show(selected >= 0 ? selected : e.key === "ArrowUp" ? options.length - 1 : 0);
    }
  };

  const onListKey = (e) => {
    const last = options.length - 1;
    const move = (to) => {
      e.preventDefault();
      setActive(Math.max(0, Math.min(last, to)));
    };
    if (e.key === "ArrowDown") return move(active + 1);
    if (e.key === "ArrowUp") return move(active - 1);
    if (e.key === "Home") return move(0);
    if (e.key === "End") return move(last);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return choose(active);
    }
    if (e.key === "Escape") {
      // Close the list, not the dialog around it (Modal listens on window).
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (e.key === "Tab") return close(false);
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = e.timeStamp;
      const text = (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase();
      typed.current = { text, at: now };
      const hit = options.findIndex((o) => String(format(o)).toLowerCase().startsWith(text));
      if (hit >= 0) setActive(hit);
    }
  };

  if (!options.length) return null;
  return (
    <div ref={wrap} className="flex min-w-0 flex-col gap-1.5">
      <span id={labelId} className="text-xs font-medium text-muted">
        {label}
      </span>
      <div className="relative">
        <button
          ref={trigger}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-labelledby={`${labelId} ${id}-value`}
          onClick={() => (open ? close() : show(selected))}
          onKeyDown={onTriggerKey}
          className={`flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-canvas px-3 text-left text-sm text-ink transition-colors hover:border-line-strong ${open ? "border-line-strong" : "border-line"}`}
          data-testid={testId}
          data-value={value ?? ""}
        >
          <span id={`${id}-value`} className="truncate">
            {selected >= 0 ? format(options[selected]) : ""}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {open ? (
          <ul
            ref={list}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={labelId}
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            onKeyDown={onListKey}
            className={`absolute left-0 right-0 z-50 max-h-64 overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-lg outline-none ${up ? "bottom-full mb-1.5" : "top-full mt-1.5"}`}
            data-testid={`${testId}-list`}
            data-placement={up ? "top" : "bottom"}
          >
            {options.map((o, i) => {
              const isSelected = i === selected;
              return (
                <li
                  key={String(o)}
                  id={optionId(i)}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                  className={`flex h-9 cursor-pointer select-none items-center justify-between gap-2 rounded-lg px-2.5 text-sm text-ink transition-colors ${i === active ? "bg-selected" : ""} ${isSelected ? "font-medium" : ""}`}
                  data-value={String(o)}
                >
                  <span className="truncate">{format(o)}</span>
                  {isSelected ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
