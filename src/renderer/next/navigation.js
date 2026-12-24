/** Desktop implementation of `next/navigation`, on location-store.js. */
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { getSnapshot, navigate, subscribe } from "./location-store";

export class NavigationSignal extends Error {
  constructor(kind, href) {
    super(`navigation:${kind}`);
    this.kind = kind;
    this.href = href;
  }
}
export const notFound = () => {
  throw new NavigationSignal("not-found");
};
export const redirect = (href) => {
  throw new NavigationSignal("redirect", href);
};
export const permanentRedirect = redirect;
export const unstable_rethrow = (err) => {
  if (err instanceof NavigationSignal) throw err;
};

/** router.refresh(): on the web it re-renders the server layout. Here, whatever that layout supplied registers itself. */
const refreshers = new Set();
export function onRefresh(fn) {
  refreshers.add(fn);
  return () => refreshers.delete(fn);
}

const router = Object.freeze({
  push: (href) => navigate(href),
  replace: (href) => navigate(href, { replace: true }),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => refreshers.forEach((fn) => fn()),
  prefetch: () => {},
});
export const useRouter = () => router;

const useHref = () => useSyncExternalStore(subscribe, () => getSnapshot().href);
export const usePathname = () => new URL(useHref(), window.location.origin).pathname;
export function useSearchParams() {
  const search = new URL(useHref(), window.location.origin).search;
  return useMemo(() => new URLSearchParams(search), [search]);
}

export const ParamsContext = createContext({});
export const useParams = () => useContext(ParamsContext);
export const useSelectedLayoutSegment = () => null;
export const useServerInsertedHTML = () => {};
