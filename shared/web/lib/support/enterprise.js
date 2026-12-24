/**
 * Enterprise sales enquiry.
 * ------------------------------------------------------------------
 * POST /support/enterprise  { email, description }
 *
 * Auth rides on nodeServerAxios, which attaches `Bearer <token>` from
 * the session cookie — no token is passed in by callers or hardcoded.
 *
 * The validation limits, the submitter and the error mapper now live in
 * lib/support/shared.js, because /support/general needs the same three
 * and a second copy would be a second thing to keep right. What is
 * specific to this endpoint is the path and the contract below.
 *
 * OBSERVED CONTRACT (probed against the live endpoint 2026-08-21):
 *
 *   401  { message: "Invalid token" }
 *        Auth IS enforced.
 *   400  { message: "Validation error: Description must be at least
 *          10 characters." }
 *   400  { message: "Validation error: Please provide a valid email
 *          address." }
 *
 * Two things follow from that. Validation runs BEFORE auth, so a bad
 * payload answers 400 even unauthenticated. And the human-readable text
 * is on `message`, not `error` — reading the wrong key would show a
 * generic failure while the API was explaining itself perfectly well.
 *
 * ⚠️ THE 401 IS THIS ENDPOINT'S ALONE. /support/general accepts an
 * anonymous request (measured 2026-10-31). Do not generalise either
 * endpoint's auth behaviour to the other.
 */

import { submitSupport } from "./shared";

/**
 * Re-exported so existing callers keep importing from here.
 * MIN_DESCRIPTION is the same 10 characters both endpoints enforce.
 */
export { EMAIL_RE, MIN_DESCRIPTION } from "./shared";
export { supportErrorMessage as enterpriseErrorMessage } from "./shared";

/**
 * Send an enterprise enquiry.
 *
 * @param {{ email: string, description: string }} enquiry
 * @returns {Promise<object>} the API payload (shape unobserved — a
 *   success would create a real sales ticket, so it was never called
 *   against production during development)
 */
export function submitEnterpriseEnquiry({ email, description }) {
  return submitSupport("/support/enterprise", { email, description });
}
