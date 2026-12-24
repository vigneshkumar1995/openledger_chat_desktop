/**
 * The pager row shared by the settings tables.
 * ------------------------------------------------------------------
 * Extracted from invoice-table.jsx so the credits table does not grow a
 * second one that drifts from it. It is PRESENTATION ONLY: it knows the
 * current page, the page count and how to ask for another. Where the
 * rows come from is the caller's business — invoices slice an array
 * they already hold, credits fetch the page from the server.
 *
 * ⚠️ CONTAINER QUERIES, NOT VIEWPORT ONES. The caller provides the
 * `@container`; this stacks below ~420px of ACTUAL BOX width, which is
 * the only width that matters inside the settings modal. See the note
 * at the top of invoice-table.jsx for why the viewport is the wrong
 * thing to measure here.
 */

"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

export function PageButton({ onClick, disabled, label, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:bg-sunken disabled:cursor-default disabled:opacity-40 disabled:hover:bg-surface"
    >
      {children}
    </button>
  );
}

/**
 * @param {object} props
 * @param {number} props.page            current page, 1-based
 * @param {number} props.totalPages
 * @param {(next:number)=>void} props.onPage
 * @param {string} [props.summary]       "Showing 1–5 of 12", when known
 * @param {boolean} [props.busy]         disables both buttons mid-fetch
 */
export function TablePager({ page, totalPages, onPage, summary, busy }) {
  /* One page needs no controls — an account with three rows should not
     grow a pager that can never move. */
  const { t } = useTranslation("app");
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-col gap-2.5 border-t border-line bg-raised/40 px-4 py-3 @min-[420px]:flex-row @min-[420px]:items-center @min-[420px]:justify-between">
      <p className="text-[11px] text-muted">{summary}</p>
      <div className="flex items-center justify-between gap-2 @min-[420px]:justify-end">
        <PageButton
          onClick={() => onPage(page - 1)}
          disabled={busy || page <= 1}
          label={t("settings.pager.previous", "Previous page")}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>{t("settings.pager.previousShort", "Previous")}</span>
        </PageButton>
        <span className="text-[11px] font-medium text-muted" aria-live="polite">
          {t("settings.pager.pageOf", "Page {{page}} of {{total}}", { page, total: totalPages })}
        </span>
        <PageButton
          onClick={() => onPage(page + 1)}
          disabled={busy || page >= totalPages}
          label={t("settings.pager.next", "Next page")}
        >
          <span>{t("common:actions.next", "Next")}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </PageButton>
      </div>
    </div>
  );
}
