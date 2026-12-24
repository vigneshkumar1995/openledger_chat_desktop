/** Arrow-key movement for the sidebar lists: one tab stop, the arrows move inside. */
export function moveIndex(key, index, count) {
  if (!count) return null;
  if (key === "ArrowDown") return Math.min(count - 1, index + 1);
  if (key === "ArrowUp") return Math.max(0, index - 1);
  if (key === "PageDown") return Math.min(count - 1, index + 10);
  if (key === "PageUp") return Math.max(0, index - 10);
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** For a container whose items carry data-item: focuses the next one. Returns true when it handled the key. */
export function moveFocus(event) {
  const items = [...event.currentTarget.querySelectorAll("[data-item]")];
  const next = moveIndex(event.key, items.indexOf(document.activeElement), items.length);
  if (next === null) return false;
  event.preventDefault();
  items[next].focus();
  return true;
}
export const focusFirstItem = (root) => root?.querySelector("[data-item][tabindex='0'], [data-item]")?.focus();
