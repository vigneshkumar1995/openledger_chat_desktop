/**
 * The waitlist sign-in round trip: where it returns to, and how a
 * failure is reported back to the page it started from.
 * ------------------------------------------------------------------
 * Flow: a page starts X sign-in -> X -> Clerk -> /waitlist-callback
 * (Clerk's part only) -> /waitlist-finish, which sends Clerk's token to
 * our backend (/auth/oauth/exchange). On a JWT it goes to /campaign. On any failure it returns to the page that
 * started the flow with `?waitlist=failed` or `?waitlist=incomplete`.
 *
 * ⚠️ NOTHING HERE SAYS "JOINED". Whether someone has joined is the
 * session itself (the ethos_user_token cookie the backend's JWT is
 * stored in). There is no URL marker and no localStorage flag for it.
 */

export const WAITLIST_PARAM = "waitlist";
/** Clerk signed them in but our backend did not return a JWT. */
export const WAITLIST_FAILED = "failed";
/** Clerk could not finish the sign-up, so there was nothing to send. */
export const WAITLIST_INCOMPLETE = "incomplete";

/** Where a successful registration lands. */
export const WAITLIST_SUCCESS_URL = "/campaign";

/** A route of its own: app/sso-callback forces "/chat". */
export const WAITLIST_CALLBACK = "/waitlist-callback";

/**
 * Where the backend exchange runs, AFTER Clerk's callback page.
 *
 * ⚠️ A SEPARATE ROUTE, AND IT MUST STAY ONE. The callback page mounts
 * Clerk's <AuthenticateWithRedirectCallback>. Once the OAuth result has
 * been consumed, that component sends the browser to Clerk's default
 * sign-in page (the hosted Account Portal, accounts.dev/sign-in) — so
 * any work left running on that page races Clerk's redirect, and a
 * backend slower than a second loses. Measured: with a 6 s exchange the
 * reader ended on accounts.dev/sign-in every time.
 */
export const WAITLIST_FINISH = "/waitlist-finish";

/** The pages that can start the flow. */
export const FROM_PARAM = "from";
export const FROM_LANDING = "landing";
export const FROM_CAMPAIGN = "campaign";
const ORIGIN_PATH = { [FROM_LANDING]: "/", [FROM_CAMPAIGN]: "/campaign" };

/** Anything unrecognised is treated as the landing page. */
export function normaliseFrom(from) {
  return from === FROM_CAMPAIGN ? FROM_CAMPAIGN : FROM_LANDING;
}

/** The callback URL the provider returns to, remembering who started it. */
export function waitlistCallbackUrl(from) {
  return `${WAITLIST_CALLBACK}?${FROM_PARAM}=${normaliseFrom(from)}`;
}

/** Where Clerk's callback page hands over to, to run the exchange. */
export function waitlistFinishUrl(from) {
  return `${WAITLIST_FINISH}?${FROM_PARAM}=${normaliseFrom(from)}`;
}

/**
 * The page that started the flow, with nothing added. Where a reader
 * lands when they back out of X's consent screen (Cancel): choosing not
 * to sign in is not a failure, so there is no `?waitlist=` marker.
 */
export function waitlistOriginUrl(from) {
  return ORIGIN_PATH[normaliseFrom(from)];
}

/** Where to report a failure: back on the page that started the flow. */
export function waitlistProblemUrl(from, outcome) {
  const value = outcome === WAITLIST_INCOMPLETE ? WAITLIST_INCOMPLETE : WAITLIST_FAILED;
  return `${ORIGIN_PATH[normaliseFrom(from)]}?${WAITLIST_PARAM}=${value}`;
}

/**
 * Which problem this page load came back with, if any. An allowlist:
 * anything we did not write is not an outcome.
 *
 * @returns {"failed" | "incomplete" | null}
 */
export function readWaitlistOutcome() {
  if (typeof window === "undefined") return null;
  try {
    const value = new URLSearchParams(window.location.search).get(WAITLIST_PARAM);
    if (value === WAITLIST_FAILED) return WAITLIST_FAILED;
    if (value === WAITLIST_INCOMPLETE) return WAITLIST_INCOMPLETE;
    return null;
  } catch {
    return null;
  }
}

/** Who started the flow, read on the callback page. */
export function readWaitlistFrom() {
  if (typeof window === "undefined") return FROM_LANDING;
  try {
    return normaliseFrom(new URLSearchParams(window.location.search).get(FROM_PARAM));
  } catch {
    return FROM_LANDING;
  }
}

/** Take the marker out of the address bar once it has been shown. */
export function clearWaitlistMarker() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(WAITLIST_PARAM)) return;
    url.searchParams.delete(WAITLIST_PARAM);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  } catch {
    /* nothing sensible left to do */
  }
}
