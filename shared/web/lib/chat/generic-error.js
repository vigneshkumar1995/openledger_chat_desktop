/**
 * The sentence shown when a turn failed for a reason we could not name.
 * ------------------------------------------------------------------
 * One constant, because two places need to agree about it: the route
 * WRITES it (formatProviderError) and the runtime provider RECOGNISES it
 * when reading history back.
 *
 * ⚠️ WHY RECOGNISING IT IS SOUND, WHERE PARSING MODEL PROSE WOULD NOT BE.
 * This string never came from a model. It is produced by this app, on
 * one line, for every unclassified provider failure — so matching it
 * exactly identifies OUR error, not something an assistant happened to
 * say. That is the whole difference between this and guessing at
 * free text.
 */
export const GENERIC_REPLY_ERROR =
  "We couldn\u2019t process your request. Please try a different model or try again later.";

/**
 * The same fallback, but naming the model that failed.
 *
 * Every failure sentence this app writes now opens with the model's
 * display name ("GLM 5.3 is currently overloaded…"), because the reader
 * picked that model and it is the one thing they can act on — switch it,
 * or wait for it. The unclassified case is the one that used to say
 * nothing at all about which model went wrong.
 *
 * ⚠️ NOT ADDED TO HISTORICAL_WORDINGS, AND THAT IS NOT AN OVERSIGHT.
 * That list recognises text sitting in history from before failures were
 * flagged; this wording only ever appears on turns that DO carry the
 * flag, so nothing needs to recognise it after the fact. Adding it would
 * also be unsound — the name varies per model, so it is a family of
 * strings, not a constant, and matching it loosely would start claiming
 * real answers were errors.
 *
 * @param {string} [name] the model's display label
 */
export function genericReplyError(name) {
  /* ⚠️ `name` IS ACCEPTED AND IGNORED, AND THAT IS A CHANGE WORTH
     STATING. Every other failure sentence opens with the model's label
     because that is the thing a reader can act on. This one no longer
     does: the specified copy is one fixed sentence, and the advice it
     gives ("try a different model") does not depend on naming the one
     that failed. The parameter stays so the dozen call sites need no
     edit, and so re-introducing the name is a one-line change. */
  void name;
  return GENERIC_REPLY_ERROR;
}

/**
 * A prompt the model declined on content grounds.
 *
 * ⚠️ THIS ONE NAMES THE MODEL, AND THE GENERIC ONE DOES NOT. That is
 * not an inconsistency: here the name is the actionable part. The
 * reader is being told that THIS model refused, and that another may
 * not — so the sentence has to say which one did.
 *
 * ⚠️ A REAL NEWLINE, NOT TWO SENTENCES RUN TOGETHER. The second line is
 * the instruction and the first is the fact; the warning notice renders
 * with `whitespace-pre-line` so the break survives, rather than
 * depending on where a particular card happens to wrap.
 *
 * @param {string} [name] the model's display label
 */
export function contentBlockedError(name) {
  return `${name || "This model"} ${BLOCKED_TAIL}`;
}

/**
 * The invariant part of that sentence.
 *
 * ⚠️ MATCHED AS A SUFFIX, BECAUSE THE NAME VARIES. The note on
 * HISTORICAL_WORDINGS warns that a sentence carrying a model name is a
 * FAMILY of strings, not a constant, and that matching one loosely
 * starts claiming real answers were errors. This tail is specific
 * enough to be safe: no model writes "blocked this content. Try again
 * with a more permissive model." about itself.
 */
const BLOCKED_TAIL =
  "blocked this content.\nTry again with a more permissive model.";

/**
 * A model the gateway will not serve.
 *
 * ⚠️ THE OLD WORDING EXPLAINED OUR PLUMBING, NOT THEIR PROBLEM. It said
 * the model "is no longer offered by the gateway", that it "may have
 * been removed from the gateway configuration", and asked the reader to
 * reload to refresh the model list — three facts about how this
 * application is wired, and one instruction that does not fix anything
 * a reader can act on. Picking another model does.
 *
 * @param {string} [name] the model's display label
 */
export function modelUnavailableError(name) {
  return `${name || "That model"} ${UNAVAILABLE_TAIL}`;
}

/**
 * ⚠️ MATCHED AS A SUFFIX, for the reason contentBlockedError documents:
 * a sentence carrying a model name is a FAMILY of strings, and the tail
 * is the part that is actually constant.
 */
const UNAVAILABLE_TAIL =
  "is currently unavailable. Please select another model to generate your results.";

