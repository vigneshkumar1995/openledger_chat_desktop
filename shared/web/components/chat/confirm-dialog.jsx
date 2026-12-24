/**
 * A small "are you sure?" modal for destructive actions.
 * ------------------------------------------------------------------
 * Same shell as the other dialogs in components/modals (portal, dimmed
 * backdrop, click-outside to dismiss) so it does not read as a different
 * kind of surface. Kept separate because it takes no domain knowledge —
 * a caller supplies the words and the action.
 */

"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { SHEET_SCROLL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel: confirmLabelProp,
  cancelLabel: cancelLabelProp,
  onConfirm,
  onCancel,
  // Not every confirmation is destructive — moving history between
  // accounts asks the same question without deleting anything. Defaults
  // to "danger" so every existing caller is untouched.
  tone = "danger",
}) {
  const { t } = useTranslation("chat");
  /* The old defaults ("Delete" / "Cancel"), applied only when omitted. */
  const confirmLabel = confirmLabelProp === undefined ? t("common:actions.delete", "Delete") : confirmLabelProp;
  const cancelLabel = cancelLabelProp === undefined ? t("common:actions.cancel", "Cancel") : cancelLabelProp;
  // A bottom sheet on a phone (components/ui/sheet.jsx): Escape and the
  // scrim slide it down before cancelling.
  const { closing, close: dismiss } = useSheetExit(onCancel);
  // Escape dismisses, like every other dialog here.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm ${sheetOverlay(closing)}`}
      onClick={dismiss}
      role="presentation"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className={`relative flex w-full max-w-sm flex-col rounded-2xl border border-line bg-surface p-6 text-ink shadow-2xl ${sheetPanel(closing)} ${SHEET_SCROLL}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-2 text-lg font-bold text-ink">{title}</h3>
        <p className="mb-6 text-xs leading-relaxed text-muted">{message}</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 cursor-pointer rounded-lg border border-line bg-raised py-2 text-xs font-medium text-ink transition hover:bg-sunken"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            autoFocus
            onClick={onConfirm}
            className={`flex-1 cursor-pointer rounded-lg py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 ${
              tone === "accent" ? "bg-accent" : "bg-danger"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
