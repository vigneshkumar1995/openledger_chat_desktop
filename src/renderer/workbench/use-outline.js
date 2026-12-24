/**
 * The user's messages in the conversation on screen. The frame sits outside
 * the chat's own runtime, so it reads the rendered messages: every one carries
 * data-message-id (from assistant-ui), and the user's are right-aligned
 * (.items-end) in both shared chat screens.
 */
import { useCallback, useEffect, useState } from "react";

const MAIN = '[data-pane="main"]';
const USER = "[data-message-id].items-end";

export function readOutline(root) {
  return [...root.querySelectorAll(USER)].map((el) => ({ id: el.dataset.messageId, text: (el.querySelector(":scope > .break-words")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200) || "Attachment" }));
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.text === b[i].text);

export function useOutline() {
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(null);
  useEffect(() => {
    const main = document.querySelector(MAIN);
    let timer = 0;
    const read = () => {
      timer = 0;
      const next = readOutline(main);
      setItems((now) => (same(now, next) ? now : next));
      const above = [...main.querySelectorAll(USER)].filter((el) => el.getBoundingClientRect().top < main.getBoundingClientRect().top + 140).at(-1);
      setActive(above?.dataset.messageId ?? next[0]?.id ?? null);
    };
    /* At most four reads a second, however fast an answer streams. */
    const soon = () => (timer ||= setTimeout(read, 250));
    const observer = new MutationObserver(soon);
    observer.observe(main, { childList: true, subtree: true });
    main.addEventListener("scroll", soon, true);
    read();
    return () => {
      observer.disconnect();
      main.removeEventListener("scroll", soon, true);
      clearTimeout(timer);
    };
  }, []);
  const show = useCallback((id) => {
    document.querySelector(`${MAIN} [data-message-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    setActive(id);
  }, []);
  return { items, active, show };
}
