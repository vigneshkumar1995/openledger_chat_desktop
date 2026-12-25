/**
 * The window's view of the connection (src/main/connection.js decides it), and
 * what happens when it comes back: whatever failed to load is loaded again.
 * Nothing that costs credits is ever sent again by itself.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const BACK_MS = 4000;
/** A screen opened this shortly before the loss was noticed may have failed because of it. */
const NOTICED_LATE_MS = 15_000;

let shown = "online"; // online | offline | reconnecting | back
let lostAt = 0;
let timer;
const listeners = new Set();
const returned = new Set();
const show = (next) => {
  shown = next;
  listeners.forEach((l) => l());
};

export function connectionChanged(next) {
  const wasLost = isLost();
  if (next !== "online") {
    clearTimeout(timer);
    if (!wasLost) lostAt = Date.now();
    return show(next);
  }
  if (!wasLost) return undefined;
  show("back");
  timer = setTimeout(() => show("online"), BACK_MS);
  [...returned].forEach((fn) => fn());
  /* The shared chats pick a broken-off run up again on this event. The browser only sends it when the network itself was gone. */
  window.dispatchEvent(new Event("online"));
  return undefined;
}
export const isLost = () => shown === "offline" || shown === "reconnecting";
export const checkConnection = () => void window.heyopen.connection.check();

export function installConnection() {
  const { initial, onState } = window.heyopen.connection;
  if (initial !== "online") connectionChanged(initial);
  onState(connectionChanged);
  window.addEventListener("offline", checkConnection);
  window.addEventListener("online", () => isLost() && checkConnection());
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useConnection = () => useSyncExternalStore(subscribe, () => shown);

/** Calls the newest `fn` each time the connection has come back. */
export function useOnReconnect(fn) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const call = () => latest.current();
    returned.add(call);
    return () => returned.delete(call);
  }, []);
}

/**
 * A `key` for a shared screen that loads once and can't be told to load again:
 * it changes when the connection returns, if the screen was opened without one.
 * `busy()` keeps a screen the reader is typing in.
 */
export function useReconnectKey(busy = () => false) {
  const [round, setRound] = useState(0);
  const openedAt = useRef(Date.now());
  useOnReconnect(() => {
    if (openedAt.current < lostAt - NOTICED_LATE_MS || busy()) return;
    openedAt.current = Date.now();
    setRound((n) => n + 1);
  });
  return round;
}
