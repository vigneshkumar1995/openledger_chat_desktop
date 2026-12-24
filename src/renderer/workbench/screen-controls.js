/**
 * What the screen on show offers the frame around it. The shared screens hand
 * these to <AppShell>; the desktop AppShell (overrides/components/layout)
 * publishes them here, and the toolbar, history and commands read them.
 *
 * Callbacks are read at the moment of use, so a screen that re-renders for
 * every streamed word does not re-render the frame.
 */
import { useSyncExternalStore } from "react";

const EMPTY = Object.freeze({ chats: null, chatsLoaded: true, activeChatId: null, canShare: false, shareCopied: false });
let owner = null;
let shown = EMPTY;
let handlers = {};
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function publishControls(id, { recentChats, recentChatsLoaded = true, activeChatId = null, onShare, shareCopied = false, onSelectChat, onNewChat, onDeleteChat, onRenameChat }) {
  owner = id;
  handlers = { select: onSelectChat, create: onNewChat, remove: onDeleteChat, rename: onRenameChat, share: onShare };
  const next = { chats: Array.isArray(recentChats) ? recentChats : null, chatsLoaded: recentChatsLoaded, activeChatId, canShare: Boolean(onShare), shareCopied };
  if (Object.keys(next).every((k) => next[k] === shown[k])) return;
  shown = next;
  emit();
}
export function releaseControls(id) {
  if (owner !== id) return;
  owner = null;
  handlers = {};
  shown = EMPTY;
  emit();
}
export const screenHandlers = () => handlers;
export const useScreenControls = () => useSyncExternalStore(subscribe, () => shown);

/** Places in the frame that a screen may fill through a portal: "toolbar" and "inspector". */
const slots = {};
const slotListeners = new Set();
export const slotRef = (name) => (element) => {
  if (slots[name] === element) return;
  slots[name] = element;
  slotListeners.forEach((l) => l());
};
export const useSlot = (name) =>
  useSyncExternalStore(
    (l) => {
      slotListeners.add(l);
      return () => slotListeners.delete(l);
    },
    () => slots[name] ?? null,
  );
