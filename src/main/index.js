/** Main process entry: one instance, one session, any number of windows. */
import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, nativeImage, nativeTheme, net, powerMonitor, protocol, session, shell } from "electron";
import { IPC } from "../common/ipc.js";
import { UNREACHABLE } from "../common/connection.js";
import { cleanConfirm, cleanMenuItems } from "../common/menu-items.js";
import { APP_ORIGIN, SCHEME, SCHEME_PRIVILEGES, createProtocolHandler } from "./app-protocol.js";
import { createAuthService } from "./auth/auth-service.js";
import { readConfig } from "./config.js";
import { createConnection } from "./connection.js";
import { createDownloads } from "./downloads.js";
import { LINK_SCHEME, deepLinkIn, parseDeepLink } from "./deep-links.js";
import { createLog } from "./log.js";
import { installMenu } from "./menu.js";
import { createPreferences } from "./preferences.js";
import { createUpdater } from "./updater.js";
import { PARTITION, createWindowManager } from "./windows.js";

const MARKER_COOKIE = "ethos_signed_in";
const LANGUAGE_COOKIE = "heyopen_lang";
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000;

if (!app.isPackaged && process.env.HEYOPEN_USER_DATA) app.setPath("userData", process.env.HEYOPEN_USER_DATA);
protocol.registerSchemesAsPrivileged([SCHEME_PRIVILEGES]);
app.enableSandbox();

if (!app.requestSingleInstanceLock()) app.quit();
else void run().catch(fatal);

function fatal(err) {
  dialog.showErrorBox("HeyOpen couldn’t start", String(err?.message || err));
  app.exit(1);
}

