/**
 * Earlier E2EE turns never reach a normal model — client AND server.
 * ------------------------------------------------------------------
 * ⚠️ THE LEAK THIS CLOSES. Every send re-sends the whole thread. After an
 * E2EE turn, switching to a normal model in the same conversation used to
 * post the earlier E2EE prompts and their decrypted answers to /api/chat
 * in plain text — to our server and an ordinary gateway model, exactly
 * the parties E2EE promises to keep out.
 *
 * The browser (components/chat/chat-runtime-provider.jsx) replaces those
 * turns with a placeholder before sending and flags them
 * `metadata.custom.e2ee`. /api/chat strips any flagged message again
 * (stripFlaggedE2ee), so a message flagged in storage is never read even
 * if a client forgets to redact it.
 *
 * Which turns are E2EE:
 *   - a message flagged `metadata.custom.e2ee` (set when it was sent with
 *     an E2EE model, and kept in stored history);
 *   - an answer recorded as coming from an E2EE model;
 *   - the user turn(s) that answer replied to;
 *   - when the conversation is known to be E2EE but none of the above
 *     identifies a turn (old history), every earlier turn.
 * The turn being sent now is left alone unless it is itself flagged.
 *
 * Pure: no storage, no React — shared by the browser and the route.
 */

import { isE2eeModel } from "./constants";

export const E2EE_REDACTED_TEXT = "[An earlier end-to-end encrypted message is not shared with this model.]";

/** The model id a live (UI) or stored message records, if any. */
function modelIdOf(m) {
  return m?.model?.id || m?.metadata?.custom?.model?.id || null;
}

/** Flagged as E2EE in its metadata. */
export function isFlaggedE2ee(m) {
  return m?.metadata?.custom?.e2ee === true || m?.metadata?.e2ee === true;
}

/** The placeholder in place of `m`: text replaced, attachments and files dropped, flag kept. */
export function redactedE2eeMessage(m) {
  return {
    ...(m?.id !== undefined ? { id: m.id } : {}),
    role: m?.role,
    parts: [{ type: "text", text: E2EE_REDACTED_TEXT }],
    metadata: { custom: { e2ee: true, redacted: true } },
  };
}

const isRedacted = (m) =>
  Array.isArray(m?.parts) &&
  m.parts.length === 1 &&
  m.parts[0]?.type === "text" &&
  m.parts[0]?.text === E2EE_REDACTED_TEXT &&
  !m.content &&
  !m.experimental_attachments;

/**
 * Redact the E2EE turns of a thread about to go to a NORMAL model.
 *
 * @param {any[]} messages  the outgoing UI messages, oldest first
 * @param {{isE2eeMessage?: (m:any) => boolean, conversationIsE2ee?: boolean}} [opts]
 *   `isE2eeMessage` adds the caller's own knowledge (ids marked this session);
 *   `conversationIsE2ee` is the conversation-level marker (lib/memory/e2ee-guard.js).
 * @returns {{messages: any[], redacted: number}}
 */
export function redactE2eeHistory(messages, { isE2eeMessage = () => false, conversationIsE2ee = false } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  if (!list.length) return { messages: list, redacted: 0 };
  const e2ee = list.map((m) => isFlaggedE2ee(m) || Boolean(isE2eeMessage(m)));

  // An E2EE answer, and the user turn(s) it replied to.
  let identified = e2ee.some(Boolean);
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (m?.role !== "assistant") continue;
    const id = modelIdOf(m);
    if (!id || !isE2eeModel(id)) continue;
    identified = true;
    e2ee[i] = true;
    for (let j = i - 1; j >= 0 && list[j]?.role !== "assistant"; j--) {
      if (list[j]?.role === "user") e2ee[j] = true;
    }
  }

  // The turn being sent now: the trailing user message.
  const last = list.length - 1;
  const current = list[last]?.role === "user" ? last : -1;

  // Known E2EE, nothing identifiable: every earlier turn.
  if (!identified && conversationIsE2ee) {
    for (let i = 0; i < list.length; i++) if (i !== current && list[i]?.role !== "system") e2ee[i] = true;
  }

  let redacted = 0;
  const out = list.map((m, i) => {
    if (!e2ee[i]) return m;
    if (isRedacted(m)) return m;
    redacted += 1;
    return redactedE2eeMessage(m);
  });
  return { messages: redacted ? out : list, redacted };
}

/**
 * Server side: replace every message flagged E2EE with the placeholder.
 * A client that already redacted sends the placeholder, which passes
 * through untouched (and uncounted).
 *
 * @returns {{messages: any[], stripped: number}}
 */
export function stripFlaggedE2ee(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let stripped = 0;
  const out = list.map((m) => {
    if (!isFlaggedE2ee(m) || isRedacted(m)) return m;
    stripped += 1;
    return redactedE2eeMessage(m);
  });
  return { messages: out, stripped };
}
