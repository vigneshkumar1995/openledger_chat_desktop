/** Auto-update through electron-updater. Off unless a build has an update address and is signed (macOS requires it). */
import { app } from "electron";

export function createUpdater({ config, prefs, log, publish }) {
  let state = { status: "idle" };
  let engine = null;
  const set = (status) => {
    state = { status };
    publish(state);
  };
  async function load() {
    if (engine || !app.isPackaged || !config.updateUrl) return engine;
    const { default: pkg } = await import("electron-updater");
    engine = pkg.autoUpdater;
    engine.logger = log;
    engine.setFeedURL({ provider: "generic", url: config.updateUrl });
    engine.on("checking-for-update", () => set("checking"));
    engine.on("update-not-available", () => set("none"));
    engine.on("update-available", () => set(engine.autoDownload ? "downloading" : "available"));
    engine.on("update-downloaded", () => set("ready"));
    engine.on("error", (err) => {
      log.error("update failed", err?.message);
      set("error");
    });
    return engine;
  }
  return {
    state: () => state,
    async check() {
      const updater = await load();
      if (!updater) return set("unsupported");
      updater.autoDownload = prefs.get().autoUpdate;
      updater.autoInstallOnAppQuit = prefs.get().autoUpdate;
      return updater.checkForUpdates().catch(() => set("error"));
    },
    install: () => state.status === "ready" && engine?.quitAndInstall(),
  };
}
