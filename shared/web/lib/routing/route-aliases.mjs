/**
 * Addresses typed from the sidebar's names (user, 2026-12-18): each one
 * shows the real page WITHOUT redirecting, so the address bar keeps
 * /quick-chat, /community-feed or /compare-mode.
 *
 * ⚠️ THEY ARE REAL ROUTES (app/quick-chat, app/compare-mode,
 * app/community-feed), each re-exporting its page. They were next.config
 * rewrites first, and every menu click to them was a FULL PAGE RELOAD:
 * the client router's background request for a rewritten address got a
 * 404, so it fell back to loading the whole document. Do not go back to
 * rewrites.
 *
 * Exact addresses only. Anything that reads the address bar (the sidebar
 * highlight, the live-chat button) must treat an alias as its page:
 * call canonicalPath(). Quick Chat and Compare still write /chat/<id> and
 * /compare/<id> once a conversation starts; that is their own URL sync.
 *
 * Import-free: client code and tests load it.
 */
export const QUICK_CHAT_ALIAS = "/quick-chat";
export const FEED_ALIAS = "/community-feed";
export const COMPARE_ALIAS = "/compare-mode";

/* The sidebar menu, and the new-chat buttons of Quick Chat and Compare,
   open these addresses (user, 2026-12-18). */
export const ROUTE_ALIASES = Object.freeze({
  [QUICK_CHAT_ALIAS]: "/chat",
  [FEED_ALIAS]: "/feed",
  [COMPARE_ALIAS]: "/compare",
});

/** The page an address shows: an alias becomes its real path; anything else is returned as is. */
export function canonicalPath(pathname) {
  if (typeof pathname !== "string") return pathname;
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return Object.hasOwn(ROUTE_ALIASES, trimmed) ? ROUTE_ALIASES[trimmed] : pathname;
}
