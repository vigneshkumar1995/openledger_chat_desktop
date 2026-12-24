/**
 * The desktop router's state, with the two notions of "where we are" that
 * the shared screens rely on (they were written for the Next.js App Router):
 *
 *   location   what the address says: changes on every history change,
 *              including a component's own history.pushState/replaceState.
 *              usePathname() and useSearchParams() read it.
 *   route      which screen is mounted, with which params: changes only on
 *              a real navigation (Link, router.push, Back to another screen).
 *
 * The split matters. A new chat becomes /chat/<id> with replaceState while
 * its answer is still streaming; if that changed the route, the screen would
 * remount and the stream would be lost.
 */
import { isWebsitePath } from "../../common/web-paths.js";

const STATE_KEY = "__heyopenRoute";
const listeners = new Set();
const here = () => window.location.pathname + window.location.search + window.location.hash;
const routeOf = (state) => (state && typeof state === "object" && typeof state[STATE_KEY] === "string" ? state[STATE_KEY] : null);

const nativePush = window.history.pushState.bind(window.history);
const nativeReplace = window.history.replaceState.bind(window.history);

/* A fresh load starts from the address. The saved route belongs to the page before it: after a
   reload of /chat/<id> it would still say /chat, and the chat would come up empty. */
let snapshot = { href: here(), route: window.location.pathname + window.location.search };

function commit(route) {
  const next = { href: here(), route };
  if (next.href === snapshot.href && next.route === snapshot.route) return;
  snapshot = next;
  listeners.forEach((l) => l());
}

const withRoute = (state, route) => ({ ...(state && typeof state === "object" ? state : {}), [STATE_KEY]: route });

let installed = false;
export function installHistory() {
  if (installed) return;
  installed = true;
  nativeReplace(withRoute(window.history.state, snapshot.route), "", here());
  window.history.pushState = (state, unused, url) => {
    nativePush(withRoute(state, snapshot.route), unused, url);
    commit(snapshot.route);
  };
  window.history.replaceState = (state, unused, url) => {
    nativeReplace(withRoute(state, snapshot.route), unused, url);
    commit(snapshot.route);
  };
  window.addEventListener("popstate", (e) => commit(routeOf(e.state) ?? here()));
  window.addEventListener("hashchange", () => commit(snapshot.route));
  /* Shared screens link to plans with a plain <a>, which would reload the window and lose the chat in it. */
  document.addEventListener("click", (e) => {
    const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target === "_blank") return;
    const url = new URL(link.href, window.location.href);
    if (url.origin === window.location.origin && intercept?.(url, true)) e.preventDefault();
  });
}

/**
 * Settings and plans are dialogs over the current screen, not places to go.
 * workbench/overlay-state.js takes their addresses here, before the route changes.
 */
let intercept = null;
export const interceptNavigation = (fn) => {
  intercept = fn;
};

export function navigate(href, { replace = false } = {}) {
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) {
    window.open(url.href, "_blank", "noopener");
    return;
  }
  if (intercept?.(url)) return;
  if (isWebsitePath(url.pathname)) {
    window.open(__WEB_ORIGIN__ + url.pathname + url.search + url.hash, "_blank", "noopener");
    return;
  }
  const target = url.pathname + url.search + url.hash;
  const route = url.pathname + url.search;
  (replace ? nativeReplace : nativePush)(withRoute(null, route), "", target);
  commit(route);
}

export const getSnapshot = () => snapshot;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
