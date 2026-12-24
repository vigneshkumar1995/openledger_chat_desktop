/**
 * Which signed-in calls to Studio, the base API, the reward server and
 * the card service go through this app's /api/upstream proxy —
 * import-free, shared by the browser clients (lib/auth/*-axios.js) and
 * the proxy route.
 * ------------------------------------------------------------------
 * The session token is HttpOnly (lib/auth/session-cookie.js), so the
 * browser can no longer attach it itself. A call listed here is sent to
 * `/api/upstream/<service><path>`, where the server adds the token; the
 * proxy refuses anything not listed, so it can't be used to reach any
 * other upstream path with the reader's token. Calls that need no token
 * (sign-in, guest sessions, public lists) still go straight to the
 * service from the browser.
 */

export const UPSTREAM_PREFIX = "/api/upstream";

const SEG = "[A-Za-z0-9_~-][A-Za-z0-9._~-]*";
const route = (methods, pattern) => ({ methods: new Set(methods), pattern: new RegExp(`^${pattern}$`) });

/** POST /feeds/feeds-storages is the one multipart upload; it gets UPLOAD_MAX_BYTES. */
export const FEED_UPLOAD_PATH = "/feeds/feeds-storages";

export const UPSTREAM_ROUTES = Object.freeze({
  studio: Object.freeze([
    route(["GET", "POST", "PUT", "PATCH", "DELETE"], `/agentic(?:/${SEG})+`),
    route(["GET"], "/proxyllm/(?:keys/fetch|model-usage-report|conversations|spendlogs|trending-models|usage-history(?:\\.csv)?)"),
    route(["POST"], "/proxyllm/conversations"),
    route(["DELETE"], `/proxyllm/conversations/${SEG}`),
    route(["GET"], "/feeds/agents"),
    route(["GET"], `/agents/${SEG}`),
    route(["GET", "POST"], FEED_UPLOAD_PATH),
    route(["POST"], "/support/(?:general|enterprise)"),
    /* cancel-survey: the questions (GET) and the answers (POST) of
       /cancellation-survey (lib/billing/cancel-survey.js). */
    route(["GET"], "/subscriptions/(?:me|plans|cancel-survey)"),
    route(["POST"], "/subscriptions/(?:checkout|cancel|cancel-survey)"),
    route(["GET"], "/stripe/(?:invoices|topup-options)"),
    route(["POST"], "/stripe/create-checkout-session"),
    route(["GET"], "/users/(?:credits/history|usage|referral)"),
    route(["POST"], "/users/referral"),
  ]),
  base: Object.freeze([route(["GET"], "/users/me")]),
  reward: Object.freeze([
    route(["GET"], "/(?:social_missions|social-mission-reward|referral/details)"),
    route(["POST"], `/claim_missions/${SEG}`),
    route(["POST"], "/submit_email"),
  ]),
  card: Object.freeze([route(["GET", "POST"], "/generate-card")]),
});

/**
 * The path with every segment decoded, checked and re-encoded, or null
 * when a segment is empty, a dot segment, or decodes to a separator.
 */
export function normalizeUpstreamPath(path) {
  const raw = String(path || "");
  if (!raw.startsWith("/")) return null;
  const segments = raw.slice(1).split("/");
  const clean = segments.map((segment) => {
    try {
      const decoded = decodeURIComponent(segment);
      if (!decoded || decoded === "." || decoded === ".." || /[/\\\u0000-\u001f]/.test(decoded)) return null;
      return encodeURIComponent(decoded);
    } catch {
      return null;
    }
  });
  return clean.includes(null) ? null : `/${clean.join("/")}`;
}

/** Is `method path` (path without its query) a call the proxy carries for `service`? */
export function upstreamRouteAllowed(service, method, path) {
  const routes = Object.hasOwn(UPSTREAM_ROUTES, service) ? UPSTREAM_ROUTES[service] : null;
  const normalized = normalizeUpstreamPath(path);
  if (!routes || !normalized) return false;
  const verb = String(method || "GET").toUpperCase();
  return routes.some((r) => r.methods.has(verb) && r.pattern.test(normalized));
}
