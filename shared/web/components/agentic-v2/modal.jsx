"use client";

/**
 * The v2 dialogs' shell (Share, editors, confirmations): a title, Close, and
 * the app's popup frame (components/ui/dialog-frame.jsx) — centred on desktop
 * and tablet, a bottom sheet on a phone. Esc, the backdrop and the X close it.
 * It keeps its own layer (z-40: the menus and tooltips portalled above it
 * were stacked against that) and its raised card colour.
 */

import { DialogFrame } from "@/components/ui/dialog-frame";

export const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-selected disabled:opacity-50";
export const btnPrimary = "inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50";
export const btnDanger = "inline-flex items-center gap-1.5 rounded-lg border border-danger px-2.5 py-1 text-xs font-medium text-danger transition hover:bg-selected disabled:opacity-50";
export const input = "w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent";

export function Modal({ title, onClose, children, testId, wide = false }) {
  return (
    <DialogFrame title={title} onClose={onClose} testId={testId} size={wide ? "lg" : "md"} layer="z-40" tone="bg-raised">
      {children}
    </DialogFrame>
  );
}
