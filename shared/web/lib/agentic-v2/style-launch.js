/**
 * The photo styles gallery's launch link: /agentic-chat?asset=<id>&style=<id>
 * (or &motion=<id>). The chat attaches the picture and fills the message.
 * ------------------------------------------------------------------
 * ⚠️ A launch link IS ANYONE'S LINK. Any site could open it and have the
 * message SENT as the signed-in reader. So the chat sends it by itself
 * only when our gallery armed a one-time sessionStorage nonce for exactly
 * this picture and preset in this tab just before navigating (the same
 * idea as lib/chat/auto-send-nonce.js); otherwise the message waits in
 * the composer for the user to press Send.
 *
 * sessionStorage is per-origin and per-tab, so another site cannot set
 * it; it is bound to the exact launch, consumed on first read and expires
 * quickly, so a stale arm can't be reused by a later foreign link.
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { motionById, styleById } from "./photo-styles";

export const STYLE_LAUNCH_KEY = "agentic-v2:style-launch";
export const STYLE_LAUNCH_TTL_MS = 60_000;
export const LAUNCH_ASSET_RE = /^[0-9a-f-]{36}$/i;

function randomNonce() {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

const valid = ({ assetId, kind, id } = {}) => LAUNCH_ASSET_RE.test(String(assetId || "")) && ((kind === "style" && styleById(id)) || (kind === "motion" && motionById(id)));

/** Where the gallery sends the user: a new chat with the picture and preset. */
export function styleLaunchHref({ assetId, kind, id }) {
  if (!valid({ assetId, kind, id })) return null;
  return `${AGENTIC_CHAT_PATH}?asset=${encodeURIComponent(assetId)}&${kind}=${encodeURIComponent(id)}`;
}

/** Called by the gallery right before it navigates to styleLaunchHref(). */
export function armStyleLaunch({ assetId, kind, id }, now = Date.now()) {
  if (!valid({ assetId, kind, id })) return;
  try {
    sessionStorage.setItem(STYLE_LAUNCH_KEY, JSON.stringify({ assetId, kind, id, nonce: randomNonce(), at: now }));
  } catch {
    /* storage blocked: the message still arrives, as a draft */
  }
}

/** One use: true only when the gallery armed exactly this launch, recently. */
export function consumeStyleLaunch({ assetId, kind, id } = {}, now = Date.now()) {
  let raw = null;
  try {
    raw = sessionStorage.getItem(STYLE_LAUNCH_KEY);
    sessionStorage.removeItem(STYLE_LAUNCH_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  try {
    const armed = JSON.parse(raw);
    return (
      Boolean(armed?.nonce) &&
      armed.assetId === assetId &&
      armed.kind === kind &&
      armed.id === id &&
      Number.isFinite(armed.at) &&
      now - armed.at >= 0 &&
      now - armed.at < STYLE_LAUNCH_TTL_MS
    );
  } catch {
    return false;
  }
}
