/**
 * Every action the user can trigger, once. The native menu, the keyboard, the
 * command palette and the shortcuts sheet are all built from this list, so
 * they cannot disagree.
 *
 * `keys` uses Electron's accelerator syntax. `global: false` marks a command
 * that a focused text field keeps for itself.
 */
export const COMMANDS = Object.freeze([
  { id: "chat.new", label: "New", group: "File", keys: "CmdOrCtrl+N" }, // asks which kind of chat
  { id: "chat.quick", label: "New quick chat", group: "File" },
  { id: "agentic.new", label: "New agentic chat", group: "File", keys: "CmdOrCtrl+Shift+N" },
  { id: "window.new", label: "Open in new window", group: "File", keys: "CmdOrCtrl+Shift+O" },
  { id: "settings.open", label: "Settings", group: "File", keys: "CmdOrCtrl+," },

  { id: "palette.open", label: "Search", group: "View", keys: "CmdOrCtrl+K" },
  { id: "palette.commands", label: "Command palette", group: "View", keys: "CmdOrCtrl+Shift+P" },
  { id: "sidebar.toggle", label: "Toggle sidebar", group: "View", keys: "CmdOrCtrl+B" },
  { id: "inspector.toggle", label: "Toggle details", group: "View", keys: "CmdOrCtrl+J" },
  { id: "reading.toggle", label: "Toggle wide reading", group: "View", keys: "CmdOrCtrl+Shift+W" },
  { id: "layout.reset", label: "Reset layout", group: "View" },
  { id: "theme.toggle", label: "Switch light or dark theme", group: "View" },

  { id: "go.back", label: "Back", group: "Go", keys: "CmdOrCtrl+[" },
  { id: "go.forward", label: "Forward", group: "Go", keys: "CmdOrCtrl+]" },
  { id: "go.chat", label: "Quick Chat", group: "Go", keys: "CmdOrCtrl+1" },
  { id: "go.agentic", label: "Agentic Chat", group: "Go", keys: "CmdOrCtrl+2" },
  { id: "go.tools", label: "AI Tools", group: "Go", keys: "CmdOrCtrl+3" },
  { id: "go.history", label: "History", group: "Go", keys: "CmdOrCtrl+4" },
  { id: "go.connections", label: "Connected apps", group: "Go", keys: "CmdOrCtrl+5" },
  { id: "go.compare", label: "Compare", group: "Go", keys: "CmdOrCtrl+6" },
  { id: "go.souls", label: "Souls", group: "Go", keys: "CmdOrCtrl+7" },
  { id: "go.library", label: "Library", group: "Go", keys: "CmdOrCtrl+8" },
  { id: "go.feed", label: "Community Feed", group: "Go", keys: "CmdOrCtrl+9" },
  { id: "go.scheduled", label: "Scheduled", group: "Go" },
  { id: "go.notes", label: "Meeting notes", group: "Go" },
  { id: "go.styles", label: "Photo styles", group: "Go" },
  { id: "go.plans", label: "Plans and billing", group: "Go" },
  { id: "go.account", label: "Account", group: "Go" },
  { id: "chat.next", label: "Next chat", group: "Go", keys: "Ctrl+Tab" },
  { id: "chat.previous", label: "Previous chat", group: "Go", keys: "Ctrl+Shift+Tab" },

  { id: "focus.next", label: "Next pane", group: "Focus", keys: "F6" },
  { id: "focus.previous", label: "Previous pane", group: "Focus", keys: "Shift+F6" },
  { id: "focus.composer", label: "Message box", group: "Focus", keys: "CmdOrCtrl+L" },
  { id: "focus.search", label: "Find on this page", group: "Focus", keys: "CmdOrCtrl+F" },
  { id: "model.choose", label: "Choose a model", group: "Focus", keys: "CmdOrCtrl+Shift+M" },
  { id: "chat.stop", label: "Stop answering", group: "Focus", keys: "CmdOrCtrl+." },

  { id: "help.shortcuts", label: "Keyboard shortcuts", group: "Help", keys: "CmdOrCtrl+/" },
]);
export const commandById = (id) => COMMANDS.find((c) => c.id === id) ?? null;

const SHIFTED = { "<": ",", ">": ".", "?": "/", "{": "[", "}": "]" };

/** "CmdOrCtrl+Shift+N" for a keydown event, or "" for a bare modifier. */
export function acceleratorOf(event, mac) {
  const { key } = event;
  if (!key || ["Control", "Shift", "Alt", "Meta", "Dead", "Process", "Unidentified"].includes(key)) return "";
  const primary = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey;
  const name = SHIFTED[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  return [primary && "CmdOrCtrl", other && (mac ? "Ctrl" : "Super"), event.altKey && "Alt", event.shiftKey && "Shift", name].filter(Boolean).join("+");
}

/** Off macOS "Ctrl+Tab" and "CmdOrCtrl+Tab" are the same keys. */
const normal = (keys, mac) => (mac ? keys : keys.replace(/^Ctrl\+/, "CmdOrCtrl+"));
export function commandForEvent(event, mac) {
  const pressed = acceleratorOf(event, mac);
  return pressed ? (COMMANDS.find((c) => c.keys && normal(c.keys, mac) === pressed) ?? null) : null;
}

const MAC = { CmdOrCtrl: "⌘", Ctrl: "⌃", Shift: "⇧", Alt: "⌥", Tab: "⇥" };
export function keysLabel(keys, mac) {
  if (!keys) return "";
  const parts = keys.split("+");
  return mac ? parts.map((p) => MAC[p] ?? p).join("") : parts.map((p) => (p === "CmdOrCtrl" ? "Ctrl" : p)).join("+");
}
