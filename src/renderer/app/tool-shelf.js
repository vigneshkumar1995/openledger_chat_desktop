/** The tools someone keeps at hand: pinned by them, and used last. Kept on this computer. */
import { useSyncExternalStore } from "react";
import { recentTools } from "./recent-tools";

const PINS = "heyopen:pinnedTools";
const RECENT = "heyopen:recentTools";
export const MAX_PINS = 12;

const read = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(PINS));
    return Array.isArray(saved) ? saved.filter((s) => typeof s === "string").slice(0, MAX_PINS) : [];
  } catch {
    return [];
  }
};
let shelf = null;
const listeners = new Set();
const load = () => ({ pinned: read(), recent: recentTools() });
const current = () => (shelf ??= load());
const changed = () => {
  shelf = load();
  listeners.forEach((l) => l());
};
const write = (pins) => {
  try {
    localStorage.setItem(PINS, JSON.stringify(pins));
  } catch {
    /* only a convenience */
  }
  changed();
};
/** @returns {boolean} false when there is no room for another pin */
export function togglePin(slug) {
  const { pinned } = load();
  if (pinned.includes(slug)) write(pinned.filter((s) => s !== slug));
  else if (pinned.length >= MAX_PINS) return false;
  else write([...pinned, slug]);
  return true;
}
/** After rememberTool, or a change in another window. */
export const refreshShelf = changed;
if (typeof window !== "undefined") window.addEventListener("storage", (e) => [PINS, RECENT].includes(e.key) && changed());

/** For someone who hasn't used many tools yet: one of each main kind. */
const STARTERS = ["ai-writer", "ai-image-generator", "background-remover", "ai-summarizer", "ai-presentation-maker", "ai-photo-editor"];
/** The slugs an empty chat offers: pinned, then last used, then the starters, up to `count` and none twice. */
export const toolsAtHand = ({ pinned, recent }, count = STARTERS.length) => [...new Set([...pinned, ...recent, ...STARTERS])].slice(0, count);

export const useToolShelf = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, current);
