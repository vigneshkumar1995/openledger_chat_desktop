/**
 * Shared billing formatters.
 * ------------------------------------------------------------------
 * Lifted out of components/modals/billing-tab.jsx so the invoice table
 * can use the same definition. Keeping it here rather than exporting it
 * from a component module avoids an import cycle: billing-tab imports
 * the table, so the table must not import back.
 */

import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

/**
 * "17 September 2026" — the API sends ISO timestamps.
 *
 * In the reader's chosen language (intlLocale()), not a hardcoded one,
 * so the date reads in the same language as the page around it.
 *
 * @param {string|null|undefined} iso
 * @returns {string|null} null when there is no date, so callers can
 *   decide what to show rather than printing "Invalid Date".
 */
export function formatBillingDate(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * "Oct 14 to Nov 14, 2026" — a period, not two dates.
 *
 * The year is printed once when both ends share it, which is the common
 * case for a billing period and the difference between a label that
 * reads as a sentence and one that reads as a database row.
 *
 * In the reader's language for the same reason as formatBillingDate
 * above: the locale decides how a date is spelled. That is also why the year is
 * dropped by ASKING for a yearless format rather than by trimming the
 * formatted string — where the year sits varies by locale, so trimming
 * it is only correct in the ones that put it last.
 *
 * @param {string|null|undefined} startIso
 * @param {string|null|undefined} endIso
 * @returns {string|null} null unless BOTH ends are real dates, since
 *   half a range is not a range.
 */
export function formatBillingRange(startIso, endIso) {
  const start = startIso ? new Date(startIso) : null;
  const end = endIso ? new Date(endIso) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }

  const sameYear = start.getFullYear() === end.getFullYear();
  const short = { day: "numeric", month: "short" };
  const from = start.toLocaleDateString(intlLocale(), sameYear ? short : { ...short, year: "numeric" });
  const to = end.toLocaleDateString(intlLocale(), { ...short, year: "numeric" });
  return tx("account:billing.range", "{{from}} to {{to}}", { from, to });
}
