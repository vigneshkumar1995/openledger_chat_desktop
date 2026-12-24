/**
 * Settings → Credits History.
 * ------------------------------------------------------------------
 * The ledger, and nothing above it — see SHOW_SUMMARY_CARDS below for
 * why the two summary cards are currently switched off.
 *
 * ⚠️ EVERY PAGE CHANGE IS A REQUEST. GET /users/credits/history is
 * server-paged, so this holds the CURRENT page only and refetches —
 * the opposite of Usage's invoice table, which receives the whole
 * array and slices it. The pager row is shared; the fetching is not.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Coins } from "lucide-react";
import {
  CREDITS_PAGE_SIZE,
  creditsErrorMessage,
  getCreditsHistory,
} from "@/lib/billing/credits";
import { CreditsTable } from "./credits-table";
import { CenteredPanel, PageHeader, StatCard } from "./settings-ui";

/**
 * ⚠️ OFF UNTIL THE BACKEND SENDS THE NUMBERS. GET /users/credits/history
 * reports no balance and no lifetime spend — only the ledger rows — so
 * both cards rendered "—" against real data, which looks like a bug
 * rather than a gap. The card markup and the adapter's totalCredits /
 * usedCredits stay in place: flip this to true the day the payload
 * carries total_credits / used_credits, and nothing else has to change.
 */
const SHOW_SUMMARY_CARDS = false;

function creditLabel(value) {
  if (value === null || value === undefined) return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

export function CreditsTab() {
  const { t } = useTranslation("app");
  const [page, setPage] = useState(1);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);
  /**
   * ⚠️ TWO LOADING FLAGS, NOT ONE. The first load has nothing to show
   * and gets a spinner; a page change already has a table on screen and
   * only dims it. Collapsing them would blank the ledger on every
   * Next click, which reads as data loss rather than paging.
   */
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const seenRef = useRef(false);

  const load = useCallback((nextPage, { first }) => {
    const controller = new AbortController();
    if (first) setLoading(true);
    else setBusy(true);
    setError(null);

    getCreditsHistory({ page: nextPage, limit: CREDITS_PAGE_SIZE, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setHistory(data);
        seenRef.current = true;
        /**
         * The server is the authority on how many pages exist: asking
         * for page 9 of a 3-page ledger must leave the UI on what came
         * back, not on the number that was requested.
         */
        if (data.page !== nextPage) setPage(data.page);
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === "CanceledError") return;
        setError(creditsErrorMessage(err));
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setBusy(false);
      });

    return () => controller.abort();
  }, []);

  useEffect(() => load(page, { first: !seenRef.current }), [page, load]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pb-10">
      <PageHeader title={t("settings.nav.credits", "Credits History")} />

      {SHOW_SUMMARY_CARDS ? (
        <div className="grid grid-cols-2 gap-3">
          <StatCard
            label={t("settings.credits.total", "Total credits")}
            value={loading ? "…" : creditLabel(history?.totalCredits)}
            hint={t("settings.credits.totalHint", "Available to spend")}
          />
          <StatCard
            label={t("settings.credits.used", "Used credits")}
            value={loading ? "…" : creditLabel(history?.usedCredits)}
            hint={t("settings.credits.usedHint", "Consumed so far")}
          />
        </div>
      ) : null}

      {loading ? (
        <CenteredPanel>
          <Loader2 className="h-5 w-5 animate-spin text-muted" aria-hidden />
          <p className="mt-3 text-sm text-muted">{t("settings.credits.loading", "Loading your credit history…")}</p>
        </CenteredPanel>
      ) : error ? (
        /* ⚠️ SAYS WHAT WENT WRONG AND OFFERS THE RETRY. A bare empty
           table would be indistinguishable from an account that has
           never spent a credit. */
        <CenteredPanel>
          <p className="text-sm text-ink">{error}</p>
          <button
            type="button"
            onClick={() => load(page, { first: true })}
            className="mt-4 rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-ink transition hover:bg-sunken"
          >
            {t("settings.credits.tryAgain", "Try again")}
          </button>
        </CenteredPanel>
      ) : !history || history.items.length === 0 ? (
        <CenteredPanel>
          <Coins className="h-5 w-5 text-muted" aria-hidden />
          <p className="mt-3 text-sm text-ink">{t("settings.credits.empty.title", "No credit activity yet")}</p>
          <p className="mt-1 text-[13px] text-muted">
            {t("settings.credits.empty.detail", "Transactions appear here once you earn or spend credits.")}
          </p>
        </CenteredPanel>
      ) : (
        <CreditsTable history={history} busy={busy} onPage={setPage} />
      )}
    </div>
  );
}
