/**
 * What is open over the current screen: settings, plans, or nothing. Neither
 * is a place to go, so opening one never unmounts a chat that is answering.
 */
import { useSyncExternalStore } from "react";
import { getSnapshot, interceptNavigation, navigate } from "@desktop/next/location-store";
import { viewFor } from "./views";

let open = null; // null | { kind: "settings", section, tab } | { kind: "plans", query: URLSearchParams }
const listeners = new Set();
const set = (next) => {
  open = next;
  listeners.forEach((l) => l());
};
/** `section` null means the first one this person can see. */
export const openSettings = (section = null, tab = null) => set({ kind: "settings", section, tab });
export const openPlans = (query = new URLSearchParams()) => set({ kind: "plans", query });
export const closeOverlay = () => open && set(null);
export const useOverlay = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );

const SETTINGS = /^\/(?:settings(?:\/([\w-]+))?|(account)|(desktop)-preferences)\/?$/;
/** The overlay an address stands for, or null when it is a screen. */
export function overlayAt(url) {
  if (/^\/subscription\/?$/.test(url.pathname)) return { kind: "plans", query: url.searchParams };
  const hit = SETTINGS.exec(url.pathname);
  return hit ? { kind: "settings", section: hit[1] ?? hit[2] ?? hit[3] ?? null, tab: url.searchParams.get("tab") } : null;
}

/* `linkOnly`: a plain link was clicked; any other address still loads as links do. */
interceptNavigation((url, linkOnly = false) => {
  const wanted = overlayAt(url);
  if (!wanted) {
    if (!linkOnly) closeOverlay(); // following a link out of one
    return false;
  }
  /* Sign-in sends people back to where they were. If that was plans, there must be a screen under them. */
  if (!viewFor(new URL(getSnapshot().href, url).pathname).sidebar) navigate("/chat", { replace: true });
  set(wanted);
  return true;
});
