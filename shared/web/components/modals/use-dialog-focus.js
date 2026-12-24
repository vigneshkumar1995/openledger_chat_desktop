"use client";

/**
 * Focus for a modal dialog (WAI-ARIA dialog pattern): on open, focus moves
 * into `ref` (its first focusable element, or the dialog itself); Tab and
 * Shift+Tab cycle inside it; on close, focus goes back to whatever had it
 * before. A second modal opened on top (another `aria-modal` element) keeps
 * its own Tab order: this one stands aside while focus is in there.
 */

import { useEffect } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.getAttribute("aria-hidden") !== "true");

/** Focus is in a different modal (one opened on top of this one). */
function inOtherModal(el, root) {
  const modal = el?.closest?.("[aria-modal='true']");
  return Boolean(modal && modal !== root && !root.contains(modal));
}

/**
 * @param {import("react").RefObject<HTMLElement>} ref the dialog element
 * @param {boolean} open
 */
export function useDialogFocus(ref, open) {
  useEffect(() => {
    if (!open || typeof document === "undefined") return undefined;
    const opener = document.activeElement;
    const root = ref.current;
    if (root && !root.contains(document.activeElement)) (focusables(root)[0] || root).focus();

    const onKeyDown = (e) => {
      const box = ref.current;
      if (e.key !== "Tab" || !box) return;
      const active = document.activeElement;
      if (inOtherModal(active, box)) return;
      const list = focusables(box);
      if (!list.length) {
        e.preventDefault();
        box.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const outside = !box.contains(active);
      if (e.shiftKey && (outside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (outside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open, ref]);
}
