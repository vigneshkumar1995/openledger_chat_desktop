/**
 * What both support forms need: validation limits, one submitter, one
 * error mapper.
 * ------------------------------------------------------------------
 * There are two support endpoints — /support/enterprise (sales, from the
 * Enterprise plan card) and /support/general (the floating widget) —
 * and they take the SAME payload, enforce the SAME description minimum
 * and answer with the SAME envelope. This module is the one copy of all
 * three facts; enterprise.js and general.js are thin wrappers that name
 * their path.
 *
 * ⚠️ THE TWO ENDPOINTS DISAGREE ABOUT AUTH, AND ONLY ABOUT AUTH.
 * /support/enterprise answers 401 to an anonymous request; /support/general
 * accepts one and files the ticket with `user_id: null` (measured
 * 2026-10-31). That difference lives in the wrappers' docs, not here —
 * nothing in this file depends on it, because nodeServerAxios attaches
 * the session token when there is one either way and never otherwise.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";
import { tx } from "@/lib/i18n/translate";

/**
 * The server rejects anything shorter; checked client-side to match.
 *
 * Measured, not guessed: 9 characters answers "Description must be at
 * least 10 characters.", 10 is accepted.
 */
export const MIN_DESCRIPTION = 10;

/**
 * Deliberately permissive: something@something.tld with no spaces. A
 * stricter pattern rejects valid addresses (plus-tags, new TLDs, IDN)
 * and the real check is whether the reply lands anyway.
 *
 * ⚠️ THE SERVER IS STRICTER THAN THIS, SO THE TWO CAN DISAGREE. It
 * rejected `probe@example.invalid` while accepting `probe@example.com`.
 * That is why a rejection must show the API's own message (see
 * supportErrorMessage) rather than a generic failure: this regex has
 * already said yes, so only the server can explain the no.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * File a support request.
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from
 * the session cookie — no token is passed in by callers or hardcoded.
 *
 * @param {string} path  endpoint path, e.g. "/support/general"
 * @param {{ email: string, description: string }} request
 * @returns {Promise<object>} the API payload: `{ success, message, data }`
 */
export async function submitSupport(path, { email, description }) {
  const res = await nodeServerAxios.post(path, { email, description });
  return res.data;
}

/**
 * What to show the user when the request fails.
 *
 * The API's OWN message wins whenever it sends one — it is specific
 * ("Description must be at least 10 characters") in a way no generic
 * string can be, and the user can act on it. The human text is on
 * `message`, not `error`; reading the wrong key would show a generic
 * failure while the API was explaining itself perfectly well.
 */
export function supportErrorMessage(err) {
  const apiMessage = err?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;

  const status = err?.response?.status;
  if (status === 401) return tx("account:support.errors.sessionExpired", "Your session expired. Sign in again and retry.");
  if (status === 429) return tx("account:support.errors.tooMany", "Too many requests — try again in a moment.");
  if (!err?.response) return tx("account:support.errors.unreachable", "We couldn’t reach the server. Please check your connection and try again.");
  return tx("account:support.errors.sendFailed", "Couldn’t send your request. Please try again.");
}
