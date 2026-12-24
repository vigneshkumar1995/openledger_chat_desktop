/**
 * Selecting and moving through a page's items, the way a file manager does:
 * click, Ctrl/⌘-click, Shift-click, arrows, Space, Enter, Delete, select all,
 * copy, and a native menu. The page only says what each of them does.
 */
import { useMemo, useRef, useState } from "react";
import { nextBox } from "./geometry";
import { moveIndex } from "../workbench/list-keys";
import { selectWith } from "../workbench/history/history-model";

const NONE = Object.freeze({ selected: new Set(), anchor: null });
const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * @param {object[]} items
 * @param {object} p
 * @param {(item) => string} p.keyOf
 * @param {boolean} [p.grid]       arrows move by sight in both directions
 * @param {(item, {newWindow}) => void} p.onOpen
 * @param {(item) => void} [p.onPreview]   Space; without it Space selects
 * @param {(items) => void} [p.onMenu] [p.onDelete] [p.onCopy]
 * @param {(event, item) => boolean} [p.onKey]  a page's own keys, first
 */
export function useCollection(items, { keyOf, grid = false, onOpen, onPreview, onMenu, onDelete, onCopy, onKey }) {
  const root = useRef(null);
  const [pick, setPick] = useState(NONE);
  const [cursor, setCursor] = useState(null);
  const keys = useMemo(() => items.map((i) => String(keyOf(i))), [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = items.filter((_, i) => pick.selected.has(keys[i]));
  const at = keys.indexOf(cursor);
  const current = at >= 0 && pick.selected.has(cursor) ? items[at] : (selected[0] ?? null);

  const focusKey = (key) => root.current?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
  const select = (key, options) => {
    setPick((p) => selectWith({ keys, ...p }, key, options));
    setCursor(key);
  };
  const clear = () => setPick(NONE);
  /* Acting on an item outside the selection acts on that item alone, as file managers do. */
  const targets = (item, key) => (pick.selected.has(key) ? selected : [item]);

  const step = (key, index) => {
    if (!grid || !ARROWS.has(key)) return moveIndex(key, index, keys.length);
    const boxes = keys.map((k) => root.current.querySelector(`[data-key="${CSS.escape(k)}"]`)?.getBoundingClientRect() ?? { left: -1e9, top: -1e9, width: 0, height: 0 });
    return nextBox(boxes, index, key) ?? (key === "ArrowRight" ? Math.min(keys.length - 1, index + 1) : key === "ArrowLeft" ? Math.max(0, index - 1) : index);
  };
  const onKeyDown = (e, item, key) => {
    if (e.target !== e.currentTarget) return; // a button or field inside the item
    const primary = e.metaKey || e.ctrlKey;
    const letter = e.key.toLowerCase();
    if (onKey?.(e, item)) return e.preventDefault();
    const next = primary ? null : step(e.key, keys.indexOf(key));
    if (next !== null) {
      select(keys[next], { range: e.shiftKey });
      focusKey(keys[next]);
    } else if (e.key === " ") (onPreview ? onPreview(item) : select(key, { toggle: true }));
    else if (e.key === "Enter") onOpen?.(item, { newWindow: primary });
    else if (primary && letter === "a") setPick({ selected: new Set(keys), anchor: key });
    else if (primary && letter === "c" && onCopy && !window.getSelection()?.toString()) onCopy(targets(item, key));
    else if (e.key === "Escape" && pick.selected.size) clear();
    else if (onDelete && (e.key === "Delete" || (e.key === "Backspace" && e.metaKey))) onDelete(targets(item, key));
    else if (onMenu && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) onMenu(targets(item, key));
    else return undefined;
    return e.preventDefault();
  };

  return {
    selected,
    current,
    clear,
    select: (item) => select(String(keyOf(item))),
    focus: () => keys.length && focusKey(at >= 0 ? cursor : keys[0]),
    /** For the element around the items: a click beside them clears the selection. */
    rootProps: { ref: root, onMouseDown: (e) => !e.target.closest("[data-key]") && clear() },
    itemProps: (item) => {
      const key = String(keyOf(item));
      return {
        "data-key": key,
        "data-item": "",
        "aria-selected": pick.selected.has(key),
        tabIndex: key === (at >= 0 ? cursor : keys[0]) ? 0 : -1,
        onClick: (e) => select(key, { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey }),
        onDoubleClick: (e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && onOpen?.(item, { newWindow: false }),
        onKeyDown: (e) => onKeyDown(e, item, key),
        onContextMenu: (e) => {
          if (!onMenu) return;
          e.preventDefault();
          if (!pick.selected.has(key)) select(key);
          onMenu(targets(item, key));
        },
      };
    },
  };
}