async function run() {
  const log = createLog(app.getPath("logs"));
  process.on("uncaughtException", (err) => log.error("uncaught", err));
  process.on("unhandledRejection", (err) => log.error("unhandled", err));

  const config = readConfig();
  const prefs = createPreferences(path.join(app.getPath("userData"), "desktop.json"));
  let quitting = false;
  let tray = null;
  let marker = "";
  let downloads = null;
  let pendingLink = deepLinkIn(process.argv);

  registerLinkScheme();
  const windows = createWindowManager({ config, prefs, log, isQuitting: () => quitting, onStay: () => (quitting = false), saveAs: (contents, url) => downloads.saveAs(contents, url) });
  const command = (c) => {
    windows.show();
    windows.send(IPC.COMMAND, c);
  };

  app.on("second-instance", (_e, argv) => {
    windows.show();
    followLink(deepLinkIn(argv));
  });
  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (app.isReady()) followLink(url);
    else pendingLink = url;
  });
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("web-contents-created", (_e, contents) => contents.on("will-attach-webview", (e) => e.preventDefault()));

  await app.whenReady();
  const appSession = session.fromPartition(PARTITION);
  const fetchImpl = (url, options) => appSession.fetch(url, options);
  const connection = createConnection({ url: `${config.webOrigin}/favicon.ico`, fetchImpl, hasNetwork: () => net.isOnline(), publish: (state) => windows.broadcast(IPC.CONNECTION_STATE, state) });
  powerMonitor.on("resume", () => void connection.check());
  /* Signing in shows the error it gets, so it gets one that can be read. */
  const authFetch = (url, options) =>
    fetchImpl(url, options).catch((err) => {
      log.warn("sign-in request failed", err);
      void connection.check();
      throw new Error(UNREACHABLE);
    });
  const auth = createAuthService({ config, fetchImpl: authFetch, openExternal: (url) => shell.openExternal(url) });

  appSession.protocol.handle(SCHEME, createProtocolHandler({ config, fetchImpl, connection, root: path.join(import.meta.dirname, "renderer"), onError: (err, target) => log.warn("request failed", new URL(target).pathname, err) }));
  guardPermissions(appSession);
  downloads = createDownloads({ session: appSession, folder: () => app.getPath("downloads"), log, tell: (contents, message) => contents.send(IPC.DOWNLOAD_DONE, message) });
  await watchMarker(appSession);

  const updater = createUpdater({ config, prefs, log, publish: (state) => windows.broadcast(IPC.UPDATE_STATE, state) });
  registerIpc({ appSession, auth, updater });
  installMenu({ command, checkForUpdates: () => (command({ name: "navigate", to: "/settings/desktop" }), void updater.check()), openWeb: (p) => shell.openExternal(config.webOrigin + p) });
  applyPreferences(prefs.get());

  windows.create().webContents.once("did-finish-load", () => {
    log.info("window loaded");
    followLink(pendingLink);
  });
  app.on("activate", () => windows.show());
  if (prefs.get().autoUpdate && config.updateUrl) {
    setTimeout(() => void updater.check(), 15_000);
    setInterval(() => void updater.check(), UPDATE_EVERY_MS).unref();
  }
  log.info("started", app.getVersion(), process.platform, process.arch);

  function registerLinkScheme() {
    if (process.defaultApp) app.setAsDefaultProtocolClient(LINK_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
    else app.setAsDefaultProtocolClient(LINK_SCHEME);
  }

  function followLink(raw) {
    const link = raw && parseDeepLink(raw);
    if (!link) return;
    if (link.type === "oauth") {
      if (auth.handleCallback(link.params)) windows.show();
    } else if (link.type === "checkout") command({ name: "checkout-returned", status: link.status });
    else command({ name: "navigate", to: link.to });
  }

  /** The window may use the microphone and clipboard, and nothing else. */
  function guardPermissions(target) {
    const allowed = new Set(["media", "clipboard-read", "clipboard-sanitized-write", "notifications", "fullscreen"]);
    const ours = (url) => String(url || "").startsWith(APP_ORIGIN);
    target.setPermissionRequestHandler((contents, permission, done, details) => {
      const video = permission === "media" && details.mediaTypes?.includes("video");
      done(allowed.has(permission) && !video && ours(contents.getURL()));
    });
    target.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && ours(origin));
  }

  /** The backend sets a non-secret "signed in" marker beside the HttpOnly session cookie. Keep the window's copy current. */
  async function watchMarker(target) {
    const host = new URL(config.webOrigin).hostname;
    const [current] = await target.cookies.get({ url: config.webOrigin, name: MARKER_COOKIE });
    marker = current?.value ?? "";
    target.cookies.on("changed", (_e, cookie, _cause, removed) => {
      if (cookie.name !== MARKER_COOKIE || cookie.domain.replace(/^\./, "") !== host) return;
      const next = removed ? "" : cookie.value;
      if (next === marker) return;
      marker = next;
      windows.broadcast(IPC.SESSION_MARKER, marker);
      void target.cookies.flushStore();
    });
  }

  function registerIpc({ appSession: target, auth: service, updater: updates }) {
    /* Only our own page, in its top frame, may call in. */
    const trusted = (event) => {
      const frame = event.senderFrame;
      return Boolean(frame) && frame === event.sender.mainFrame && frame.url.startsWith(`${APP_ORIGIN}/`);
    };
    const handle = (channel, fn) =>
      ipcMain.handle(channel, async (event, arg) => {
        if (!trusted(event)) return { ok: false, error: { code: "forbidden", message: "Not allowed." } };
        try {
          return { ok: true, value: await fn(arg, event) };
        } catch (err) {
          log.warn(channel, err);
          return { ok: false, error: { message: err?.message, code: err?.code, errors: err?.errors } };
        }
      });
    ipcMain.on(IPC.BOOT, (event) => {
      event.returnValue = trusted(event) ? { marker, version: app.getVersion(), platform: process.platform, connection: connection.get() } : {};
    });
    handle(IPC.AUTH_EMAIL_START, (email) => service.startEmail(email));
    handle(IPC.AUTH_EMAIL_VERIFY, (input) => service.verifyEmail(input));
    handle(IPC.AUTH_OAUTH_START, (strategy) => service.startOAuth(strategy));
    handle(IPC.AUTH_OAUTH_CANCEL, () => service.cancelOAuth());
    handle(IPC.AUTH_SIGN_OUT, () => service.signOut());
    handle(IPC.PREFS_GET, () => prefs.get());
    handle(IPC.PREFS_SET, (patch) => {
      const next = prefs.set(patch);
      applyPreferences(next);
      return next;
    });
    handle(IPC.LANGUAGE_SET, async (language) => {
      if (!prefs.isLanguage(language)) return;
      await target.cookies.set({ url: config.webOrigin, name: LANGUAGE_COOKIE, value: language, path: "/", sameSite: "lax", secure: config.webOrigin.startsWith("https:"), expirationDate: Date.now() / 1000 + YEAR_SECONDS });
    });
    handle(IPC.THEME_SET, (theme) => {
      if (!["light", "dark", "system"].includes(theme)) return;
      nativeTheme.themeSource = theme;
      if (theme !== prefs.getState("theme")) prefs.setState("theme", theme);
    });
    handle(IPC.NOTIFY, ({ title, body, to } = {}) => {
      if (!prefs.get().notifications || !Notification.isSupported()) return;
      const note = new Notification({ title: String(title).slice(0, 120), body: String(body ?? "").slice(0, 240) });
      note.on("click", () => command(typeof to === "string" && /^\/(?!\/)/.test(to) ? { name: "navigate", to } : { name: "none" }));
      note.show();
    });
    handle(IPC.MENU_POPUP, (items, event) => popupMenu(BrowserWindow.fromWebContents(event.sender), items));
    handle(IPC.CONFIRM, async (question, event) => {
      const { message, detail, confirm, danger } = cleanConfirm(question);
      const { response } = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), { type: danger ? "warning" : "question", message, detail, buttons: [confirm, "Cancel"], defaultId: danger ? 1 : 0, cancelId: 1, noLink: true });
      return response === 0;
    });
    handle(IPC.DOWNLOAD_SHOW, (id) => {
      const file = downloads.fileOf(id);
      if (!file || !fs.existsSync(file)) throw new Error("The file has been moved or deleted.");
      shell.showItemInFolder(file);
    });
    handle(IPC.CONNECTION_CHECK, () => connection.check());
    handle(IPC.WINDOW_NEW, (to) => void windows.openAt(to));
    handle(IPC.UPDATE_CHECK, () => updates.check());
    handle(IPC.UPDATE_INSTALL, () => updates.install());
    ipcMain.on("checkout:take", (event) => {
      event.returnValue = trusted(event) && windows.takeCheckoutFlag();
    });
  }

  /** Resolves to the chosen id, or null when the menu closes without a choice. */
  function popupMenu(window, items) {
    return new Promise((resolve) => {
      const template = cleanMenuItems(items, resolve);
      if (!template.length) return resolve(null);
      /* The click arrives after the menu closes, so the "nothing chosen" answer waits for it. */
      Menu.buildFromTemplate(template).popup({ window, callback: () => setTimeout(() => resolve(null), 100) });
    });
  }

  function applyPreferences(next) {
    if (app.isPackaged && process.platform !== "linux") app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
    if (next.closeToTray && !tray) tray = createTray();
    if (!next.closeToTray && tray) {
      tray.destroy();
      tray = null;
    }
  }
  function createTray() {
    const icon = nativeImage.createFromPath(path.join(import.meta.dirname, "icons", process.platform === "darwin" ? "trayTemplate.png" : "tray.png"));
    const item = new Tray(icon);
    item.setToolTip("HeyOpen");
    item.setContextMenu(Menu.buildFromTemplate([{ label: "Open HeyOpen", click: () => windows.show() }, { label: "New quick chat", click: () => command({ name: "run", id: "chat.quick" }) }, { label: "New agentic chat", click: () => command({ name: "run", id: "agentic.new" }) }, { type: "separator" }, { label: "Quit", role: "quit" }]));
    if (process.platform !== "darwin") item.on("click", () => windows.show());
    return item;
  }
}
