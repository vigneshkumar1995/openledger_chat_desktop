/**
 * "Ask the agent to address comments" hand-off (R2 O3): the Docs/Slides
 * editor leaves the prepared message here and opens a new chat at
 * `/agentic-chat?ask=office`; that chat takes it once and puts it in the
 * message box (never sends it).
 *
 * localStorage, not sessionStorage: the chat opens in a new tab with
 * noopener, which starts with empty sessionStorage. The message is kept
 * only briefly and removed when read, so it never shows up in a later chat.
 */

export const OFFICE_ASK_KEY = "agentic-office:ask";
export const OFFICE_ASK_PARAM = "office";
export const OFFICE_ASK_TTL_MS = 2 * 60_000;
const MAX_CHARS = 20_000;

function store() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Leaves the message for the next chat; false when storage is blocked. */
export function putOfficeAsk(message, { now = Date.now } = {}) {
  const s = store();
  const text = typeof message === "string" ? message.slice(0, MAX_CHARS) : "";
  if (!s || !text.trim()) return false;
  try {
    s.setItem(OFFICE_ASK_KEY, JSON.stringify({ message: text, at: now() }));
    return true;
  } catch {
    return false;
  }
}

/** The waiting message (removed as it is read), or null if none or too old. */
export function takeOfficeAsk({ now = Date.now, ttlMs = OFFICE_ASK_TTL_MS } = {}) {
  const s = store();
  if (!s) return null;
  let raw = null;
  try {
    raw = s.getItem(OFFICE_ASK_KEY);
    s.removeItem(OFFICE_ASK_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const { message, at } = JSON.parse(raw);
    if (typeof message !== "string" || !message.trim()) return null;
    if (typeof at !== "number" || now() - at > ttlMs || at - now() > ttlMs) return null;
    return message.slice(0, MAX_CHARS);
  } catch {
    return null;
  }
}
