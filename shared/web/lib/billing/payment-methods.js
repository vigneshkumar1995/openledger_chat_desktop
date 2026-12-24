/**
 * Payment methods available at checkout — CLIENT-SAFE.
 * ------------------------------------------------------------------
 * Card is live. Crypto is presented but not yet chargeable, and this
 * module is the ONE place that decides which is which, so no component
 * has to guess.
 *
 * WHY CRYPTO IS NOT LIVE YET
 * --------------------------
 * The reference implementation this UI comes from settles payment with
 * `setTimeout(1800)` and then shows "Payment Successful!" — no wallet,
 * no transfer, no API call. Shipping that would tell a user they paid
 * when nothing was charged and no plan was granted, so the UI is ported
 * WITHOUT it: a disabled action and an honest note, never a fake success.
 *
 * The backend has no crypto surface either — GET /subscriptions/plans
 * returns only `stripe_price_id` / `price_usd`, with no treasury
 * address, chain, accepted token, or verification route (checked
 * 2026-08-20). Until a payment can be VERIFIED server-side, anyone who
 * can click a button could grant themselves a paid plan.
 *
 * TWO ROUTES TO TURNING IT ON, in ascending order of backend work:
 *
 *   1. Stablecoins via Stripe — Stripe settles the crypto itself, so
 *      the EXISTING POST /subscriptions/checkout and its webhook already
 *      work end to end. The backend only has to enable the crypto
 *      payment method on the session.
 *
 *   2. On-chain BTC — a real transfer to a treasury wallet plus
 *      server-side verification of the tx. Needs a treasury address, a
 *      verify endpoint, and a confirmation policy, none of which exist.
 *      Left as a build-time constant precisely so it CANNOT be switched
 *      on by configuration alone.
 *
 * ⚠️ WHICH STABLECOINS STRIPE ACTUALLY TAKES IS SET IN THE STRIPE
 * ACCOUNT, NOT HERE. This module names the rail; the session decides the
 * tokens. The label was changed from "USDC" to "USDC / USDT" on
 * 2026-11-06 at the product owner's instruction — it is NOT something
 * this codebase can verify, and it was not verified: the only way to
 * check is to read the Stripe dashboard or create a real session, and
 * that endpoint has issued live `cs_live_` ones. If a buyer reports
 * that USDT is not offered on the Stripe page, this label is the first
 * thing to look at, not the backend.
 */

import { tx } from "@/lib/i18n/translate";

/** Top-level tabs in the checkout modal. */
export const PAYMENT_CARD = "card";
export const PAYMENT_CRYPTO = "crypto";
/**
 * UPI through Stripe Checkout. The backend charges the plan's USD price
 * in INR (UPI only settles in rupees) and creates a real subscription,
 * so it renews via UPI AutoPay. Sent as `payment_method: "upi"`.
 */
export const PAYMENT_UPI = "upi";

/**
 * Options inside the Crypto tab.
 *
 * `CRYPTO_STABLE` is the Stripe-settled rail. It is named for what it IS
 * rather than for one token, because which stablecoins the session
 * offers is Stripe account configuration — see the warning above. It was
 * `CRYPTO_USDC` while USDC was the only one named on screen.
 */
export const CRYPTO_STABLE = "stablecoin";
export const CRYPTO_BTC = "btc";

/**
 * Stablecoins through Stripe's own crypto support — LIVE.
 *
 * The backend accepts `payment_method: "crypto"` on
 * POST /subscriptions/checkout, so this rides the existing checkout
 * endpoint and the existing webhook still activates the plan. No env
 * flag: it either works for everyone or it is a backend outage, and a
 * runtime toggle would only hide that.
 */
export const STRIPE_CRYPTO_ENABLED = true;

/**
 * On-chain BTC. A constant, not an env flag — see the header: no amount
 * of configuration makes this safe without the verify endpoint, so it
 * must not be reachable by editing .env.local.
 *
 * ⚠️ THE NAME IS REFERENCED FROM TWO UNRELATED FILES as the example of
 * this convention — components/chat/thread.jsx and
 * lib/chat/voice-session.js both cite it beside VOICE_CHAT_ENABLED and
 * SEARCH_ENABLED. Renaming it again means updating those comments, or
 * they point at a constant that no longer exists.
 */
export const ONCHAIN_BTC_ENABLED = false;

/* ⚠️ USDT_NETWORKS IS GONE, DELIBERATELY. It listed TRC20 / ERC20 /
   BEP20 / Polygon for an on-chain USDT transfer — a path this module no
   longer has, now that USDT is named on the Stripe-settled rail and the
   on-chain slot belongs to BTC. It was exported and read by nothing, so
   leaving it would have been a list of USDT chains sitting beside a BTC
   option, describing a route neither of them takes. BTC's own network
   configuration belongs with the treasury address the backend has still
   to supply; inventing it here would be worse than having none. */

/** True when a crypto option can actually take money today. */
export function isCryptoOptionEnabled(option) {
  if (option === CRYPTO_STABLE) return STRIPE_CRYPTO_ENABLED;
  if (option === CRYPTO_BTC) return ONCHAIN_BTC_ENABLED;
  return false;
}

/** True when the Crypto tab has at least one working option. */
export const CRYPTO_ENABLED = STRIPE_CRYPTO_ENABLED || ONCHAIN_BTC_ENABLED;

/** Why an option is unavailable — shown in place of the pay button. */
export function cryptoUnavailableNote(option) {
  if (option === CRYPTO_BTC) {
    return tx("account:billing.payment.btcSoon", "Onchain BTC payments are coming soon.");
  }
  return tx("account:billing.payment.optionSoon", "This payment option is coming soon.");
}
