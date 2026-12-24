/** Keyboard focus between panes, and the two controls that live inside shared chat screens. */
import { focusFirstItem } from "./list-keys";

const visible = (el) => Boolean(el?.getClientRects().length);
const pane = (name) => document.querySelector(`[data-pane="${name}"]`);

export function focusComposer() {
  const box = [...document.querySelectorAll('[data-pane="main"] textarea, [data-pane="main"] [contenteditable="true"]')].filter(visible).at(-1);
  (box ?? pane("main"))?.focus();
  return Boolean(box);
}
export function focusPageSearch() {
  const box = [...document.querySelectorAll(".wb [data-page-search]")].find(visible);
  box?.focus();
  box?.select();
  return Boolean(box);
}

const ENTER = {
  sidebar: () => focusFirstItem(pane("sidebar")),
  /* A list gets the focus on its current item, a chat on its message box. */
  main: () => {
    const item = [...pane("main").querySelectorAll('[data-item][tabindex="0"]')].find(visible);
    if (item) item.focus();
    else focusComposer();
  },
  inspector: () => pane("inspector").querySelector("[data-item][tabindex='0'], button, input")?.focus(),
};
export function cyclePane(by) {
  const open = Object.keys(ENTER).filter((name) => visible(pane(name)));
  const at = open.findIndex((name) => pane(name).contains(document.activeElement));
  const next = at < 0 ? (by > 0 ? 0 : open.length - 1) : (at + by + open.length) % open.length;
  ENTER[open[next]]?.();
}

/**
 * The stop button of the answer on screen. The shared composers own the run,
 * so this presses their button, found by its icon because its label is
 * translated. tests/e2e covers both chats: if the web app changes the icon, a
 * test fails rather than the shortcut going quiet.
 */
export function stopAnswer() {
  const button = document.querySelector('[data-pane="main"] button:has(> svg.lucide-square)');
  button?.click();
  return Boolean(button);
}
