/**
 * Is this assistant turn the video-suggestion CARD and nothing else?
 * ------------------------------------------------------------------
 * The card is written by app/api/chat/route.js as an ordinary assistant
 * message carrying one fence, which is what makes it persist. The cost
 * of being an ordinary message is that it also collects the ordinary
 * response actions — Copy, Regenerate, and "generate an image / a video
 * from this answer". All four are wrong here:
 *
 *   Copy        puts a fenced JSON payload on the clipboard.
 *   Regenerate  re-runs a prompt whose answer is this same card.
 *   Video       proposes generating a video from a card whose own
 *               button generates a video.
 *
 * ⚠️ IT MUST BE THE WHOLE MESSAGE, NOT A FENCE SOMEWHERE IN IT. A model
 * that mentions this fence inside a longer answer still wrote an answer,
 * and that answer is worth copying and regenerating. Only a turn that is
 * nothing but the card loses the row.
 */

import { canonicalWidgetLanguage } from "./widgets/language";

/** The language the card is registered under. */
export const VIDEO_SUGGESTION_LANGUAGE = "videosuggestion";

/** The opening fence and its language, at the very start of the text. */
const OPENER = /^(`{3,}|~{3,})([A-Za-z0-9_+.-]+)[ \t]*(?:\r?\n|$)/;

/**
 * @param {string} text the message's text, joined across its text parts
 * @returns {boolean}
 *
 * ⚠️ WALKED, NOT MATCHED IN ONE REGEX. The obvious pattern — opener,
 * lazy body, OPTIONAL closer, end — is wrong in a way that passes a
 * casual reading: with the closer optional, the lazy body happily
 * swallows the closing fence AND everything after it, so
 * "card + prose" reported as a bare card and a real answer would have
 * lost its Copy and Regenerate. Caught by the FALSIFY case for exactly
 * that shape. The closer has to be FOUND, and then the tail checked.
 */
export function isVideoSuggestionText(text) {
  const body = String(text ?? "").trim();
  if (!body.startsWith("```") && !body.startsWith("~~~")) return false;

  const open = OPENER.exec(body);
  if (!open) return false;
  // Through the canonicaliser, so ```video-suggestion counts too — the
  // same reading the renderer makes.
  if (canonicalWidgetLanguage(open[2]) !== VIDEO_SUGGESTION_LANGUAGE) return false;

  const rest = body.slice(open[0].length);
  const marker = open[1][0] === "`" ? "`" : "~";
  const closer = new RegExp(`^[ \\t]*${marker}{${open[1].length},}[ \\t]*$`, "m");
  const found = closer.exec(rest);

  // No closing fence yet: the card is still streaming in, and a turn
  // mid-flight has nothing to copy or regenerate either.
  if (!found) return true;

  // Closed — so anything after it is a real answer alongside the card.
  return rest.slice(found.index + found[0].length).trim() === "";
}

/* ------------------------------------------------------------------ */
/*  Has this card already produced a video?                           */
/* ------------------------------------------------------------------ */

/**
 * ⚠️ TWO SOURCES, AND NEITHER ALONE IS ENOUGH — the same split
 * thread.jsx records for reuse media: "a job is in THIS session, a
 * thread message may be restored history". A generation runs OUTSIDE
 * the runtime, so the thread does not contain it until the conversation
 * is reloaded; and the job store is memory-only and is cleared when the
 * conversation is re-opened. Ask both.
 */

/** Does this message carry a video? */
export function hasVideoPart(message) {
  const parts = message?.content;
  if (!Array.isArray(parts)) return false;
  return parts.some(
    (p) => p?.type === "file" && String(p.mediaType || "").startsWith("video/"),
  );
}

/**
 * Was a video produced AFTER this card, in this conversation?
 *
 * ⚠️ "AFTER", NOT "ANYWHERE". A conversation can hold an earlier video
 * and then a new card — asking only "is there a video here" would hand
 * the reader a dead button on a card that has generated nothing. The
 * card's own message is the line to measure from.
 *
 * @param {Array<{id?: string}>} messages the thread, in order
 * @param {string|null} messageId the card's own message id
 */
export function videoGeneratedAfter(messages, messageId) {
  if (!Array.isArray(messages) || !messageId) return false;
  const at = messages.findIndex((m) => m?.id === messageId);
  if (at < 0) return false;
  for (let i = at + 1; i < messages.length; i++) {
    if (hasVideoPart(messages[i])) return true;
  }
  return false;
}

/**
 * What this card's generation is doing right now, from the job store.
 *
 * ⚠️ A FAILED OR CANCELLED JOB IS "idle", DELIBERATELY. The ask was to
 * stop duplicates once a video has been produced SUCCESSFULLY; leaving
 * the button dead after a failure would trap the reader behind a
 * control that can never work again, which is worse than the duplicate
 * it prevents. A cancelled job is the reader's own decision to stop.
 *
 * @returns {"idle"|"running"|"done"}
 */
export function videoJobState(jobs, { conversationId = null, prompt = "" } = {}) {
  let state = "idle";
  for (const job of Array.isArray(jobs) ? jobs : []) {
    if ((job?.conversationId ?? null) !== (conversationId ?? null)) continue;
    if (job?.prompt !== prompt) continue;
    // Later jobs win: a retry after a failure is what the reader sees.
    if (job.status === "running") state = "running";
    else if (job.status === "done") state = "done";
    else state = "idle";
  }
  return state;
}

/**
 * The same question, asked of a message's content parts.
 *
 * ⚠️ ANY NON-TEXT PART DISQUALIFIES IT. A turn carrying a file or an
 * image has something real to act on, whatever its text says.
 *
 * @param {Array<{type?: string, text?: string}>} content
 */
export function isVideoSuggestionMessage(content) {
  const parts = Array.isArray(content) ? content : [];
  if (parts.length === 0) return false;
  if (parts.some((p) => p?.type === "file" || p?.type === "image")) return false;
  const text = parts
    .filter((p) => p?.type === "text")
    .map((p) => p.text || "")
    .join("");
  return isVideoSuggestionText(text);
}
