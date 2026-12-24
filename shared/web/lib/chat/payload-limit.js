/**
 * Telling OUR 413 apart from the one in front of us.
 * ------------------------------------------------------------------
 * Two very different things answer a chat send with 413:
 *
 *   OURS       app/api/chat/route.js refuses a single oversized
 *              attachment or an over-long recording. The reader can fix
 *              it — crop the picture, trim the audio — and the rest of
 *              the conversation is fine.
 *   THE EDGE'S the proxy in front of this application rejects the whole
 *              request body before any of our code runs. Nothing about
 *              THIS message is wrong; the conversation has simply grown
 *              past what can be sent, and every later send in it fails
 *              the same way.
 *
 * Only the second may lock a conversation, and the brief says so in as
 * many words: "Apply this restriction only when the backend specifically
 * returns a chat request payload/context limit exceeded error."
 *
 * ⚠️ THE TEST IS A CODE WE WRITE, NOT PROSE WE READ. The obvious
 * implementation — "is the body HTML?" — keys on something neither side
 * promised: a proxy may answer JSON, and our own sentence may one day
 * be wrapped. Our route stamps its own refusals instead, so the rule
 * becomes "a 413 this application did not send", which is exactly the
 * claim being made and cannot drift with anyone's wording.
 *
 * ⚠️ NO "use client": the route imports CODES to stamp its responses
 * and the browser imports the reader. One file, so the two halves
 * cannot disagree about the spelling.
 */

/** Stamped onto the 413s app/api/chat/route.js sends itself. */
export const PAYLOAD_REFUSAL_CODES = Object.freeze({
  /** One attached image or video is past MAX_REQUEST_PAYLOAD_BYTES. */
  attachment: "attachment_too_large",
  /** One recording is past MAX_AUDIO_BYTES. */
  recording: "recording_too_large",
  /** A signed-out send past the guest body cap: signing in fixes it, not a new chat. */
  guestBody: "guest_body_too_large",
});

const OURS = Object.freeze(Object.values(PAYLOAD_REFUSAL_CODES));

/**
 * Is this 413 the conversation being too big to send?
 *
 * @param {number} status   the response status
 * @param {string} body     the response body, already read as text
 * @returns {boolean} true when the conversation should be locked
 */
export function isContextLimitRefusal(status, body) {
  if (status !== 413) return false;
  try {
    const parsed = JSON.parse(body);
    /* One of ours: a fixable problem with THIS message. Leave the
       conversation alone and let the normal error path show it. */
    if (parsed && OURS.includes(parsed.code)) return false;
  } catch {
    /* Not JSON at all — an HTML error page from the proxy. */
  }
  return true;
}
