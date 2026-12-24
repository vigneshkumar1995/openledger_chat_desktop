/** The app's own settings and window position, in one JSON file. */
import fs from "node:fs";

export const DEFAULTS = Object.freeze({ launchAtLogin: false, closeToTray: process.platform === "darwin", notifications: true, autoUpdate: true });
const LANGUAGE = /^[a-z]{2}$/;

/** Keeps known keys of the right type: the file and the window are both untrusted. */
export function cleanPreferences(patch) {
  return Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => Object.hasOwn(DEFAULTS, k) && typeof v === "boolean"));
}

export function createPreferences(file) {
  let state = { prefs: { ...DEFAULTS }, bounds: null, language: null, theme: "dark" };
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    state = { ...state, ...saved, prefs: { ...DEFAULTS, ...cleanPreferences(saved.prefs) } };
  } catch {
    /* first run, or an unreadable file: defaults */
  }
  const save = () => {
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(state));
    fs.renameSync(temp, file);
  };
  return {
    get: () => ({ ...state.prefs }),
    set(patch) {
      state.prefs = { ...state.prefs, ...cleanPreferences(patch) };
      save();
      return { ...state.prefs };
    },
    getState: (key) => state[key],
    setState(key, value) {
      state[key] = value;
      save();
    },
    isLanguage: (v) => typeof v === "string" && LANGUAGE.test(v),
  };
}
