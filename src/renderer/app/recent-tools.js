/** The tools used last on this computer, newest first. */
const KEY = "heyopen:recentTools";
const MAX = 8;
export function recentTools() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((s) => typeof s === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}
export function rememberTool(slug) {
  try {
    localStorage.setItem(KEY, JSON.stringify([slug, ...recentTools().filter((s) => s !== slug)].slice(0, MAX)));
  } catch {
    /* only a convenience */
  }
}
