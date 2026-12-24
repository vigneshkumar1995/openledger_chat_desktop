/**
 * A failed sign-in, in the user's words rather than the provider's.
 * ------------------------------------------------------------------
 * ⚠️ THE PROVIDER'S MESSAGE IS NOT A SENTENCE FOR A READER. Measured
 * 2026-11-07: submitting an email on BOTH the login modal and
 * /mobile-email ended with the words "Internal server error" on screen,
 * which is Magic's JSON-RPC payload (`[-32603]`) arriving as
 * `error.message`. It tells the reader nothing, names a system they
 * have never heard of, and offers nothing to do next.
 *
 * ⚠️ THIS LIVED IN login-modal.jsx AS `messageFor`, AND THAT IS WHY THE
 * NEW PAGE LEAKED. It was written for AXIOS errors — `error.response`,
 * `ERR_NETWORK` — so anything without an HTTP response fell straight
 * through to `error.message`. A provider error has no `response`, so it
 * fell through every branch. /mobile-email then re-implemented the same
 * `err?.message || "…"` fallback and inherited the same hole. One copy,
 * used by both, is what stops the third copy appearing.
 *
 * ⚠️ IT MUST NOT SWALLOW OUR OWN WORDING. The sign-in paths throw
 * deliberate sentences ("Email sign-in is unavailable right now.",
 * "We couldn't start sign in. Please try again.") and those are better
 * than anything generic. So the opaque cases are matched POSITIVELY —
 * a numeric JSON-RPC code, a bracketed error number, or one of a short
 * list of bare server words — and everything else is passed through.
 */

/**
 * Bare machine words that read as a failure with no advice in them.
 * Deliberately anchored: an answer that merely CONTAINS "error" is
 * usually a real sentence and must survive.
 */
import { tx } from "@/lib/i18n/translate";

const OPAQUE_MESSAGE =
  /^(internal server error|unknown error|error|request failed|bad request|unauthorized|forbidden|not found|service unavailable|timeout|timed out)\.?$/i;

/** A JSON-RPC style complaint: `Magic RPC Error: [-32603] …`. */
const RPC_SHAPE = /\bRPC\b|\[-?\d{3,5}\]/;

/**
 * @param {unknown} error        what was thrown
 * @param {string} [fallback]    used when there is nothing readable at all
 * @returns {string} a sentence to show the reader
 */
export function readableAuthError(
  error,
  fallback = tx("auth:signInFailed", "Sign-in failed. Please try again."),
) {
  const status = error?.response?.status;

  /* The server's own message is the useful one when there is one. */
  const serverMessage =
    error?.response?.data?.message || error?.response?.data?.error;
  if (serverMessage) return serverMessage;

  if (status === 401 || status === 403) {
    return tx("auth:notRecognised", "Those details were not recognised. Please try again.");
  }
  if (status >= 500) {
    return tx("auth:unavailable", "Sign-in is unavailable right now. Please try again.");
  }
  /* Axios's own "Network Error" tells the reader nothing actionable. */
  if (error?.code === "ERR_NETWORK") {
    return tx("auth:network", "We couldn’t reach the server. Please check your connection.");
  }

  const message = typeof error?.message === "string" ? error.message.trim() : "";

  /**
   * AppKit / Magic rate limits arrive as readable sentences
   * ("Please try again after 19 seconds"). Keep them — they are more
   * useful than the generic "temporarily unavailable" RPC fallback.
   */
  if (/try again after\s+\d+\s*seconds?/i.test(message)) {
    return message;
  }

  /**
   * ⚠️ A NUMERIC `code` IS THE TELL. Our own `new Error("…")` has no
   * `code` at all, and axios's codes are strings ("ERR_NETWORK"), so a
   * number here is specifically the embedded-wallet provider — the one
   * case whose text must never reach a reader.
   *
   * Abort races during email SIWE also arrive as viem RPC text — map
   * those to a concrete retry hint rather than "temporarily unavailable"
   * with no next step.
   */
  if (/request was aborted|AbortError/i.test(message)) {
    return tx("auth:interrupted", "Sign-in was interrupted. Enter the code again, or use Apple / Google / password instead.");
  }

  if (
    typeof error?.code === "number" ||
    RPC_SHAPE.test(message) ||
    OPAQUE_MESSAGE.test(message)
  ) {
    return tx("auth:temporarilyUnavailable", "Sign-in is temporarily unavailable. Please try again in a moment.");
  }

  return message || fallback;
}
