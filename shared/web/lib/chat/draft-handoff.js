/**
 * Text for the chat's message box, handed over without the URL.
 * ------------------------------------------------------------------
 * The model pages (/models/<slug>) used to open /chat?model=<id>&q=<text>,
 * which put whatever the reader typed into the address bar, history and
 * any link they shared. Like "Continue in chat" on the AI tools pages
 * (lib/tools-hub/client/continue.js), the text is now parked in the
 * browser just before navigating and the chat picks it up from there.
 *
 * It only fills the message box: nothing is sent until the reader presses
 * Send. sessionStorage is per tab and per site, so another site cannot
 * plant one; it is read once and goes stale quickly, so it never
 * resurfaces in a later chat.
 */

export const CHAT_DRAFT_KEY = "heyopen:chat-draft";
export const CHAT_DRAFT_TTL_MS = 5 * 60_000;
export const CHAT_DRAFT_MAX = 12_000;

/** Park the text for the next /chat this tab opens. False when storage is blocked or there is no text. */
export function putChatDraft(text, now = Date.now()) {
  const value = typeof text === "string" ? text.trim().slice(0, CHAT_DRAFT_MAX) : "";
  if (!value) return false;
  try {
    sessionStorage.setItem(CHAT_DRAFT_KEY, JSON.stringify({ text: value, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** The parked text, once: null when there is none, it is stale, or it is broken. */
export function takeChatDraft(now = Date.now()) {
  let raw = null;
  try {
    raw = sessionStorage.getItem(CHAT_DRAFT_KEY);
    if (raw != null) sessionStorage.removeItem(CHAT_DRAFT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const { text, at } = JSON.parse(raw);
    if (typeof text !== "string" || !text.trim()) return null;
    if (typeof at !== "number" || now - at > CHAT_DRAFT_TTL_MS || at > now + 60_000) return null;
    return text;
  } catch {
    return null;
  }
}
