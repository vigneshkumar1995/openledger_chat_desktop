/** The application menu, built from the shared command list. */
import { Menu, app } from "electron";
import { COMMANDS, commandById } from "../common/commands.js";

const LABELS = { "chat.new": "New…", "settings.open": "Settings…", "palette.open": "Search…", "palette.commands": "Command palette…" };

export function menuTemplate({ command, openWeb, checkForUpdates, mac = process.platform === "darwin", dev = !app.isPackaged }) {
  const item = (id) => {
    const { label, keys } = commandById(id);
    return { id, label: LABELS[id] ?? label, accelerator: keys, click: () => command({ name: "run", id }) };
  };
  const group = (name, except = []) => COMMANDS.filter((c) => c.group === name && !except.includes(c.id)).map((c) => item(c.id));
  const line = { type: "separator" };
  const updates = { label: "Check for updates…", click: checkForUpdates };
  return [
    ...(mac ? [{ label: "HeyOpen", submenu: [{ role: "about" }, updates, line, item("settings.open"), line, { role: "services" }, line, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, line, { role: "quit" }] }] : []),
    { label: "File", submenu: [...group("File", ["settings.open"]), line, ...(mac ? [] : [item("settings.open"), line]), { role: "close" }, ...(mac ? [] : [{ role: "quit" }])] },
    { role: "editMenu" },
    { label: "View", submenu: [...group("View"), line, { role: "reload" }, ...(dev ? [{ role: "toggleDevTools" }] : []), line, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, line, { role: "togglefullscreen" }] },
    { label: "Go", submenu: [...group("Go"), line, { label: "Focus", submenu: group("Focus") }] },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [...group("Help"), line, { label: "Help center", click: () => openWeb("/help") }, { label: "Privacy Policy", click: () => openWeb("/privacy-policy") }, { label: "Terms of Service", click: () => openWeb("/terms") }, ...(mac ? [] : [line, updates, { role: "about" }])],
    },
  ];
}
export const installMenu = (options) => Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(options)));
