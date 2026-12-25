/**
 * The frame of a dialog over the current screen: title, close button, Esc,
 * a click outside, and keyboard focus that stays inside.
 *
 * Not a <dialog>: a browser dialog sits above everything on the page, and the
 * shared bodies open their own dialogs (checkout, delete account, cancel plan)
 * at document level, which would then be hidden behind this one.
 */
import { useRef } from "react";
import { X } from "lucide-react";
import { keepTabInside, useDialogFocus } from "../kit/dialog-focus";
import { ConnectionStatus } from "./connection-status";
import { IconButton } from "./controls";
import { closeOverlay } from "./overlay-state";

export function Overlay({ title, children, ...rest }) {
  const root = useRef(null);

  const onKeyDown = (e) => {
    /* React also delivers keys pressed in dialogs opened from here; those are not ours. */
    if (e.defaultPrevented || !(root.current.contains(e.target) || e.target === document.body)) return;
    if (e.key === "Escape" && document.querySelectorAll("[aria-modal='true']").length === 1) closeOverlay();
    keepTabInside(e, root.current);
  };
  useDialogFocus(root, (el) => el.querySelector("input"), onKeyDown);
  return (
    <div className="wb-overlay" onMouseDown={(e) => e.target === e.currentTarget && closeOverlay()}>
      <div ref={root} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="wb-sheet" onKeyDown={onKeyDown} {...rest}>
        <header>
          <h1>{title}</h1>
          <ConnectionStatus />
          <IconButton label={`Close ${title.toLowerCase()}`} title="Close (Esc)" onClick={closeOverlay}><X /></IconButton>
        </header>
        <div className="flex min-h-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
