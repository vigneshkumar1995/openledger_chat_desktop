/**
 * Subscription invoice history.
 * ------------------------------------------------------------------
 * GET /stripe/invoices ->
 *   [{ stripe_invoice_id, amount_paid, currency, status,
 *      hosted_invoice_url, invoice_pdf, period_start, period_end,
 *      invoiced_at, created_at }, …]
 *
 * Written server-side on every paid subscription invoice (signup AND every
 * renewal) — see openledger_studio_api_node's creditBalanceForInvoice.
 * hosted_invoice_url / invoice_pdf are Stripe-hosted links; nothing here
 * generates or stores a PDF.
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from the
 * session cookie — no token is passed in by callers or hardcoded.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { tx } from "@/lib/i18n/translate";

/**
 * @typedef {object} Invoice
 * @property {string} id             - Stripe invoice id, e.g. "in_1Qxyz"
 * @property {string} amountPaid     - decimal string, e.g. "20.00"
 * @property {string} currency
 * @property {string} status         - Stripe invoice status, e.g. "paid"
 * @property {string|null} hostedInvoiceUrl
 * @property {string|null} invoicePdf
 * @property {string} invoicedAt     - ISO timestamp
 */

/** API row -> the shape the UI reads. */
function adapt(row) {
  return {
    id: row.stripe_invoice_id,
    amountPaid: row.amount_paid,
    currency: row.currency,
    status: row.status,
    hostedInvoiceUrl: row.hosted_invoice_url || null,
    invoicePdf: row.invoice_pdf || null,
    invoicedAt: row.invoiced_at,
  };
}

/**
 * The signed-in user's invoice history, most recent first, or [] when
 * they have none yet (a free/never-subscribed account is not an error).
 * @param {{ signal?: AbortSignal }} [opts]
 * @returns {Promise<Invoice[]>}
 */
export async function getInvoices({ signal } = {}) {
  try {
    const res = await nodeServerAxios.get("/stripe/invoices", { signal });
    const rows = res.data?.data ?? res.data ?? [];
    return Array.isArray(rows) ? rows.map(adapt) : [];
  } catch (err) {
    if (err?.response?.status === 404) return [];
    throw err;
  }
}

/** Human-readable reason an invoice fetch failed. */
export function invoicesErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) return tx("account:billing.invoices.errors.signIn", "Sign in to view your invoices.");
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage) return apiMessage;
  return err?.message || tx("account:billing.invoices.errors.load", "Couldn’t load your invoices.");
}
