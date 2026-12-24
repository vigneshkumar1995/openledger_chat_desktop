/** Keyboard focus for anything that opens over the window: it moves in, stays in, and goes back. */
import { useEffect, useRef } from "react";

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

export function keepTabInside(event, root) {
  if (event.key !== "Tab") return;
  const all = [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length && el.tabIndex >= 0);
  const edge = event.shiftKey ? all[0] : all.at(-1);
  if (document.activeElement !== edge && !(event.shiftKey && document.activeElement === root)) return;
  event.preventDefault();
  (event.shiftKey ? all.at(-1) : all[0])?.focus();
}

const open = []; // the dialogs on screen, the one in front last

/**
 * @param {(root: HTMLElement) => HTMLElement} [first]  what gets the focus; the dialog itself without it
 * @param {(event) => void} [onKeyDown]  the dialog's own key handler. It also gets keys pressed while nothing
 *   has the focus, which happens when the button just pressed is switched off; Esc must still work then.
 */
export function useDialogFocus(ref, first, onKeyDown) {
  const keys = useRef(null);
  keys.current = onKeyDown;
  useEffect(() => {
    const before = document.activeElement;
    const root = ref.current;
    if (!root.contains(before)) (first?.(root) ?? root).focus();
    const me = {};
    open.push(me);
    const onStray = (e) => {
      if (e.target !== document.body || open.at(-1) !== me) return;
      root.focus();
      keys.current?.(e);
    };
    window.addEventListener("keydown", onStray);
    return () => {
      window.removeEventListener("keydown", onStray);
      open.splice(open.indexOf(me), 1);
      if (before?.isConnected) before.focus?.();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
