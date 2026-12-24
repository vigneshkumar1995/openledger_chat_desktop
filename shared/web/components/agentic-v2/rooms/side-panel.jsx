"use client";

/**
 * The room's side panels (thread, members, board): a column beside the
 * messages from `md` up, a bottom sheet on a phone (plan §3.7 mobile web).
 * Esc closes; focus moves into the panel when it opens and back to where
 * it was when it closes.
 */

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function SidePanel({ title, onClose, children, testId, wide = false }) {
  const { t } = useTranslation("agents");
  const ref = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before && typeof before.focus === "function" && document.contains(before)) before.focus();
    };
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={onClose} aria-hidden />
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-label={title}
        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col rounded-t-2xl border border-line bg-raised shadow-xl outline-none md:static md:z-auto md:max-h-none md:w-[22rem] md:shrink-0 md:rounded-none md:border-y-0 md:border-r-0 md:shadow-none ${wide ? "lg:w-[34rem]" : ""}`}
        data-testid={testId}
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="truncate font-display text-base font-medium text-ink">{title}</h2>
          <button type="button" aria-label={t("common:actions.close", "Close")} onClick={onClose} className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-selected hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
      </aside>
    </>
  );
}
