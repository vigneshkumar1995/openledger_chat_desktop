import { useSyncExternalStore } from "react";

let mode = null; // null | "all" | "commands" | "shortcuts"
const listeners = new Set();
const set = (next) => {
  mode = next;
  listeners.forEach((l) => l());
};
export const openPalette = (next = "all") => set(next);
export const closePalette = () => set(null);
export const usePalette = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => mode,
  );
