/** One line over the screen, for something the user should know but need not answer. It may offer one action. */
import { useSyncExternalStore } from "react";

const NONE = Object.freeze({ text: "", action: null });
let notice = NONE;
let timer;
const listeners = new Set();
const set = (next) => {
  notice = next;
  listeners.forEach((l) => l());
};
/** @param {{ label: string, run: () => void }} [action] */
export function showNotice(text, ms = 8000, action = null) {
  clearTimeout(timer);
  set({ text, action });
  timer = setTimeout(hideNotice, ms);
}
export const hideNotice = () => set(NONE);
export const useNotice = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => notice,
  );
