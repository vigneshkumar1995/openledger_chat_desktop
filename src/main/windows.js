/** The app's windows, and what they may open or navigate to. */
import path from "node:path";
import { BrowserWindow, Menu, clipboard, dialog, screen, shell } from "electron";
import { isWebsitePath } from "../common/web-paths.js";
import { APP_ORIGIN } from "./app-protocol.js";

export const PARTITION = "persist:heyopen";
const MIN = { width: 640, height: 480 };
const DEFAULT = { width: 1360, height: 880 };
const MAX_WINDOWS = 12;
const CHECKOUT_HOST = /(^|\.)(stripe\.com|checkout\.[\w-]+\.\w+)$/i;

/** A saved position is used only if a screen still shows it. */
export function usableBounds(saved, displays) {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return DEFAULT;
  const visible = displays.some(({ workArea: a }) => saved.x < a.x + a.width - 80 && saved.x + saved.width > a.x + 80 && saved.y >= a.y - 10 && saved.y < a.y + a.height - 80);
  const size = { width: Math.max(MIN.width, saved.width), height: Math.max(MIN.height, saved.height) };
  return visible ? { x: saved.x, y: saved.y, ...size } : size;
}

/** @returns {"app" | "web" | "external" | "blocked"} */
export function classifyUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "blocked";
  }
  if (url.origin === APP_ORIGIN || raw.startsWith(`${APP_ORIGIN}/`)) return isWebsitePath(url.pathname) ? "web" : "app";
  return ["https:", "mailto:"].includes(url.protocol) ? "external" : "blocked";
}

