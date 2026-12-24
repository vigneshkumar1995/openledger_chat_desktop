"use client";

/**
 * The small menus under an answer (Regenerate, Rewrite, Create).
 *
 * Replaces the browser's own <select>, whose OS-drawn list did not match
 * the app and showed its placeholder ("Another model") as a choice.
 *
 * - Opens below its button, or above when the thread viewport has no room
 *   below (the last answer sits right above the composer), and shifts left
 *   when it would run off the right edge of the screen (a phone).
 * - Closes on Escape (focus returns to the button), on Tab, on a choice,
 *   and on a click outside. The outside check is a CLICK on the document,
 *   not mousedown: closing on mousedown unmounts the menu before the click
 *   lands, which ate clicks elsewhere in this app.
 * - Arrow keys, Home and End move between items.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/** Room a menu needs below its button before it opens upward instead. */
const MENU_ROOM_PX = 320;
/** The menu's width (w-60) and the gap it keeps from the screen's edges. */
const MENU_WIDTH_PX = 240;
const EDGE_PX = 8;

/**
 * How far to shift a menu that starts at the button's left edge so it stays
 * on screen: negative when it would run past the right edge (a phone), and
 * never so far that it runs past the left edge.
 */
export function menuShift(buttonLeft, viewportWidth, width = MENU_WIDTH_PX) {
  const w = Math.min(width, viewportWidth - 2 * EDGE_PX);
  const overflow = buttonLeft + w - (viewportWidth - EDGE_PX);
  if (overflow <= 0) return 0;
  return -Math.min(overflow, Math.max(0, buttonLeft - EDGE_PX));
}

const MenuContext = createContext({ close: () => {} });

export function FooterMenu({ icon: Icon, label, testId, children, align = "left" }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [shift, setShift] = useState(0);
  const wrap = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    /* The click's PATH, not `contains(target)`: an item that swaps the
       menu's content (Translate → languages) is already detached when its
       click reaches the document, and contains() would call it outside. */
    const onClick = (e) => {
      const inside = wrap.current && (e.composedPath?.() || []).includes(wrap.current);
      if (!inside) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  useEffect(() => {
    if (open) focusItem(menu.current, 0);
  }, [open]);

  function toggle() {
    if (!open && trigger.current) {
      const r = trigger.current.getBoundingClientRect();
      const box = trigger.current.closest('[data-testid="thread-viewport"]')?.getBoundingClientRect();
      const below = (box ? box.bottom : window.innerHeight) - r.bottom;
      const above = r.top - (box ? box.top : 0);
      setUp(below < MENU_ROOM_PX && above > below);
      setShift(align === "left" ? menuShift(r.left, window.innerWidth) : 0);
    }
    setOpen((v) => !v);
  }

  function onMenuKey(e) {
    const items = menuItems(menu.current);
    const at = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(at + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(at - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={wrap} className="relative" data-testid={testId}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={toggle}
        className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-muted transition-colors hover:bg-selected hover:text-ink ${open ? "bg-selected text-ink" : ""}`}
      >
        <Icon className="h-4 w-4" aria-hidden />
        <span className="hidden text-xs sm:inline">{label}</span>
        <ChevronDown className="h-3 w-3" aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          style={shift ? { left: shift } : undefined}
          className={`absolute ${up ? "bottom-full mb-1" : "top-full mt-1"} ${align === "right" ? "right-0" : "left-0"} z-30 max-h-80 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-line bg-raised p-1 text-left shadow-lg`}
        >
          <MenuContext.Provider value={{ close, menu }}>{children}</MenuContext.Provider>
        </div>
      ) : null}
    </div>
  );
}

function menuItems(menuEl) {
  return menuEl ? [...menuEl.querySelectorAll('[role="menuitem"]:not([disabled])')] : [];
}

function focusItem(menuEl, i) {
  menuItems(menuEl)[i]?.focus();
}

/**
 * One choice. `keepOpen` is for an item that changes what the menu shows
 * (Translate → the language list) instead of doing something.
 */
export function MenuItem({ icon: Icon, children, onSelect, keepOpen = false, trailing = null, testId }) {
  const { close } = useContext(MenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      data-testid={testId}
      onClick={() => {
        if (!keepOpen) close(false);
        onSelect?.();
      }}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-ink outline-none hover:bg-selected focus-visible:bg-selected"
    >
      {Icon ? <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden /> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

/** A small heading inside a menu. */
export function MenuLabel({ children }) {
  return <p className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-faint">{children}</p>;
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-line" />;
}

/** Moves focus to the first item after the menu's content was swapped. */
export function useFocusFirstItem(dep) {
  const { menu } = useContext(MenuContext);
  useEffect(() => {
    focusItem(menu?.current, 0);
  }, [menu, dep]);
}
