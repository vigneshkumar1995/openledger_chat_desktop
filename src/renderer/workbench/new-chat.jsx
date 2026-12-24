/**
 * "New" asks which chat: a small panel that opens beside the button, and under
 * the window controls when the sidebar is closed. A real menu for the keyboard:
 * arrows, Enter, the first letter, Esc.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Bot, MessageSquare } from "lucide-react";
import { KIND_AGENTIC, KIND_QUICK } from "@/lib/chat/unified-history";
import { keysOf } from "./controls";
import { focusComposer } from "./focus";
import { startNew } from "./history/history-provider";
import { placeBeside } from "./layout";
import { moveFocus } from "./list-keys";
import { closeOverlay } from "./overlay-state";
import { closePalette } from "./palette-state";
import { isStart } from "./views";

const CHOICES = [
  { kind: KIND_QUICK, command: "chat.quick", to: "/chat", icon: MessageSquare, label: "Quick Chat", hint: "Ask anything, get an answer right away" },
  { kind: KIND_AGENTIC, command: "agentic.new", to: "/agentic-chat", icon: Bot, label: "Agentic Chat", hint: "Plan, research and get tasks done" },
];
const WIDTH = 304;

let state = null; // null, or { anchor: the button it belongs to, or null }
const listeners = new Set();
const set = (next) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const closeNewChat = () => state && set(null);
export const newChatOpen = () => state !== null;
export const useNewChatOpen = () => useSyncExternalStore(subscribe, newChatOpen);

/** Opens it, or closes it when it is open. `anchor` is the button pressed; the sidebar's own without one. */
export function toggleNewChat(anchor = null) {
  if (state) return set(null);
  closeOverlay();
  closePalette();
  return set({ anchor });
}

function place(anchor) {
  const button = anchor?.isConnected ? anchor : document.querySelector("[data-new-chat]");
  if (!button?.getClientRects().length) return { left: 12, top: 50 };
  return placeBeside(button.getBoundingClientRect(), button.hasAttribute("data-new-chat"), { width: window.innerWidth }, WIDTH);
}

/** The new chat's screen may still be loading; its message box takes the focus once it is there. */
function focusWhenReady(tries = 40) {
  if (isStart(window.location.pathname) && document.querySelector('[data-pane="main"] :is(textarea, [contenteditable="true"])')) focusComposer();
  else if (tries && !document.querySelector("[aria-modal='true'], dialog[open]")) setTimeout(focusWhenReady, 50, tries - 1);
}

export function NewChatMenu() {
  const opened = useSyncExternalStore(subscribe, () => state);
  const pathname = usePathname();
  useEffect(() => void closeNewChat(), [pathname]);
  return opened ? createPortal(<Panel key={pathname} anchor={opened.anchor} />, document.body) : null;
}

function Panel({ anchor }) {
  const root = useRef(null);
  const [at] = useState(() => place(anchor));
  useLayoutEffect(() => {
    const before = document.activeElement;
    root.current.querySelector("[data-item]").focus();
    return () => {
      /* Dismissed: back to where the user was. After a choice the focus is already elsewhere. */
      if (!root.current || root.current.contains(document.activeElement)) before?.isConnected && before.focus?.();
    };
  }, []);
  useEffect(() => {
    /* The button that opened it closes it itself. */
    const outside = (e) => root.current?.contains(e.target) || e.target.closest?.("[aria-controls='new-chat-menu']") || closeNewChat();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", closeNewChat);
    window.addEventListener("resize", closeNewChat);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", closeNewChat);
      window.removeEventListener("resize", closeNewChat);
    };
  }, []);

  const choose = (choice, newWindow) => {
    closeNewChat();
    if (newWindow) return void window.heyopen.openWindow(choice.to);
    startNew(choice.kind);
    return setTimeout(focusWhenReady);
  };
  const onKeyDown = (e) => {
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    const letter = plain && CHOICES.findIndex((c) => c.label[0].toLowerCase() === e.key.toLowerCase());
    if (["Escape", "Tab", "ArrowLeft"].includes(e.key)) closeNewChat();
    else if (letter !== false && letter >= 0) root.current.querySelectorAll("[data-item]")[letter].focus();
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) choose(CHOICES[[...root.current.querySelectorAll("[data-item]")].indexOf(document.activeElement)] ?? CHOICES[0], true);
    else return void moveFocus(e);
    e.preventDefault();
    return e.stopPropagation();
  };
  return (
    <div ref={root} id="new-chat-menu" role="menu" aria-label="New chat" className="wb-flyout" style={{ ...at, width: WIDTH }} onKeyDown={onKeyDown}>
      {CHOICES.map((choice) => (
        <button key={choice.command} type="button" role="menuitem" data-item tabIndex={-1} aria-label={choice.label} aria-describedby={`${choice.command}-hint`} onPointerMove={(e) => e.currentTarget !== document.activeElement && e.currentTarget.focus()} onClick={(e) => choose(choice, e.metaKey || e.ctrlKey)}>
          <choice.icon aria-hidden />
          <span className="min-w-0 flex-1"><b>{choice.label}</b><span id={`${choice.command}-hint`}>{choice.hint}</span></span>
          <kbd>{keysOf(choice.command)}</kbd>
        </button>
      ))}
    </div>
  );
}
