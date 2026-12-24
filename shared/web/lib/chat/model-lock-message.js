/**
 * What a refused model selection says, and which button it offers.
 * ------------------------------------------------------------------
 * One builder so Classic Chat and Council cannot drift: both pickers
 * refuse on the same rule and must explain it in the same words.
 *
 * ⚠️ ONE SENTENCE, TWO AUDIENCES, AND THE HINT IS NOT OPTIONAL. The
 * supplied copy was "Upgrade your subscription to access this model."
 * alone; the second sentence is kept because a reader who has just been
 * refused needs somewhere to go, and without it the card leaves them on
 * a dead selection with no way back to a model they can run.
 *
 * ⚠️ A GUEST IS NOT TOLD TO PICK "Auto", AND THAT IS A CORRECTION TO THE
 * BRIEF, MADE DELIBERATELY. The supplied copy ended "To continue
 * chatting for free, select the Auto model" for both audiences, but
 * `auto-model` is NOT on the backend's guest allowlist — measured
 * 2026-11-10, which returned `["qwen3-vl-32b-instruct-free"]` — so a
 * guest who followed that advice got a 403 from app/api/chat/route.js
 * ("This model is not available for guests"). The guest line therefore
 * names the free model that guests can actually call. A SIGNED-IN free
 * user can use Auto, so their line still says Auto.
 *
 * ⚠️ THE FREE MODEL IS NAMED FROM THE CATALOGUE, NOT HARDCODED. Its id
 * is a constant but its LABEL is the gateway's to choose, and a
 * sentence that names a model the picker labels differently sends the
 * reader looking for a row that is not there.
 */

import { FREE_TIER_MODEL_ID } from "@/lib/ai/model-access";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

/** Fallback only — used when the catalogue has not loaded yet. */

/** The free model's display label, as the picker shows it. */
export function freeModelLabel(catalog) {
  const hit = (catalog || []).find((m) => m.id === FREE_TIER_MODEL_ID);
  return hit?.label || tx("chat:modelLock.freeModelFallback", "the free model");
}

/**
 * Build the refusal for a model this viewer may not use.
 *
 * @param {object} params
 * @param {{id: string}} params.model the model that was refused
 * @param {boolean} params.signedIn
 * @param {object[]} params.catalog for the free model's label
 * @returns {{kind: "guest"|"upgrade", message: string, modelId: string}}
 */
export function buildModelLockAlert({ model, signedIn, catalog }) {
  if (!signedIn) {
    return {
      kind: "guest",
      modelId: model?.id || "",
      message: tx(
        "chat:modelLock.guest",
        "Upgrade your subscription to access this model. For free chats, select {{model}}.",
        { model: freeModelLabel(catalog) },
      ),
    };
  }
  return {
    kind: "upgrade",
    modelId: model?.id || "",
    message: tx(
      "chat:modelLock.upgrade",
      "Upgrade your subscription to access this model. For free chats, select the Auto model.",
    ),
  };
}

/** The button each refusal offers. */
export const LOCK_ACTION_LABEL_MSGS = Object.freeze({
  guest: msg("chat:modelLock.action.signUp", "Sign Up"),
  upgrade: msg("common:actions.upgrade", "Upgrade"),
});
/* The English; render with tm(t, LOCK_ACTION_LABEL_MSGS[kind]). */
export const LOCK_ACTION_LABEL = Object.freeze({
  guest: LOCK_ACTION_LABEL_MSGS.guest.defaultValue,
  upgrade: LOCK_ACTION_LABEL_MSGS.upgrade.defaultValue,
});
