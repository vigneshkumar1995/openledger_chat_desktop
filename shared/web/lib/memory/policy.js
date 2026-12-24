/**
 * When does memory read / write?
 * ------------------------------------------------------------------
 * Mirrors Venice's rules, adapted to our model tiers:
 *   - TEE-tagged model  → inject (hardware-private, safest case)
 *   - catalog-vouched self-hosted (`external: false`) → inject
 *   - anything else, including unknown and Auto → inject ONLY if sharing is on
 * Extraction never depends on the target model — it reads the local
 * message stream — but it does respect the toggles and temporary chats.
 */

import {
  currentScope as currentChatHistoryScope,
  waitForScope as waitForChatHistoryScope,
} from "@/lib/chat/conversation-store-idb";

/** Everything a policy decision needs about the current send. */
export function contextFor({ model, settings, isTemporary = false }) {
  const visibility = (model?.visibility || []).map((v) => String(v).toLowerCase());
  return {
    isTemporary,
    isTee: visibility.includes("tee"),
    // Only a model the catalog vouches for as self-hosted (`external: false`) is ours; unknown is external.
    isExternal: model?.external !== false,
    settings: settings || {},
  };
}

export function shouldInject(ctx) {
  const s = ctx.settings;
  if (!s.memoryEnabled || ctx.isTemporary) return false;
  if (ctx.isTee) return true;
  if (ctx.isExternal) return Boolean(s.shareWithExternalModels);
  return true;
}

export function shouldExtract(ctx) {
  const s = ctx.settings;
  return Boolean(s.memoryEnabled && s.extractionEnabled) && !ctx.isTemporary;
}

/**
 * The pool a send belongs to — per ACCOUNT, mirroring chat history's own
 * "u_<studioUserId>" / "g_<guestId>" scoping (see
 * lib/chat/conversation-store-idb.js's currentScope/waitForScope).
 *
 * ⚠️ USED TO BE THE CONSTANT "chat" - ONE SHARED POOL FOR EVERY ACCOUNT
 * THAT EVER USED THIS BROWSER. Multiple signed-in wallets sharing one
 * device/browser (the normal case for anyone with more than one wallet)
 * all read and wrote the exact same memories/conversationSummaries/files
 * rows - Wallet 2 would see Wallet 1's facts, and vice versa, with no way
 * to tell them apart. Chat history already solved this correctly for
 * conversations; memory never had its own per-account scope, since it was
 * a deliberate "phase 4" deferral at the time (per-agent pools), not a
 * decision about accounts.
 *
 * ⚠️ NEVER FALLS BACK TO THE OLD "chat" VALUE. Every caller of this
 * either doesn't run at all when signed out (session.js's signedIn()
 * gate) or must treat `null` as "don't read or write memory this turn" -
 * falling back to a shared constant here would silently reopen the exact
 * cross-account leak this replaces, just for the brief window before
 * /users/me resolves after a fresh sign-in.
 *
 * `timeoutMs` bounds the wait for the rare cold-start race (signed in,
 * /users/me not back yet) — callers in the send path (memoriesForSend)
 * must pass a short one so a slow sign-in never visibly delays a chat
 * send; fire-and-forget background callers (extraction, backfill) can
 * leave it at waitForChatHistoryScope's own default.
 *
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<string|null>}
 */
export async function scopeFor({ timeoutMs } = {}) {
  const immediate = currentChatHistoryScope();
  if (immediate) return immediate;
  return waitForChatHistoryScope(timeoutMs);
}
