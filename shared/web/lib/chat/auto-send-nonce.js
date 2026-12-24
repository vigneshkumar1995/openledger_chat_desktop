/**
 * Is a `?q=` arriving at /chat ours to auto-send?
 * ------------------------------------------------------------------
 * ⚠️ A `?q=` IS ANYONE'S LINK. Any site could open /chat?q=<prompt> and
 * have it SENT as the signed-in reader — spending their credits and
 * putting words in their history. Now ?q= only fills the composer as a
 * draft, unless our own landing hero armed a one-time sessionStorage
 * nonce for exactly that text in this tab just before navigating.
 *
 * sessionStorage is per-origin and per-tab, so another site cannot set
 * it; it is bound to the exact text, consumed on first read and expires
 * quickly, so a stale arm cannot be reused by a later foreign link.
 */

export const AUTO_SEND_KEY = "heyopen:auto-send";
export const AUTO_SEND_TTL_MS = 60_000;

function randomNonce() {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/** Called by our landing hero right before it navigates to /chat?q=. */
export function armAutoSend(q, now = Date.now()) {
  const text = typeof q === "string" ? q.trim() : "";
  if (!text) return;
  try {
    sessionStorage.setItem(AUTO_SEND_KEY, JSON.stringify({ q: text, nonce: randomNonce(), at: now }));
  } catch {
    /* storage blocked: the prompt still arrives, as a draft */
  }
}

/** One use: true only when the hero armed exactly this text, recently. */
export function consumeAutoSend(q, now = Date.now()) {
  let raw = null;
  try {
    raw = sessionStorage.getItem(AUTO_SEND_KEY);
    sessionStorage.removeItem(AUTO_SEND_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  try {
    const armed = JSON.parse(raw);
    const text = typeof q === "string" ? q.trim() : "";
    return (
      Boolean(armed?.nonce) &&
      armed.q === text &&
      Number.isFinite(armed.at) &&
      now - armed.at >= 0 &&
      now - armed.at < AUTO_SEND_TTL_MS
    );
  } catch {
    return false;
  }
}
