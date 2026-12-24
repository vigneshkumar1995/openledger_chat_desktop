/**
 * The frame of every dialog the shared screens open: a compact window with a
 * title line, closed by Esc, its button or a click beside it. Focus moves in,
 * stays in and goes back. The names below are the web module's own.
 */
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { keepTabInside, useDialogFocus } from "@desktop/kit/dialog-focus";

export const DIALOG_SIZES = Object.freeze({ sm: "max-w-[380px]", md: "max-w-[480px]", lg: "max-w-[720px]" });
export const dialogOverlay = (layer = "z-[400]") => `kit-dialog-back ${layer}`;
export const dialogPanel = (size = "md") => `kit-dialog wb-scroll ${DIALOG_SIZES[size] ?? DIALOG_SIZES.md}`;
/* Buttons sit at the bottom right in their own width, not as two halves of the dialog. */
export const DIALOG_ACTIONS = "flex w-full justify-end gap-2";
const BUTTON = "wb-button inline-flex items-center justify-center gap-1.5 min-w-[88px]";
export const DIALOG_BTN_SECONDARY = BUTTON;
export const DIALOG_BTN_PRIMARY = `${BUTTON} wb-primary`;
export const SHEET_PIN_WRAP = "";
export const SHEET_PIN_PANEL = "";
export const SHEET_PIN_GRID = "";

export function DialogFrame({ title, onClose, children, size = "md", testId, layer = "z-[400]" }) {
  const { t } = useTranslation("common");
  const panel = useRef(null);
  const latest = useRef(onClose);
  latest.current = onClose;
  useDialogFocus(panel, (el) => el.querySelector("[data-dialog-body] :is(input:not([type=file]), textarea, select):not(:disabled)"));
  /* On the window, so Esc works even when nothing in the dialog has the focus. */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      /* With one dialog over another, Esc closes the upper one. */
      const all = document.querySelectorAll("[data-dialog-frame]");
      if (all[all.length - 1]?.contains(panel.current)) latest.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className={dialogOverlay(layer)} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()} data-testid={testId} data-dialog-frame="">
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={dialogPanel(size)} onKeyDown={(e) => keepTabInside(e, panel.current)}>
        <header>
          <h2>{title}</h2>
          <button type="button" aria-label={t("actions.close", "Close")} title={`${t("actions.close", "Close")} (Esc)`} onClick={() => onClose?.()} className="wb-icon"><X aria-hidden /></button>
        </header>
        <div data-dialog-body="">{children}</div>
      </div>
    </div>
  );
}
