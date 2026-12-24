/** One line in the status bar, for something the user should know but need not answer. */
import { useSyncExternalStore } from "react";

let notice = "";
let timer;
const listeners = new Set();
const set = (text) => {
  notice = text;
  listeners.forEach((l) => l());
};
export function showNotice(text, ms = 8000) {
  clearTimeout(timer);
  set(text);
  timer = setTimeout(() => set(""), ms);
}
export const useNotice = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => notice,
  );
