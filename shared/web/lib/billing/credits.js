/**
 * Credit balance and transaction history.
 * ------------------------------------------------------------------
 * GET /users/credits/history?page&limit, through the shared
 * nodeServerAxios client: its baseURL already ends in /api/v1 and its
 * interceptor attaches the signed-in user's Bearer token, so no client,
 * base URL or token belongs in this file.
 *
 * MEASURED RESPONSE (DevTools, authenticated):
 *
 *   { success: true,
 *     message: "Credits history retrieved successfully",
 *     data: { items: [{
 *       id: 565,
 *       credits: 20,
 *       reference_type: "Credit",
 *       reference_id: null,
 *       opening_balance: 5959.5,
 *       closing_balance: 5979.5,
 *       created_at: "2026-10-24T19:06:25.939Z",
 *       date: "2026-10-25 00:36:25",
 *       status: "Pending"
 *     }, …] } }
 *
 * ⚠️ SERVER-PAGED, UNLIKE INVOICES. GET /stripe/invoices returns the
 * whole array and components/modals/invoice-table.jsx slices it, with a
 * comment saying a page change must never refetch. Here the opposite is
 * true: every page change is a request, and the row count comes from the
 * server rather than from an array length.
 *
 * ⚠️ THE ROW FIELDS ARE MEASURED; THE PAGINATION FIELDS ARE NOT. The
 * capture had `items` expanded, which hid whatever sits BESIDE it in
 * `data`, so the total/page lookup below still tries several names and
 * keeps the untouched payload on `raw`. Narrow it the moment a capture
 * with `items` collapsed is in hand.
 *
 * ⚠️ NO TOTALS IN THE PAYLOAD. Nothing in the response reports a credit
 * balance or lifetime spend, which is why the two summary cards are
 * switched off in components/modals/credits-tab.jsx. `totalCredits` and
 * `usedCredits` below stay so that turning them back on is a flag rather
 * than a rewrite; until the backend sends them they read null.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { tx } from "@/lib/i18n/translate";

/** Rows per page — the brief's default. */
export const CREDITS_PAGE_SIZE = 20;

const num = (v) => {
  const n = typeof v === "string" ? Number(v) : v;
  return Number.isFinite(n) ? n : null;
};

const text = (v) => (typeof v === "string" ? v.trim() : "");

/** First defined, finite number among the candidates. */
function firstNumber(...values) {
  for (const v of values) {
    const n = num(v);
    if (n !== null) return n;
  }
  return null;
}

/**
 * Balances are floats, so a row that moved nothing can still leave a
 * delta of ~1e-14. Anything smaller than this is no movement.
 */
const DELTA_EPSILON = 1e-9;

/** reference_type values that mean credits left the account. */
const DEBIT_TYPES = /^(debit|spend|spent|usage|used|deduct|withdraw|consum)/i;

/**
 * How far the balance moved, signed.
 *
 * ⚠️ `credits` IS A MAGNITUDE, NOT A SIGNED AMOUNT. Every measured row
 * is a "Credit" carrying a positive `credits`, and a spend almost
 * certainly arrives positive too — the direction lives in the balances,
 * which are the same two numbers the Balance column is drawn from.
 * Printing `+15` for a deduction would read as a grant, so the sign is
 * taken from `closing_balance - opening_balance` first, the type second,
 * and the field's own sign only when there is nothing else to go on.
 */
function signedAmount({ credits, opening, closing, type }) {
  const moved = opening !== null && closing !== null ? closing - opening : null;

  // No magnitude to carry a sign: the delta is the only number there is.
  if (credits === null) {
    if (moved === null) return null;
    return Math.abs(moved) < DELTA_EPSILON ? 0 : moved;
  }

  const magnitude = Math.abs(credits);
  if (moved !== null) {
    if (moved > DELTA_EPSILON) return magnitude;
    if (moved < -DELTA_EPSILON) return -magnitude;
    // Balances say nothing moved (a pending row whose credits have not
    // been applied yet) — fall through to the type rather than claim a
    // direction the balances do not support.
  }
  if (DEBIT_TYPES.test(type)) return -magnitude;
  return credits;
}

