/**
 * Which model a stored conversation was last answered by.
 * ------------------------------------------------------------------
 * Opening a conversation should put the composer back on the model that
 * wrote it, so continuing an answer does not silently switch models —
 * and so a refresh does not either.
 *
 * Read from the messages rather than held on the conversation row: the
 * model is recorded per TURN (the route writes it as message metadata
 * after Auto has resolved), and a conversation can legitimately contain
 * several. The last one is the one the reader was talking to.
 */

import { AUTO_MODEL_ID, GATEWAY_AUTO_POOL_ID } from "@/lib/ai/auto-model-client";

/**
 * @param {Array<{role?: string, model?: {id?: string}}>} messages - stored
 *   messages, as conversation-store-idb returns them.
 * @returns {string|null} a model id for the picker, or null when the
 *   conversation has no answer yet and should keep the current choice.
 */
export function modelFromStored(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const m = list[i];
    if (m?.role !== "assistant") continue;
    const id = m?.model?.id;
    if (typeof id !== "string" || !id) continue;

    /**
     * ⚠️ AUTO IS RECORDED AS THE MODEL IT RESOLVED TO, NOT AS "AUTO".
     *
     * The route writes the model that actually answered, because that is
     * what the reader needs to see in the header — and under Auto a chat
     * turn resolves to the gateway's `auto-model`. That id is
     * deliberately absent from the picker (the synthetic "Auto" entry
     * stands in for it, see lib/chat/model-store.js), so restoring it
     * literally would select a model that is not in the list and be
     * reconciled away a moment later.
     *
     * Mapping it back to Auto is what makes "an Auto conversation
     * reopens on Auto" true.
     */
    return id === GATEWAY_AUTO_POOL_ID ? AUTO_MODEL_ID : id;
  }
  return null;
}
