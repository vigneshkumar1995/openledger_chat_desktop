/**
 * The frame of a dialog over the current screen: title, close button, Esc,
 * a click outside, and keyboard focus that stays inside.
 *
 * Not a <dialog>: a browser dialog sits above everything on the page, and the
 * shared bodies open their own dialogs (checkout, delete account, cancel plan)
 * at document level, which would then be hidden behind this one.
 */
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { IconButton } from "./controls";
import { closeOverlay } from "./overlay-state";

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

export function Overlay({ title, children, ...rest }) {
  const root = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    (root.current.querySelector("input") ?? root.current).focus();
    return () => before?.isConnected && before.focus?.();
  }, []);

  const onKeyDown = (e) => {
    /* React also delivers keys pressed in dialogs opened from here; those are not ours. */
    if (!root.current.contains(e.target) || e.defaultPrevented) return;
    if (e.key === "Escape" && document.querySelectorAll("[aria-modal='true']").length === 1) closeOverlay();
    if (e.key !== "Tab") return;
    const all = [...root.current.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length && el.tabIndex >= 0);
    const edge = e.shiftKey ? all[0] : all.at(-1);
    if (document.activeElement !== edge && !(e.shiftKey && document.activeElement === root.current)) return;
    e.preventDefault();
    (e.shiftKey ? all.at(-1) : all[0])?.focus();
  };
  return (
    <div className="wb-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeOverlay()}>
      <div ref={root} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="wb-sheet" onKeyDown={onKeyDown} {...rest}>
        <header>
          <h1>{title}</h1>
          <IconButton label={`Close ${title.toLowerCase()}`} title="Close (Esc)" onClick={closeOverlay}><X /></IconButton>
        </header>
        <div className="flex min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
