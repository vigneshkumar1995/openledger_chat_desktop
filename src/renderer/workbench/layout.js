/** Pane sizes: what the user chose, and what fits the window right now. */
import { useSyncExternalStore } from "react";

export const LIMITS = Object.freeze({
  sidebar: { min: 256, // the window controls fit beside the macOS buttons
    max: 420, initial: 272 },
  inspector: { min: 240, max: 520, initial: 300 },
  toolForm: { min: 25, max: 70, initial: 40 }, // percent of the tool workspace
});
const MAIN_MIN = 380;
export const DEFAULT_LAYOUT = Object.freeze({
  sidebar: LIMITS.sidebar.initial,
  inspector: LIMITS.inspector.initial,
  toolForm: LIMITS.toolForm.initial,
  sidebarOpen: true,
  inspectorOpen: false,
  wide: false,
  mode: "chat", // which chat "New" starts: "chat" (Quick) or "agentic"
  last: "sidebar", // the pane asked for most recently wins when only one fits
});

export const clamp = (value, { min, max }) => Math.min(max, Math.max(min, Math.round(value)));

export function cleanLayout(saved) {
  const next = { ...DEFAULT_LAYOUT };
  for (const [key, limit] of Object.entries(LIMITS)) if (Number.isFinite(saved?.[key])) next[key] = clamp(saved[key], limit);
  for (const key of ["sidebarOpen", "inspectorOpen", "wide"]) if (typeof saved?.[key] === "boolean") next[key] = saved[key];
  if (saved?.mode === "agentic") next.mode = "agentic";
  return next;
}

/**
 * Widths to draw at this window width. The main area always keeps MAIN_MIN:
 * panes give up spare width first, then the pane used less recently hides.
 * The user's own sizes are untouched, so they come back in a larger window.
 */
export function fitLayout(layout, width, { sidebar = true, inspector = true } = {}) {
  let left = sidebar && layout.sidebarOpen ? layout.sidebar : 0;
  let right = inspector && layout.inspectorOpen ? layout.inspector : 0;
  const room = width - MAIN_MIN;
  if (left + right > room && right) right = Math.max(LIMITS.inspector.min, room - left);
  if (left + right > room && left) left = Math.max(LIMITS.sidebar.min, room - right);
  if (left + right > room && left && right) {
    if (layout.last === "inspector") left = 0;
    else right = 0;
  }
  if (left > room) left = room >= LIMITS.sidebar.min ? room : 0;
  if (right > room) right = room >= LIMITS.inspector.min ? room : 0;
  return { sidebar: left, inspector: right };
}

const KEY = "heyopen:layout";
function read() {
  try {
    return cleanLayout(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}
let state = null;
const listeners = new Set();
export const layoutStore = {
  get: () => (state ??= read()),
  set(patch) {
    const last = patch.inspectorOpen ? "inspector" : patch.sidebarOpen ? "sidebar" : layoutStore.get().last;
    state = { ...cleanLayout({ ...layoutStore.get(), ...patch }), last };
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* the layout still works, it just isn't remembered */
    }
    listeners.forEach((l) => l());
  },
  reset: () => layoutStore.set({ ...DEFAULT_LAYOUT, mode: layoutStore.get().mode }),
  subscribe(l) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
export const useLayout = () => useSyncExternalStore(layoutStore.subscribe, layoutStore.get);