export function createWindowManager({ config, prefs, log, isQuitting, onStay = () => {}, saveAs }) {
  const open = new Set();
  let checkoutOpened = false;

  /** The window in front, or the one used last. A Set keeps insertion order; focusing re-inserts. */
  const current = () => [...open].at(-1) ?? null;

  function openOutside(raw) {
    const kind = classifyUrl(raw);
    if (kind === "blocked") return log.warn("blocked link", raw.slice(0, 120));
    const url = new URL(raw);
    if (CHECKOUT_HOST.test(url.hostname)) checkoutOpened = true;
    return shell.openExternal(kind === "external" ? url.href : config.webOrigin + url.pathname + url.search + url.hash);
  }

  /** Connecting an app (Slack, Notion…) ends on our own API, which must see this session's cookie. */
  function openConnector(win, raw) {
    const child = new BrowserWindow({ parent: win, width: 560, height: 760, title: "Connect an app", autoHideMenuBar: true, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    child.webContents.setWindowOpenHandler(({ url }) => (void openOutside(url), { action: "deny" }));
    const finish = (_event, url) => {
      const at = new URL(url);
      if (at.origin !== config.webOrigin || at.pathname.startsWith("/api/")) return;
      child.close();
      if (!win.isDestroyed()) void win.loadURL(`${APP_ORIGIN}/agentic-chat/connectors${at.search}`);
    };
    child.webContents.on("did-redirect-navigation", ({ url }) => finish(null, url));
    child.webContents.on("did-navigate", finish);
    void child.loadURL(raw);
  }

  /** @param {string} to the in-app address the new window starts on */
  function create(to = "/") {
    const mac = process.platform === "darwin";
    const before = current();
    const bounds = usableBounds(before ? before.getNormalBounds() : prefs.getState("bounds"), screen.getAllDisplays());
    /* A second window steps down and right, so it never hides the first exactly. */
    if (before && Number.isFinite(bounds.x)) Object.assign(bounds, { x: bounds.x + 28, y: bounds.y + 28 });
    const win = new BrowserWindow({
      ...bounds,
      minWidth: MIN.width,
      minHeight: MIN.height,
      show: false,
      title: "HeyOpen",
      backgroundColor: prefs.getState("theme") === "light" ? "#f5f4f0" : "#0f0f10",
      titleBarStyle: mac ? "hiddenInset" : "default",
      ...(mac ? { trafficLightPosition: { x: 16, y: 16 } } : { autoHideMenuBar: true }),
      webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
    });
    open.add(win);
    const { webContents } = win;
    win.on("focus", () => {
      open.delete(win);
      open.add(win);
    });
    webContents.setWindowOpenHandler(({ url }) => {
      if (classifyUrl(url) === "app") win.webContents.send("app:command", { name: "navigate", to: url.slice(APP_ORIGIN.length) });
      else void openOutside(url);
      return { action: "deny" };
    });
    const guard = (event) => {
      if (event.isMainFrame === false || classifyUrl(event.url) === "app") return;
      event.preventDefault();
      const fromConnectors = new URL(webContents.getURL()).pathname.startsWith("/agentic-chat/connectors");
      if (fromConnectors && classifyUrl(event.url) === "external" && event.url.startsWith("https:")) openConnector(win, event.url);
      else void openOutside(event.url);
    };
    webContents.on("will-navigate", guard);
    webContents.on("will-redirect", guard);
    /* The page asks to stay while an answer is being written. A browser would put the question itself; Electron
       only refuses to close, so without this Quit does nothing and says nothing. It must be answered at once. */
    webContents.on("will-prevent-unload", (event) => {
      win.show();
      const choice = dialog.showMessageBoxSync(win, { type: "question", message: "An answer is still being written", detail: "If you leave now, it may be lost.", buttons: ["Leave", "Stay"], defaultId: 1, cancelId: 1, noLink: true });
      if (choice === 0) event.preventDefault(); // allows the page to close
      else onStay();
    });
    webContents.on("context-menu", (_e, params) => contextMenu(webContents, params, saveAs));
    webContents.on("render-process-gone", (_e, details) => {
      log.error("window crashed", details.reason);
      if (details.reason !== "clean-exit" && !isQuitting()) webContents.reload();
    });
    const save = () => !win.isMinimized() && !win.isFullScreen() && prefs.setState("bounds", win.getNormalBounds());
    win.on("close", (event) => {
      save();
      /* Only the last window stays behind in the tray; the others really close. */
      if (isQuitting() || open.size > 1 || !prefs.get().closeToTray) return;
      event.preventDefault();
      win.hide();
    });
    win.on("closed", () => open.delete(win));
    win.once("ready-to-show", () => !win.isDestroyed() && win.show());
    void win.loadURL(APP_ORIGIN + to);
    return win;
  }

  function show() {
    const w = current() ?? create();
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    return w;
  }
  return {
    create,
    show,
    current,
    /** A second window on one of our own addresses. */
    openAt(to) {
      if (typeof to !== "string" || !/^\/(?!\/)/.test(to) || to.length > 2048 || classifyUrl(APP_ORIGIN + to) !== "app") throw new Error("That address can’t open in a window.");
      if (open.size >= MAX_WINDOWS) throw new Error("Too many windows are open. Close one first.");
      return create(to);
    },
    send: (channel, payload) => current()?.webContents.send(channel, payload),
    broadcast: (channel, payload) => open.forEach((w) => w.webContents.send(channel, payload)),
    openOutside,
    takeCheckoutFlag: () => {
      const was = checkoutOpened;
      checkoutOpened = false;
      return was;
    },
  };
}

function contextMenu(webContents, params, saveAs) {
  const { editFlags: can, isEditable, linkURL, mediaType, selectionText } = params;
  const items = [
    ...params.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => webContents.replaceMisspelling(word) })),
    ...(params.dictionarySuggestions.length ? [{ type: "separator" }] : []),
    ...(linkURL && classifyUrl(linkURL) === "external" ? [{ label: "Copy link", click: () => clipboard.writeText(linkURL) }] : []),
    ...(mediaType === "image" ? [{ label: "Copy image", click: () => webContents.copyImageAt(params.x, params.y) }, { label: "Save image as…", click: () => saveAs(webContents, params.srcURL) }] : []),
    ...(isEditable ? [{ role: "cut", enabled: can.canCut }, { role: "copy", enabled: can.canCopy }, { role: "paste", enabled: can.canPaste }, { role: "selectAll" }] : selectionText ? [{ role: "copy" }] : []),
  ];
  if (items.length) Menu.buildFromTemplate(items).popup();
}