/**
 * Should this failure be shown as a WARNING rather than an error?
 *
 * ⚠️ THE TEXT IS THE FLAG, AND THAT IS SOUND HERE FOR THE SAME REASON
 * isLegacyGenericError IS: this string never came from a model. It is
 * produced by this app, on one line, for the two cases the brief names
 * — a prompt declined on content grounds, and a failure whose cause we
 * could not identify. Matching it exactly identifies OUR sentence, not
 * something an assistant happened to say.
 *
 * ⚠️ WHY A PREDICATE RATHER THAN A PROP THREADED THROUGH. A failure is
 * persisted as ordinary message text and re-rendered from storage on
 * reload, so a severity passed down the live stream would be gone the
 * moment the page refreshed — the same turn would be amber before a
 * reload and red after it. The sentence survives the round trip.
 *
 * Only the CURRENT wording. Errors stored under the older sentences
 * keep the red badge: they are still recognised as failures (that is
 * what HISTORICAL_WORDINGS is for), and silently restyling history
 * would claim we knew which of them were refusals, which we do not.
 */
export function isWarningFailure(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  return (
    trimmed === GENERIC_REPLY_ERROR ||
    trimmed.endsWith(BLOCKED_TAIL) ||
    trimmed.endsWith(UNAVAILABLE_TAIL)
  );
}

/** Was this failure "the gateway will not serve that model"? */
export function isModelUnavailable(text) {
  return typeof text === "string" && text.trim().endsWith(UNAVAILABLE_TAIL);
}

/** Was this failure specifically a content refusal? */
export function isContentBlocked(text) {
  return typeof text === "string" && text.trim().endsWith(BLOCKED_TAIL);
}

/**
 * The model name a content-refusal sentence starts with ("Auto blocked
 * this content…" → "Auto"), or null when the text is not one.
 * For a failure that arrived before the route sent any model metadata.
 */
export function blockedModelName(text) {
  if (!isContentBlocked(text)) return null;
  const said = text.trim();
  return said.slice(0, said.length - BLOCKED_TAIL.length).trim() || null;
}

/**
 * Every wording this app has ever used for that failure.
 *
 * ⚠️ FROZEN, AND APPEND-ONLY. These exist to recognise messages ALREADY
 * SITTING IN HISTORY, so they must not follow the current wording:
 * re-pointing this at GENERIC_REPLY_ERROR would make every stored error
 * stop matching the day the copy is reworded. When the sentence above
 * changes, add the old one here rather than editing it.
 *
 * The reason there is anything to recognise: failures are persisted as
 * ordinary message text, and rows written before the `failed` flag
 * existed carry no other trace of having gone wrong. Without this they
 * come back looking like answers, and the action row offers to generate
 * a picture from the apology.
 */
const HISTORICAL_WORDINGS = Object.freeze([
  /**
   * The "high demand" wording, retired 2026-11-07.
   *
   * ⚠️ IT CLAIMED A CAUSE IT COULD NOT KNOW, and that was the bug. This
   * sentence is what EVERY unclassified failure said, so a provider
   * whose origin was unreachable (523) and a model that answered
   * successfully with zero images both told the reader to wait for
   * capacity. Both were measured; neither was busy. The wording now
   * states the failure and stops there.
   *
   * It stays here because messages written under it are sitting in
   * people's history, and without this they come back looking like
   * answers.
   */
  "This model is experiencing high demand right now. Please try again in a few minutes or choose a different model from the model menu.",
  // Pre-content-review wording. It MUST stay: messages stored under it
  // are still in users' histories, and this list is how they are
  // recognised as ours. Add, never replace.
  "This model is currently experiencing high traffic. Please try again in a few minutes or select a different model from the settings.",
  /**
   * Retired 2026-11-18, when the copy became one fixed sentence shown
   * as a warning rather than an error.
   *
   * ⚠️ APPENDED, NOT SUBSTITUTED, exactly as the note above requires.
   * Turns written under this wording are sitting in people's history;
   * this entry is the only thing that still recognises them as ours.
   */
  "This model couldn\u2019t complete this request. Please try again, or choose a different model from the model menu.",
]);

/**
 * Was this stored message OUR generic failure, written before failures
 * were marked as such?
 *
 * ⚠️ DELIBERATELY NARROW. Only an assistant turn whose ENTIRE text is
 * one of those sentences, carrying nothing else — no media, no
 * citations. A real answer that merely quotes the phrase keeps its
 * actions, because it would have other content around it.
 *
 * @param {{role?: string, text?: string, media?: unknown[], sources?: unknown[]}} stored
 */
export function isLegacyGenericError(stored) {
  if (!stored || stored.role !== "assistant") return false;
  if (Array.isArray(stored.media) && stored.media.length > 0) return false;
  if (Array.isArray(stored.sources) && stored.sources.length > 0) return false;
  const text = typeof stored.text === "string" ? stored.text.trim() : "";
  return text.length > 0 && HISTORICAL_WORDINGS.includes(text);
}
