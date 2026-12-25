/** The whole surface between the window and the main process: named calls, no generic channel. */
import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../common/ipc.js";

const boot = ipcRenderer.sendSync(IPC.BOOT) ?? {};
let marker = boot.marker || "";
ipcRenderer.on(IPC.SESSION_MARKER, (_e, value) => {
  marker = String(value || "");
});
const call = (channel) => (arg) => ipcRenderer.invoke(channel, arg);
const value = (channel) => async (arg) => {
  const result = await ipcRenderer.invoke(channel, arg);
  if (!result?.ok) throw new Error(result?.error?.message || "That didn't work. Try again.");
  return result.value;
};
const listen = (channel) => (fn) => {
  const handler = (_e, payload) => fn(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld("heyopen", {
  platform: boot.platform,
  versions: { app: boot.version },
  session: {
    marker: () => marker,
    forgetMarker: () => {
      marker = "";
    },
  },
  auth: {
    startEmail: call(IPC.AUTH_EMAIL_START),
    verifyEmail: call(IPC.AUTH_EMAIL_VERIFY),
    startOAuth: call(IPC.AUTH_OAUTH_START),
    cancelOAuth: call(IPC.AUTH_OAUTH_CANCEL),
    signOut: value(IPC.AUTH_SIGN_OUT),
  },
  preferences: { get: value(IPC.PREFS_GET), set: value(IPC.PREFS_SET), setLanguage: value(IPC.LANGUAGE_SET) },
  updates: { check: value(IPC.UPDATE_CHECK), install: value(IPC.UPDATE_INSTALL), onState: listen(IPC.UPDATE_STATE) },
  setTheme: value(IPC.THEME_SET),
  notify: value(IPC.NOTIFY),
  menu: value(IPC.MENU_POPUP), // resolves to the chosen id, or null
  confirm: value(IPC.CONFIRM), // resolves to true or false
  openWindow: value(IPC.WINDOW_NEW),
  connection: { initial: boot.connection ?? "online", check: value(IPC.CONNECTION_CHECK), onState: listen(IPC.CONNECTION_STATE) },
  downloads: { onDone: listen(IPC.DOWNLOAD_DONE), show: value(IPC.DOWNLOAD_SHOW) },
  onCommand: listen(IPC.COMMAND),
  takeCheckoutFlag: () => ipcRenderer.sendSync("checkout:take"),
});
