"use client";

/**
 * The mobile bottom sheet, shared by every popup in the app.
 * ------------------------------------------------------------------
 * The model picker (components/chat/model-selector.jsx) was the first
 * popup to become a sheet on a phone, and it is the reference: under
 * 520px WIDE it is pinned to the bottom edge, full width, rounded only
 * at the top, slides up on open and down on close, over a 50% black
 * scrim that fades. Everything here copies those values so a dialog, a
 * header menu and the picker read as one kind of surface.
 *
 * ⚠️ EVERY CLASS IS SCOPED TO max-[520px]. Above it nothing here applies
 * and each popup keeps its desktop layout exactly. Do not add an
 * unprefixed class to these constants.
 *
 * ⚠️ 520px, NOT Tailwind's `sm` (640px). It is the picker's breakpoint;
 * a second one would make the picker a sheet while the dialog it opens
 * from is still a centred card, between 521 and 640px.
 *
 * Two shapes use it:
 *  - Centred dialogs (a full-screen overlay holding a panel): add
 *    SHEET_OVERLAY to the overlay and SHEET_PANEL to the panel.
 *  - Menus anchored to a button (absolute, inside the button's wrapper):
 *    add SHEET_ANCHORED to the panel and render <SheetBackdrop> and
 *    <SheetHeader> beside it. Both are hidden above 520px.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export const SHEET_QUERY = "(max-width: 520px)";
/* Must match the .28s in the animations below. */
export const SHEET_MS = 280;

/* ---- Centred dialogs ---------------------------------------------- */

/** The overlay: content to the bottom edge, no gutter, the picker's scrim. */
export const SHEET_OVERLAY =
  "max-[520px]:items-end max-[520px]:justify-center max-[520px]:overflow-hidden max-[520px]:p-0 max-[520px]:bg-black/50 max-[520px]:backdrop-blur-none";

/**
 * The panel. Height follows the content up to 85% of the screen (the
 * picker's height); a panel that is taller scrolls — add SHEET_SCROLL
 * unless it already scrolls inside itself.
 */
export const SHEET_PANEL =
  "max-[520px]:my-0 max-[520px]:w-full max-[520px]:max-w-none max-[520px]:max-h-[85dvh] max-[520px]:rounded-t-2xl max-[520px]:rounded-b-none max-[520px]:border-b-0";

/** For panels with a FIXED height on desktop (settings, API key…): the picker's fixed 85%. */
export const SHEET_TALL = "max-[520px]:h-[85dvh]";

/** For panels that do not already scroll: the sheet caps the height, so it must scroll. */
export const SHEET_SCROLL = "max-[520px]:overflow-y-auto max-[520px]:overscroll-contain";

/*
 * The motion: in on open, out while useSheetExit() reports `closing`.
 *
 * ⚠️ ONE OR THE OTHER, NEVER BOTH. With the entrance left on while the
 * exit is added, the entrance won the cascade (`motion-safe:` stacks one
 * more variant, so it is emitted later) and the sheet never slid out —
 * measured in the browser. The picker swaps them with a ternary for the
 * same reason; use the functions below, which do exactly that.
 */
const OVERLAY_IN = "motion-safe:max-[520px]:animate-[picker-fade_.28s_ease-out]";
const OVERLAY_OUT = "max-[520px]:animate-[picker-fade-out_.28s_ease-in_forwards]";
const PANEL_IN = "motion-safe:max-[520px]:animate-[picker-sheet-up_.28s_cubic-bezier(.32,.72,0,1)]";
const PANEL_OUT =
  "max-[520px]:animate-[picker-sheet-down_.28s_cubic-bezier(.4,0,1,1)_forwards] max-[520px]:pointer-events-none";

