/**
 * Which client sent a request: the native app marks every call with
 * `platform: mobile` and `os: ios|android` (`x-client-platform: mobile` is also
 * accepted); browsers send none of these, so anything else is the web app. Client-asserted, so this keeps the official app from serving
 * content the store policy forbids; it is not a security boundary.
 * Edge-safe, no imports.
 */

export const CLIENT_PLATFORM_HEADER = "x-client-platform";
export const MOBILE = "mobile";
export const WEB = "web";

const MOBILE_SIGNALS = Object.freeze([
  [CLIENT_PLATFORM_HEADER, new Set([MOBILE])],
  ["platform", new Set([MOBILE])],
  ["os", new Set(["ios", "android"])],
]);

/** @returns {"mobile"|"web"} */
export function platformFrom(req) {
  const says = ([name, values]) => {
    const raw = req?.headers?.get?.(name);
    return typeof raw === "string" && values.has(raw.trim().toLowerCase());
  };
  return MOBILE_SIGNALS.some(says) ? MOBILE : WEB;
}

export function isMobileRequest(req) {
  return platformFrom(req) === MOBILE;
}

/** The header to forward upstream (Studio, the harness): only a mobile request carries one. */
export function platformHeaders(platform) {
  return platform === MOBILE ? { [CLIENT_PLATFORM_HEADER]: MOBILE } : {};
}

/** What the app is told when the gateway or a route refuses something for the app. */
export const IN_APP_UNAVAILABLE_MESSAGE = "This isn't available in the app.";

/** The code every route refuses a mobile request for an uncensored feature with. */
export const NOT_AVAILABLE_ON_MOBILE = "not_available_on_mobile";

/** The 403 for an uncensored model named from the app (classic chat, council). `error` is the field those clients read. */
export function modelNotAvailableOnMobile() {
  const message = "This model isn't available in the app.";
  return Response.json({ code: NOT_AVAILABLE_ON_MOBILE, message, error: message }, { status: 403 });
}