/**
 * One transaction, normalised.
 *
 * ⚠️ `id` FALLS BACK TO THE INDEX. React needs a stable key and a
 * ledger row without an id is still a row the user must see; dropping
 * it to keep the key tidy would hide money movement. (It arrives as a
 * NUMBER — 565, not "565" — which is why this does not run it through
 * a string helper.)
 */
function adaptItem(row, index) {
  const credits = num(row?.credits);
  const opening = num(row?.opening_balance);
  const closing = num(row?.closing_balance);
  const type = text(row?.reference_type);

  return {
    id: row?.id ?? `row-${index}`,
    /**
     * `created_at` is an unambiguous ISO instant and renders in the
     * reader's own timezone. `date` is the same moment already shifted
     * into the BACKEND's timezone ("2026-10-25 00:36:25" for the ISO
     * above, i.e. +05:30), so it is only a fallback.
     */
    createdAt: text(row?.created_at) || text(row?.date),
    type,
    status: text(row?.status),
    amount: signedAmount({ credits, opening, closing, type }),
    openingBalance: opening,
    balanceAfter: closing,
  };
}

/**
 * @typedef {object} CreditsHistory
 * @property {number} page
 * @property {number} limit
 * @property {number|null} total        - rows the server reports, all pages
 * @property {number} totalPages
 * @property {number|null} totalCredits - balance available (not sent yet)
 * @property {number|null} usedCredits  - credits consumed (not sent yet)
 * @property {Array} items
 * @property {unknown} raw              - the untouched payload (see header)
 */
function adapt(body, { page, limit }) {
  /**
   * `{success, message, data:{items}}` is what this endpoint sends. The
   * other two forms are a line each to accept and this API is not
   * consistent across endpoints — /users/usage puts its payload at the
   * top level while /users/referral nests it under `data`.
   */
  const data = body?.data;
  const payload = data !== null && typeof data === "object" ? data : body;

  const rawItems = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.items)
      ? payload.items
      : [];
  const items = rawItems.map(adaptItem);

  const pagination =
    payload?.pagination || payload?.meta || payload?.page_info || payload || {};

  const total = firstNumber(
    pagination?.total, pagination?.total_count, pagination?.totalCount,
    pagination?.count, body?.total,
  );
  const reportedPages = firstNumber(
    pagination?.total_pages, pagination?.totalPages, pagination?.pages, pagination?.last_page,
  );
  const reportedPage = firstNumber(
    pagination?.page, pagination?.current_page, pagination?.currentPage,
  );
  const effectiveLimit = firstNumber(pagination?.limit, pagination?.per_page, limit) || limit;

  /**
   * ⚠️ FALL BACK TO "ONE MORE PAGE IF THIS ONE IS FULL". With neither a
   * total nor a page count, assuming a single page would strand the
   * reader on page 1 of a longer ledger. A full page implies there may
   * be another; a short page is the end.
   */
  const totalPages =
    reportedPages ??
    (total !== null ? Math.max(1, Math.ceil(total / effectiveLimit))
                    : items.length < effectiveLimit ? page : page + 1);

  return {
    /* The server is the authority on which page came back; asking for
       page 9 of a 3-page ledger must land on what it actually sent. */
    page: reportedPage ?? page,
    limit: effectiveLimit,
    total,
    totalPages: Math.max(1, totalPages),
    totalCredits: firstNumber(payload?.total_credits, payload?.totalCredits),
    usedCredits: firstNumber(payload?.used_credits, payload?.usedCredits),
    items,
    raw: payload,
  };
}

/**
 * One page of credit history.
 * @param {{ page?: number, limit?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<CreditsHistory>}
 */
export async function getCreditsHistory({
  page = 1,
  limit = CREDITS_PAGE_SIZE,
  signal,
} = {}) {
  const res = await nodeServerAxios.get("/users/credits/history", {
    params: { page, limit },
    signal,
  });
  return adapt(res?.data, { page, limit });
}

/** Why a credits fetch failed, in the user's terms. */
export function creditsErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("account:billing.credits.errors.signIn", "Sign in to view your credits.");
  if (status === 403) return tx("account:billing.credits.errors.unavailable", "Credit history isn’t available for this account.");
  if (status === 404) return tx("account:billing.credits.errors.empty", "No credit history for this account yet.");
  // The API's own envelope is {success, error_code, message} — measured.
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("account:billing.credits.errors.load", "Couldn’t load your credit history.");
}
