/**
 * heyopen:// links. The scheme and the checkout/account shapes are the ones the
 * backend already uses for the mobile app (lib/billing/app-return.js).
 * Every link is untrusted: it can move the app to a known place, never act.
 */
export const LINK_SCHEME = "heyopen";
const OPENABLE = /^\/(chat|agentic-chat|ai-tools|history|settings|account|subscription)(\/[\w.~-]{1,160}){0,2}$/;

/** @returns {null | {type:"oauth",params} | {type:"checkout",status} | {type:"open",to}} */
export function parseDeepLink(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    return null;
  }
  if (url.protocol !== `${LINK_SCHEME}:` || raw.length > 4096) return null;
  const host = url.hostname || url.pathname.replace(/^\/+/, "").split("/")[0];
  if (host === "sso-callback") return { type: "oauth", params: url.searchParams };
  if (host === "checkout") {
    const status = url.searchParams.get("status");
    return status === "success" || status === "cancelled" ? { type: "checkout", status } : null;
  }
  if (host === "open") return OPENABLE.test(url.pathname) ? { type: "open", to: url.pathname } : null;
  return null;
}
export const deepLinkIn = (argv) => argv.find((a) => typeof a === "string" && a.startsWith(`${LINK_SCHEME}://`)) ?? null;
