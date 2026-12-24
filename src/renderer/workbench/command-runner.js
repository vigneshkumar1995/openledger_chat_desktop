/**
 * Runs commands from the native menu, the keyboard and the palette.
 * On some systems one key press reaches both the page and the menu; the second
 * arrival within DOUBLE_MS from the other source is the same press.
 */
import { themeStore } from "@/lib/theme";
import { KIND_AGENTIC, KIND_COMPARE, KIND_QUICK } from "@/lib/chat/unified-history";
import { getSnapshot } from "@desktop/next/location-store";
import { commandForEvent } from "../../common/commands.js";
import { go, openRow, startNew } from "./history/history-provider";
import { layoutStore } from "./layout";
import { cyclePane, focusComposer, focusPageSearch, stopAnswer } from "./focus";
import { openPalette } from "./palette-state";
import { viewFor } from "./views";
import { showNotice } from "./notice";
import { openPlans, openSettings } from "./overlay-state";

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

const NEW = { chat: KIND_QUICK, agentic: KIND_AGENTIC, compare: KIND_COMPARE };
/* Read from the address: the stored mode follows a moment later, and keys can come faster than that. */
function currentMode() {
  const { area } = viewFor(window.location.pathname);
  return Object.hasOwn(NEW, area) ? area : layoutStore.get().mode;
}
function showMode(mode, to) {
  layoutStore.set({ mode });
  go(to);
}

const RUN = {
  "chat.new": () => startNew(NEW[currentMode()]),
  "agentic.new": () => startNew(KIND_AGENTIC),
  "window.new": () => window.heyopen.openWindow(getSnapshot().href),
  "settings.open": () => openSettings(),
  "palette.open": () => openPalette("all"),
  "palette.commands": () => openPalette("commands"),
  "sidebar.toggle": () => layoutStore.set({ sidebarOpen: !layoutStore.get().sidebarOpen }),
  "inspector.toggle": () => layoutStore.set({ inspectorOpen: !layoutStore.get().inspectorOpen }),
  "reading.toggle": () => layoutStore.set({ wide: !layoutStore.get().wide }),
  "layout.reset": () => layoutStore.reset(),
  "theme.toggle": () => themeStore.set(document.documentElement.classList.contains("dark") ? "light" : "dark"),
  "go.back": () => window.history.back(),
  "go.forward": () => window.history.forward(),
  "go.chat": () => showMode("chat", "/chat"),
  "go.agentic": () => showMode("agentic", "/agentic-chat"),
  "go.tools": () => go("/ai-tools"),
  "go.history": () => go("/history"),
  /* From an open comparison this starts the next one, as the web's menu does. */
  "go.compare": () => startNew(KIND_COMPARE),
  "go.souls": () => go("/soul"),
  "go.library": () => go("/library"),
  "go.feed": () => go("/feed"),
  "go.scheduled": () => go("/agentic-chat/scheduled"),
  "go.notes": () => go("/agentic-chat/notes"),
  "go.styles": () => go("/agentic-chat/styles"),
  "go.plans": () => openPlans(),
  "go.account": () => openSettings("account"),
  "go.connections": () => go("/agentic-chat/connectors"),
  "chat.next": () => step(1),
  "chat.previous": () => step(-1),
  "focus.next": () => cyclePane(1),
  "focus.previous": () => cyclePane(-1),
  "focus.composer": focusComposer,
  /* A page with a search box of its own gets it; a chat has none, so search opens. */
  "focus.search": () => focusPageSearch() || openPalette("all"),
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