/** Overlay classes for a centred dialog, with the right motion for its state. */
export const sheetOverlay = (closing = false) => `${SHEET_OVERLAY} ${closing ? OVERLAY_OUT : OVERLAY_IN}`;
/** Panel classes for a centred dialog, with the right motion for its state. */
export const sheetPanel = (closing = false) => `${SHEET_PANEL} ${closing ? PANEL_OUT : PANEL_IN}`;

/* ---- Menus anchored to a button ----------------------------------- */

/**
 * Lifts an absolutely-positioned menu out to the bottom of the screen.
 *
 * ⚠️ `fixed`, NOT A PORTAL. The owners close on a press outside their
 * wrapper (`ref.contains(target)`); a portal would put the sheet outside
 * that wrapper and every press inside it would close it on mousedown,
 * before the click landed. Kept in the wrapper, the backdrop and the
 * sheet both count as "inside", and the backdrop closes it on click.
 */
export const SHEET_ANCHORED = [
  "max-[520px]:fixed max-[520px]:inset-x-0 max-[520px]:bottom-0 max-[520px]:top-auto max-[520px]:left-0 max-[520px]:right-0",
  "max-[520px]:z-[301] max-[520px]:m-0 max-[520px]:w-full max-[520px]:max-w-none max-[520px]:max-h-[85dvh]",
  "max-[520px]:overflow-y-auto max-[520px]:overscroll-contain max-[520px]:px-3 max-[520px]:pb-4",
  "max-[520px]:rounded-t-2xl max-[520px]:rounded-b-none max-[520px]:border-b-0 max-[520px]:bg-surface max-[520px]:shadow-2xl",
].join(" ");

/** Classes for a menu's sheet, with the right motion for its state. */
export const sheetAnchored = (closing = false) => `${SHEET_ANCHORED} ${closing ? PANEL_OUT : PANEL_IN}`;

/* ---- Type-ahead menus docked above a text box --------------------- */

/**
 * The phone shape for a menu you FILTER BY TYPING — the composer's `/`
 * prompt library and `@` image picker (owner decision 2026-12-11).
 *
 * ⚠️ DOCKED ABOVE THE BOX, NOT PINNED TO THE SCREEN BOTTOM, AND NO
 * SCRIM. The keyboard stays open while these are in use: a `fixed
 * bottom-0` sheet sits behind the iPhone keyboard (it overlays the
 * layout viewport rather than shrinking it), and a scrim would hide the
 * text being typed. So it keeps the menu's `absolute bottom-full`
 * anchor and only takes the box's full width, a sheet's rounded top and
 * a sheet's padding. Pair it with <SheetHeader keepFocus> for the X.
 *
 * ⚠️ IT IS A FLEX COLUMN SIZED BY useDockedSheetFit, NOT BY A FIXED
 * HEIGHT. On an empty chat the box sits mid-screen, so the room above it
 * depends on the phone and on the keyboard; a fixed list height ran the
 * sheet's top under the page header (tabs hidden, title bar over the
 * first rows — measured at 390×844). The hook caps the panel to the room
 * actually free; give the scrolling list SHEET_DOCKED_LIST so it is the
 * part that shrinks.
 */
export const SHEET_DOCKED = [
  "max-[520px]:flex max-[520px]:flex-col max-[520px]:overflow-hidden",
  "max-[520px]:left-0 max-[520px]:right-0 max-[520px]:w-auto max-[520px]:max-w-none",
  "max-[520px]:rounded-t-2xl max-[520px]:rounded-b-xl max-[520px]:bg-surface max-[520px]:px-3 max-[520px]:pb-3 max-[520px]:pt-2 max-[520px]:shadow-2xl",
].join(" ");

/** The docked sheet's scrolling list: shrinks to fit, never collapses to 0. */
export const SHEET_DOCKED_LIST = "max-[520px]:min-h-0 max-[520px]:flex-[0_1_auto] max-[520px]:max-h-[38dvh]";

