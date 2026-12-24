/**
 * Credit history — paged table (wide) / card list (narrow).
 * ------------------------------------------------------------------
 * The layout contract is invoice-table.jsx's, deliberately: a CONTAINER
 * query at 560px, a table where it genuinely fits and cards otherwise,
 * and no `overflow-x-auto` because nothing may overflow in the first
 * place. See the note at the top of that file for why the viewport is
 * the wrong thing to measure inside the settings modal.
 *
 * The columns are the payload's own fields — Date, Type and Credits map
 * to created_at, reference_type and credits. There is deliberately no
 * Description column: the API sends no such field, and a column that is
 * `—` in every row is a column that costs width and says nothing.
 *
 * ⚠️ THE BALANCES ARE STILL READ, THEY ARE JUST NOT SHOWN. Status and
 * Balance were removed on request, but signedAmount() in
 * lib/billing/credits.js derives the +/- on the Credits column from
 * closing_balance - opening_balance. Dropping those fields from the
 * adapter to match the markup would make every spend render as a
 * grant.
 *
 * ⚠️ THE PAGING IS SERVER-SIDE, WHICH IS THE OPPOSITE OF INVOICES.
 * There is no array to slice here: the parent asks the API for a page
 * and hands it down. So this component holds no rows of its own and
 * does not sort — the order is the server's, and re-sorting one page of
 * a ledger would put rows in an order that is true of the page but not
 * of the history.
 */

"use client";

import { useTranslation } from "react-i18next";
import { formatBillingDate } from "@/lib/billing/format";
import { TablePager } from "./table-pager";
import { tableHeadRow, tableRow, td, th } from "./settings-ui";

/** 5,979.5 — grouped, and never in exponent form. */
function creditNumber(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

/**
 * Credits, signed. `+20` reads as a grant, `-4.5` as spend.
 *
 * The sign is decided in lib/billing/credits.js from the balance delta,
 * not taken from `credits` — see the note on signedAmount there.
 */
function amountLabel(amount) {
  const body = creditNumber(amount === null ? null : Math.abs(Number(amount)));
  if (body === null) return "—";
  const n = Number(amount);
  if (n > 0) return `+${body}`;
  if (n < 0) return `-${body}`;
  return body;
}

/** Grants green, spend and zero neutral — the sign is the meaning. */
function amountTone(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n === 0) return "text-ink";
  return n > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-ink";
}

export function CreditsTable({ history, busy, onPage }) {
  const { t } = useTranslation("app");
  const { items, page, totalPages, total, limit } = history;

  /* Only claimable when the server told us the total; otherwise the
     pager shows pages without inventing a row count. */
  const summary =
    total !== null && total !== undefined
      ? t("settings.pager.showingRange", "Showing {{from}}–{{to}} of {{total}}", { from: (page - 1) * limit + 1, to: (page - 1) * limit + items.length, total })
      : t("settings.pager.showingOnPage", "Showing {{count}} on page {{page}}", { count: items.length, page });

  return (
    <div className="@container min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
      <table className="hidden w-full table-fixed text-left text-xs text-ink @min-[560px]:table">
        <thead>
          <tr className={tableHeadRow}>
            <th scope="col" className={`w-[40%] ${th}`}>{t("settings.table.date", "Date")}</th>
            <th scope="col" className={`w-[32%] ${th}`}>{t("settings.table.type", "Type")}</th>
            <th scope="col" className={`w-[28%] ${th} text-right`}>{t("settings.usage.byModel.colCredits", "Credits")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id} className={`${tableRow} ${busy ? "opacity-50" : ""}`}>
              <td className={`whitespace-nowrap ${td} text-muted`}>
                {formatBillingDate(row.createdAt) || "—"}
              </td>
              {/* truncate needs the fixed layout to measure against;
                  title keeps the full text reachable on hover. */}
              <td className={`max-w-0 truncate ${td} font-medium`} title={row.type || undefined}>
                {row.type || "—"}
              </td>
              <td className={`whitespace-nowrap ${td} text-right font-medium tabular-nums ${amountTone(row.amount)}`}>
                {amountLabel(row.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Narrow: one card per row — no columns, so no overflow. */}
      <ul className="divide-y divide-line @min-[560px]:hidden">
        {items.map((row) => (
          <li key={row.id} className={`space-y-2 p-4 ${busy ? "opacity-50" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 break-words text-xs font-medium text-ink">{row.type || "—"}</p>
              <span className={`shrink-0 text-xs font-semibold tabular-nums ${amountTone(row.amount)}`}>
                {amountLabel(row.amount)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="text-muted">{formatBillingDate(row.createdAt) || "—"}</span>
            </div>
          </li>
        ))}
      </ul>

      <TablePager
        page={page}
        totalPages={totalPages}
        onPage={onPage}
        summary={summary}
        busy={busy}
      />
    </div>
  );
}
