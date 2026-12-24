/**
 * The route's failure code, read off a message — in either shape.
 * ------------------------------------------------------------------
 * app/api/chat/route.js writes ONE thing (`withErrorCode`):
 *
 *     { type: "data-error-code", data: { code } }
 *
 * and it arrives at the two readers looking DIFFERENT, which is the
 * whole reason this file exists.
 *
 * ⚠️ MEASURED, NOT ASSUMED. lib/chat/media-jobs.js reads the AI SDK
 * stream directly and sees the part exactly as written. The chat
 * runtime does not: assistant-ui splits the `data-` prefix off the type
 * and keeps the rest as a name, so the same part arrives as
 *
 *     { type: "data", name: "error-code", data: { code } }
 *
 * Captured in the browser on 2026-11-21 from a failed turn. A reader
 * that matched only the first shape would compile, run, and silently
 * never match — which is precisely why the regenerate path showed a
 * plain error strip where the first attempt had shown a card.
 *
 * ⚠️ IT RETURNS null, NEVER A GUESS. Most failures carry no code at
 * all — the route only writes one when providerErrorCode classified it
 * — so "no code" is the ordinary case and means "draw whatever you
 * drew before".
 */

import { CREDITS_EXHAUSTED_MESSAGE, INSUFFICIENT_CREDITS, NOT_ENOUGH_CREDITS_MESSAGE } from "./provider-error";

/** The name assistant-ui is left with once it strips `data-`. */
const AUI_NAME = "error-code";
/** The raw type as the route writes it, which media-jobs sees. */
const RAW_TYPE = "data-error-code";

/**
 * @param {Array<object>|null|undefined} parts  message.parts
 * @returns {string|null} the code, or null when the message carries none
 */
export function errorCodeFromParts(parts) {
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const code = part.data?.code;
    if (typeof code !== "string" || !code) continue;
    /* Either spelling of the same part — see the header. */
    if (part.type === RAW_TYPE) return code;
    if (part.type === "data" && part.name === AUI_NAME) return code;
  }
  return null;
}

/**
 * The code for a failed turn, from whatever evidence there is.
 * ------------------------------------------------------------------
 * ⚠️ THE PART IS NOT ALWAYS THERE, AND THAT IS THE WHOLE REASON THIS
 * EXISTS. `withErrorCode` in app/api/chat/route.js wraps exactly TWO
 * paths — the image stream and the video stream. Every other failure
 * reaches the reader with no part at all:
 *
 *   - a pre-stream refusal returns Response.json({error}), so the turn
 *     has no parts whatsoever ("… edits images — attach the image to
 *     edit" is one of these);
 *   - a turn restored from history has the sentence and nothing else.
 *
 * Both were still drawing a plain red strip after the code was wired
 * up, because the code was the only thing being read.
 *
 * ⚠️ THE PART STILL WINS WHEN IT EXISTS. It is machine-readable and
 * survives a rewording; the sentence is a fallback, and a weaker one.
 * Preferring the part also means the two can never disagree.
 *
 * ⚠️ ONLY SENTENCES THIS APP WROTE ARE MATCHED. See
 * CREDITS_EXHAUSTED_MESSAGE — it is produced on one line by
 * formatProviderError and imported here, so this is recognising our own
 * output rather than guessing at prose. Matching the BACKEND's wording,
 * or a model's, would be a different and unsound thing.
 *
 * @param {{parts?: Array<object>|null, text?: string|null}} args
 * @returns {string|null}
 */
export function codeForFailure({ parts, text } = {}) {
  const fromPart = errorCodeFromParts(parts);
  if (fromPart) return fromPart;

  /* Exact match, trimmed. Not a substring test: "…your credits have run
     out…" quoted inside a longer sentence somebody else wrote is not a
     claim this app made. */
  const said = typeof text === "string" ? text.trim() : "";
  if (said === CREDITS_EXHAUSTED_MESSAGE || said === NOT_ENOUGH_CREDITS_MESSAGE) {
    return INSUFFICIENT_CREDITS;
  }
  return null;
}
