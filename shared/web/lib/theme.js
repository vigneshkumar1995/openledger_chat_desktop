/**
 * Theme store (client)
 * ------------------------------------------------------------------
 * Holds the user's PREFERENCE ("light" | "dark" | "system") and the
 * RESOLVED theme actually painted ("light" | "dark"). They differ only
 * under "system", which follows the OS and updates live when the OS
 * flips.
 *
 * Applying a theme toggles the `.dark` class on <html> (which flips all
 * the Ethos CSS-variable tokens) and persists the PREFERENCE — storing
 * the resolved value instead would freeze "system" at whatever the OS
 * happened to be that day.
 *
 * The no-flash script in app/layout.js reads the same key and applies
 * the same rule before first paint; keep the two in sync.
 */

"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY } from "@/lib/theme-init-script";

const DARK_QUERY = "(prefers-color-scheme: dark)";

let preference = "dark";
let resolved = "dark";
let booted = false;
const listeners = new Set();

const systemPrefersDark = () =>
  typeof window !== "undefined" && window.matchMedia?.(DARK_QUERY).matches;

const resolve = (pref) =>
  pref === "system" ? (systemPrefersDark() ? "dark" : "light") : pref;

function apply(pref, { persist = true } = {}) {
  if (pref !== "light" && pref !== "dark" && pref !== "system") return;
  preference = pref;
  resolved = resolve(pref);

  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", resolved === "dark");
    document.documentElement.dataset.theme = pref;
  }
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      /* storage may be unavailable */
    }
  }
  listeners.forEach((l) => l());
}

function readQueryTheme() {
  try {
    const q = new URLSearchParams(window.location.search).get("theme");
    if (q === "light" || q === "dark" || q === "system") return q;
  } catch {
    /* ignore */
  }
  return null;
}

function readStoredTheme() {
  try {
    const s = localStorage.getItem(THEME_STORAGE_KEY);
    if (s === "light" || s === "dark" || s === "system") return s;
  } catch {
    /* ignore */
  }
  return null;
}

function readDomTheme() {
  if (typeof document === "undefined") return null;
  const data = document.documentElement.dataset.theme;
  if (data === "light" || data === "dark" || data === "system") return data;
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function syncThemeFromEnvironment() {
  if (typeof window === "undefined") return preference;
  const handoff = readQueryTheme();
  const stored = readStoredTheme();
  const fromDom = readDomTheme();
  const next = handoff || stored || fromDom || "dark";
  if (next !== preference || resolve(next) !== resolved || !booted) {
    apply(next, { persist: Boolean(handoff) });
    booted = true;
  }
  return preference;
}

if (typeof window !== "undefined") {
  syncThemeFromEnvironment();
  if (window.matchMedia) {
    window.matchMedia(DARK_QUERY).addEventListener?.("change", () => {
      if (preference === "system") apply("system");
    });
  }
}

export const themeStore = {
  get: () => preference,
  getResolved: () => resolved,
  set: (pref) => apply(pref),
  toggle: () => apply(resolved === "dark" ? "light" : "dark"),
  syncFromUrl: () => syncThemeFromEnvironment(),
  subscribe: (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/**
 * @returns {[string, Function, Function, string]}
 *   [preference, setTheme, toggleTheme, resolvedTheme]
 */
export function useTheme() {
  const theme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.get,
    () => "dark",
  );
  const resolvedTheme = useSyncExternalStore(
    themeStore.subscribe,
    themeStore.getResolved,
    () => "dark",
  );

  useLayoutEffect(() => {
    syncThemeFromEnvironment();
  }, []);

  return [theme, themeStore.set, themeStore.toggle, resolvedTheme];
}

export function MobileThemeHandoff({ initialTheme = null } = {}) {
  useLayoutEffect(() => {
    const t = String(initialTheme || "").trim().toLowerCase();
    if (t === "light" || t === "dark" || t === "system") {
      themeStore.set(t);
      return;
    }
    syncThemeFromEnvironment();
  }, [initialTheme]);

  useTheme();
  return null;
}