/** The scrim behind an anchored menu's sheet. Renders nothing above 520px. */
export function SheetBackdrop({ onClose, closing = false }) {
  return (
    <div
      aria-hidden
      data-sheet-backdrop
      onClick={onClose}
      className={`fixed inset-0 z-[300] hidden bg-black/50 max-[520px]:block ${closing ? OVERLAY_OUT : OVERLAY_IN}`}
    />
  );
}

/**
 * The sheet's title bar and close button, for menus that have neither on
 * desktop: a phone needs a way out that is not "tap the dimmed page".
 * Without a title (a menu that already shows its own) it is the picker's
 * bar — the X alone, at the right. Hidden above 520px.
 */
export function SheetHeader({ title = null, onClose, closeLabel = "Close", keepFocus = false }) {
  return (
    <div className="sticky top-0 z-10 -mx-3 mb-1 hidden items-center justify-between gap-3 bg-surface px-4 pb-1 pt-1 max-[520px]:flex" data-sheet-header>
      <p className="min-w-0 truncate text-[15px] font-medium text-ink">{title}</p>
      <button
        type="button"
        onClick={onClose}
        /* keepFocus: a type-ahead menu closes when its text box blurs, so
           the X must not take focus on press (SHEET_DOCKED). */
        onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
        aria-label={closeLabel}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink"
      >
        <X className="h-4.5 w-4.5" aria-hidden />
      </button>
    </div>
  );
}

/* ---- The exit animation -------------------------------------------- */

const matches = (query) =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;

/** The nearest ancestor that clips (a scroll box), or null for the page. */
function clippingAncestor(el) {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/**
 * Caps a SHEET_DOCKED panel to the room free above its anchor, on a phone.
 *
 * Top bound: the clipping scroll box the composer lives in (below the
 * page header), or the visual viewport's top when the keyboard has
 * scrolled it. Re-measured on every render (the query changes the list)
 * and whenever the visual viewport moves or resizes (keyboard, rotate).
 * Above 520px it clears itself and the desktop popover is untouched.
 */
export function useDockedSheetFit(ref) {
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (!matches(SHEET_QUERY)) {
      el.style.maxHeight = "";
      return;
    }
    const anchor = el.offsetParent || el.parentElement;
    if (!anchor) return;
    const gap = 8; // the panel's mb-2, plus the same breathing room at the top
    const bottom = anchor.getBoundingClientRect().top - gap;
    const clip = clippingAncestor(anchor);
    const vvTop = window.visualViewport ? window.visualViewport.offsetTop : 0;
    const top = Math.max(vvTop, clip ? clip.getBoundingClientRect().top : 0) + gap;
    el.style.maxHeight = `${Math.max(140, Math.floor(bottom - top))}px`;
  }, [ref]);

  useLayoutEffect(() => {
    fit();
  });

  useEffect(() => {
    const vv = window.visualViewport;
    window.addEventListener("resize", fit);
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("resize", fit);
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
    };
  }, [fit]);
}

/**
 * Delays `onClose` until the sheet has slid down, when it is a sheet.
 *
 * Above 520px, and for anyone who asked for less motion, it closes at
 * once: a centred dialog never slid in, so it must not slide out. The
 * same instant path covers environments with no matchMedia (tests).
 *
 * ⚠️ `closing` RESETS AFTER THE CLOSE. A menu's owner stays mounted
 * while its sheet comes and goes; left set, the next open would start
 * already sliding away.
 */
export function useSheetExit(onClose) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const timer = useRef(null);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  });

  const close = useCallback(() => {
    if (closingRef.current) return; // a second tap or Escape must not re-arm it
    if (!matches(SHEET_QUERY) || matches("(prefers-reduced-motion: reduce)")) {
      latest.current?.();
      return;
    }
    closingRef.current = true;
    setClosing(true);
    timer.current = setTimeout(() => {
      closingRef.current = false;
      setClosing(false);
      latest.current?.();
    }, SHEET_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  return { closing, close };
}
