/**
 * Cross-site request guard for EVERY state-changing /api/** call — pure,
 * edge-safe.
 * ------------------------------------------------------------------
 * The session cookie is SameSite=None outside local dev, so a page on
 * another site can make the browser send it with a plain HTML form. That
 * is how POST /api/account/delete-request could be triggered from any
 * site a signed-in reader visited. So every POST/PUT/PATCH/DELETE under
 * /api (and /trpc) has to pass two checks, applied once in middleware.js
 * so no route can forget them:
 *
 *   1. Origin. When the browser sends one, it must be one of the app's
 *      configured origins (APP_ORIGINS, comma-separated, and
 *      NEXT_PUBLIC_APP_URL; scheme and host both compared) or have this
 *      request's Host. X-Forwarded-Host is never trusted: any client can
 *      send it, and a proxy that passes it through would let a page name
 *      its own site as ours. Anything else, including the opaque "null"
 *      origin, is refused with 403. With no Origin at all, a
 *      browser's `Sec-Fetch-Site: cross-site` is refused too; a request
 *      with neither header (curl, a server) is left to the route's own
 *      sign-in check, as before.
 *   2. Content type. A request that has a body, or names a type, must be
 *      application/json, or it gets 415. HTML forms can only send form or
 *      text types, so they never get through. Routes that take raw bytes
 *      (BINARY_ROUTES) keep their own type and still get the Origin check.
 *
 * The browser extension does not call these routes from its own
 * chrome-extension:// origin: its side panel frames the app
 * (/agentic-chat?surface=extension), so its requests come from the app's
 * own origin and pass check 1 like any other page of the app.
 *
 * Import-free on purpose: it runs in middleware and in unit tests.
 */

const STATE_CHANGING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Routes that may legitimately be reached by a cross-site request, so
 * neither check applies. Keep this list short, and say why for each.
 *
 * Not here on purpose:
 *   - Payment and subscription webhooks: they are received by the Studio
 *     API, never by this app.
 *   - /api/waitlist: public, but same-origin only by design (it checks
 *     Origin itself as well).
 */
export const CROSS_SITE_ALLOWED = Object.freeze([
  /* OAuth returns. The provider sends the reader's browser back here from
     its own site. Today that is a top-level GET (which this guard never
     checks), but a provider switched to response_mode=form_post would
     arrive as a cross-site POST. Both handlers only accept a one-use
     `state` that Studio issued to the same signed-in user. */
  "/api/agentic/v2/connectors/google/callback",
  "/api/agentic/v2/connectors/mcp/callback",
]);

/**
 * The CSP violation-report endpoint (app/api/csp-report/route.js, CSP plan
 * v4 §4). Browsers post reports themselves, as application/csp-report
 * (report-uri) or application/reports+json (Reporting API), never as JSON,
 * and some send no Origin or `Origin: null`. So a POST of exactly those
 * types skips both checks; anything else to this path is guarded as usual.
 * Safe to open: the route only writes a sanitised log line, with a
 * per-IP limit, and reads no session.
 */
export const CSP_REPORT_ROUTE = "/api/csp-report";
export const CSP_REPORT_TYPES = Object.freeze(["application/csp-report", "application/reports+json"]);

const contentType = (headers) => String(headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

function isCspReport(method, path, headers) {
  return (
    String(method || "").toUpperCase() === "POST" &&
    path.replace(/\/+$/, "") === CSP_REPORT_ROUTE &&
    CSP_REPORT_TYPES.includes(contentType(headers))
  );
}

/** Routes whose body is raw bytes, not JSON (they check their own type). */
export const BINARY_ROUTES = Object.freeze([
  "/api/agentic/v2/voice/transcribe", // recorded audio
  "/api/transcribe", // classic voice chat: recorded audio
]);

/**
 * Routes that take file uploads as multipart/form-data, as well as JSON. Still
 * Origin-checked. An HTML form can post multipart cross-site, so a multipart request must
 * also carry MULTIPART_HEADER: a custom header no form can set, and that a cross-site
 * script can't send without a CORS preflight this app never answers.
 */
export const MULTIPART_HEADER = "x-tools-run";
export const MULTIPART_ROUTES = Object.freeze([
  /^\/api\/tools\/[^/]+\/run$/, // AI tool runs with uploaded images, audio and documents
  /^\/api\/upstream\/studio\/feeds\/feeds-storages$/, // sharing an image or video to the Community Feed
]);

const under = (pathname, route) => pathname === route || pathname.startsWith(`${route}/`);

export const isGuardedApiPath = (pathname) => {
  const p = String(pathname || "");
  return under(p, "/api") || under(p, "/trpc");
};

function hostOf(value) {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return "";
  }
}

function originOf(value) {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin.toLowerCase() : "";
  } catch {
    return "";
  }
}

/** The app's own origins from config: APP_ORIGINS (comma-separated) plus NEXT_PUBLIC_APP_URL. */
export function configuredOrigins({ APP_ORIGINS, NEXT_PUBLIC_APP_URL } = {}) {
  return [...String(APP_ORIGINS || "").split(","), NEXT_PUBLIC_APP_URL].map(originOf).filter(Boolean);
}

/** Is the request's Origin one of `appOrigins`, or on the request's own Host? */
export function originAllowed(headers, appOrigins = []) {
  const from = originOf(headers.get("origin"));
  if (!from) return false;
  if (appOrigins.map(originOf).includes(from)) return true;
  const host = String(headers.get("host") || "").trim().toLowerCase();
  return Boolean(host) && hostOf(from) === host;
}

function hasBody(headers) {
  const len = headers.get("content-length");
  if (len != null && len !== "" && Number(len) > 0) return true;
  return Boolean(headers.get("transfer-encoding"));
}

const FORBIDDEN = { status: 403, code: "forbidden", message: "This request isn't allowed." };
const UNSUPPORTED = { status: 415, code: "unsupported_media", message: "This request isn't allowed." };

/**
 * @param {{method:string, pathname:string, headers:Headers, appUrl?:string, appOrigins?:string[]}} req
 * @returns {null | {status:number, code:string, message:string}}
 */
export function apiRequestGuard({ method, pathname, headers, appUrl, appOrigins = [] }) {
  const path = String(pathname || "");
  if (!isGuardedApiPath(path)) return null;
  if (!STATE_CHANGING.has(String(method || "").toUpperCase())) return null;
  if (CROSS_SITE_ALLOWED.some((r) => under(path, r))) return null;
  if (isCspReport(method, path, headers)) return null;

  if (headers.get("origin") != null) {
    if (!originAllowed(headers, [...appOrigins, appUrl])) return FORBIDDEN;
  } else if (String(headers.get("sec-fetch-site") || "").toLowerCase() === "cross-site") {
    return FORBIDDEN;
  }

  if (BINARY_ROUTES.some((r) => under(path, r))) return null;
  const type = contentType(headers);
  if (type === "multipart/form-data" && MULTIPART_ROUTES.some((re) => re.test(path))) {
    return headers.get(MULTIPART_HEADER) === "1" ? null : FORBIDDEN;
  }
  if (type ? type !== "application/json" : hasBody(headers)) return UNSUPPORTED;
  return null;
}
