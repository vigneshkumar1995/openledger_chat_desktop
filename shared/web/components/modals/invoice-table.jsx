/**
 * Invoice history — paged table (wide) / card list (narrow).
 * ------------------------------------------------------------------
 * Fed by the array GET /stripe/invoices already returns, so paging is
 * CLIENT-SIDE: the whole history arrives in one request and this only
 * decides which slice to show. Changing page must never refetch.
 *
 * If the API ever grows `?page=` / `?limit=`, `page` below maps straight
 * onto it — the slice is the only thing that would have to move.
 *
 * TWO LAYOUTS, not one table that scrolls. A Stripe invoice id
 * ("in_1U6HOv3Repjrhlpx2ZMqB1C2") is 27 characters and cannot compress,
 * so the five columns need ~590px to render one without truncating.
 *
 * ⚠️ The switch is a CONTAINER query, not a viewport breakpoint, because
 * the two come apart badly here. This table lives inside the settings
 * modal, which is `max-w-4xl` with a sidebar and a `max-w-2xl` content
 * column, so its container measures 574px on a 1440px desktop AND on a
 * 1920px one — measured, not assumed. A `lg:` breakpoint would therefore
 * show the table on every desktop in a box ~16px too narrow for it, and
 * truncate the id in every row: exactly the readability problem the
 * horizontal scrollbar used to hide.
 *
 * So the table appears only where it genuinely fits (container ≥ 560px,
 * with gutters and column shares sized from the measured text widths)
 * and cards render otherwise. Widen the modal and the table comes back
 * on its own. There is deliberately no `overflow-x-auto`: nothing may
 * overflow in the first place.
 */

"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { formatBillingDate } from "@/lib/billing/format";
import { TablePager } from "./table-pager";

/** Invoices per page — "the latest 5" is the first page of this. */
const PAGE_SIZE = 5;

/** "US$20.00 USD" or "₹1829.70 INR" — UPI invoices are rupees. */
function amountLabel(invoice) {
  const code = (invoice.currency || "usd").toLowerCase();
  const amount = invoice.amountPaid ?? "";
  if (code === "inr") return `₹${amount} INR`;
  if (code === "usd") return `US$${amount} USD`;
  return `${amount} ${code.toUpperCase()}`.trim();
}

export function InvoiceTable({ invoices }) {
  const { t } = useTranslation("app");
  const [page, setPage] = useState(1);

  // Newest first. The API documents this order and currently honours it,
  // but sorting here makes "the latest 5" true by construction rather
  // than by trusting the server not to change.
  const sorted = useMemo(
    () =>
      [...invoices].sort(
        (a, b) => new Date(b.invoicedAt || 0) - new Date(a.invoicedAt || 0),
      ),
    [invoices],
  );

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  // DERIVED, not stored: a refetch that returns fewer invoices would
  // otherwise strand the user on a page that no longer exists, showing
  // an empty table with no way back.
  const currentPage = Math.min(page, totalPages);
  const firstIndex = (currentPage - 1) * PAGE_SIZE;
  const pageRows = sorted.slice(firstIndex, firstIndex + PAGE_SIZE);

  const goTo = (next) => setPage(Math.min(Math.max(next, 1), totalPages));

  return (
    <div className="@container min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
      {/* Wide: the full table. */}
      <table className="hidden w-full table-fixed text-left text-xs text-ink @min-[560px]:table">
        <thead className="border-b border-line bg-raised/60 text-[11px] font-semibold tracking-wide text-muted">
          <tr>
            <th className="w-[37%] px-3 py-3.5">{t("settings.table.invoice", "Invoice")}</th>
            <th className="w-[21%] px-3 py-3.5">{t("settings.table.date", "Date")}</th>
            <th className="w-[18%] px-3 py-3.5 text-right">{t("settings.table.amount", "Amount")}</th>
            <th className="w-[10%] px-3 py-3.5 text-right">{t("settings.table.status", "Status")}</th>
            <th className="w-[14%] px-3 py-3.5 text-right">{t("common:actions.download", "Download")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {pageRows.map((inv) => (
            <tr key={inv.id}>
              {/* `truncate` needs the fixed layout above to have
                  something to truncate against; `title` keeps the full
                  id available on hover. */}
              <td className="max-w-0 truncate px-3 py-3.5 font-medium" title={inv.id}>
                {inv.id}
              </td>
              <td className="whitespace-nowrap px-3 py-3.5 text-muted">{formatBillingDate(inv.invoicedAt) || "—"}</td>
              <td className="whitespace-nowrap px-3 py-3.5 text-right">{amountLabel(inv)}</td>
              <td className="px-3 py-3.5 text-right capitalize">{inv.status}</td>
              <td className="px-3 py-3.5 text-right">
                <PdfLink invoice={inv} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Narrow: one card per invoice — no columns, so no overflow. */}
      <ul className="divide-y divide-line @min-[560px]:hidden">
        {pageRows.map((inv) => (
          <li key={inv.id} className="space-y-2 p-4">
            {/* break-all, not truncate: the id is the row's identity, and
                on a phone there is room to wrap it but not to shorten it
                without losing which invoice this is. */}
            <p className="break-all text-xs font-medium text-ink">{inv.id}</p>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <span className="text-muted">{formatBillingDate(inv.invoicedAt) || "—"}</span>
              <span className="font-medium text-ink">{amountLabel(inv)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-full border border-line bg-sunken px-2 py-0.5 text-[10px] font-semibold capitalize text-muted">
                {inv.status}
              </span>
              <PdfLink invoice={inv} />
            </div>
          </li>
        ))}
      </ul>

      <TablePager
        page={currentPage}
        totalPages={totalPages}
        onPage={goTo}
        summary={t("settings.pager.showingRange", "Showing {{from}}–{{to}} of {{total}}", { from: firstIndex + 1, to: firstIndex + pageRows.length, total: sorted.length })}
      />
    </div>
  );
}

/**
 * Stripe's own hosted PDF — nothing is generated or stored here.
 *
 * A plain link, not a fetch through /api/media/download: Stripe serves
 * this URL with Content-Disposition: attachment, and a direct navigation
 * saves it. The proxy exists for FEED media, where fetching cross-origin
 * hits CORS — that does not apply to following a link.
 *
 * No `download` attribute either: it is ignored cross-origin, so adding
 * it would only suggest a guarantee this cannot make.
 */
function PdfLink({ invoice }) {
  if (!invoice.invoicePdf) return <span className="text-muted">—</span>;
  return (
    <a
      href={invoice.invoicePdf}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-semibold text-ink hover:underline"
    >
      {/* eslint-disable-next-line i18n/no-hardcoded-text -- file format name */}
      <Download className="h-3.5 w-3.5" />
      PDF
    </a>
  );
}
