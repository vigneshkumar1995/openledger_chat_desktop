/**
 * Runs commands from the native menu, the keyboard and the palette.
 * On some systems one key press reaches both the page and the menu; the second
 * arrival within DOUBLE_MS from the other source is the same press.
 */
import { themeStore } from "@/lib/theme";
import { KIND_AGENTIC, KIND_QUICK } from "@/lib/chat/unified-history";
import { getSnapshot } from "@desktop/next/location-store";
import { commandForEvent } from "../../common/commands.js";
import { go, openRow, startNew } from "./history/history-provider";
import { layoutStore } from "./layout";
import { cyclePane, focusComposer, focusFilter, stopAnswer } from "./focus";
import { openPalette } from "./palette-state";
import { showNotice } from "./notice";

const DOUBLE_MS = 120;
let history = null;
/** The chat list commands act on, kept current by the workbench. */
export const setCommandHistory = (value) => {
  history = value;
};

function step(by) {
  const rows = (history?.rows ?? []).filter((r) => !r.archived);
  if (!rows.length) return;
  const at = rows.findIndex((r) => r.id === history.activeId);
  openRow(rows[at < 0 ? 0 : (at + by + rows.length) % rows.length]);
}

const RUN = {
  "chat.new": () => startNew(KIND_QUICK),
  "agentic.new": () => startNew(KIND_AGENTIC),
  "window.new": () => window.heyopen.openWindow(getSnapshot().href),
  "settings.open": () => go("/settings/general"),
  "palette.open": () => openPalette("all"),
  "palette.commands": () => openPalette("commands"),
  "sidebar.toggle": () => layoutStore.set({ sidebarOpen: !layoutStore.get().sidebarOpen }),
  "inspector.toggle": () => layoutStore.set({ inspectorOpen: !layoutStore.get().inspectorOpen }),
  "reading.toggle": () => layoutStore.set({ wide: !layoutStore.get().wide }),
  "layout.reset": () => layoutStore.reset(),
  "theme.toggle": () => themeStore.set(document.documentElement.classList.contains("dark") ? "light" : "dark"),
  "go.back": () => window.history.back(),
  "go.forward": () => window.history.forward(),
  "go.chat": () => go("/chat"),
  "go.agentic": () => go("/agentic-chat"),
  "go.tools": () => go("/ai-tools"),
  "go.history": () => go("/history"),
  "go.plans": () => go("/subscription"),
  "go.account": () => go("/settings/account"),
  "chat.next": () => step(1),
  "chat.previous": () => step(-1),
  "focus.next": () => cyclePane(1),
  "focus.previous": () => cyclePane(-1),
  "focus.composer": focusComposer,
  "focus.filter": () => {
    layoutStore.set({ sidebarOpen: true });
    requestAnimationFrame(focusFilter);
  },
  "model.choose": () => {
    if (!/^\/(quick-)?chat(\/|$)/.test(window.location.pathname)) go("/chat");
    layoutStore.set({ inspectorOpen: true });
    openInspectorTab("model");
  },
  "chat.stop": stopAnswer,
  "help.shortcuts": () => openPalette("shortcuts"),
};
export const hasCommand = (id) => Object.hasOwn(RUN, id);

/** The inspector listens for this rather than being reached into. */
export const INSPECTOR_TAB_EVENT = "workbench:inspector-tab";
let wantedTab = null;
export const takeInspectorTab = () => {
  const tab = wantedTab;
  wantedTab = null;
  return tab;
};
function openInspectorTab(tab) {
  wantedTab = tab;
  window.dispatchEvent(new CustomEvent(INSPECTOR_TAB_EVENT));
}

let last = { id: "", source: "", at: -Infinity };
export function runCommand(id, source = "app", now = performance.now()) {
  if (!hasCommand(id)) return false;
  if (last.id === id && last.source !== source && now - last.at < DOUBLE_MS) return false;
  last = { id, source, at: now };
  Promise.resolve()
    .then(RUN[id])
    .catch((err) => showNotice(err?.message || "That didn’t work. Try again."));
  return true;
}

export function installKeys(target = window, mac = target.heyopen?.platform === "darwin") {
  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const command = commandForEvent(event, mac);
    if (!command) return;
    /* A dialog keeps the keyboard to itself, except for closing. */
    if (target.document.querySelector("dialog[open], [aria-modal='true']")) return;
    event.preventDefault();
    if (!event.repeat || command.group === "Go") runCommand(command.id, "keys");
  };
  target.addEventListener("keydown", onKeyDown);
  return () => target.removeEventListener("keydown", onKeyDown);
}
