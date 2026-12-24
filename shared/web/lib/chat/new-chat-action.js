"use client";

/**
 * "Start a new conversation", from somewhere that cannot reach the screen.
 * ------------------------------------------------------------------
 * ⚠️ A SEAM, NOT A SECOND SOURCE OF TRUTH — the same arrangement, for
 * the same reason, as lib/chat/active-conversation.js. The screen owns
 * what starting a conversation MEANS (ChatScreen's startFreshChat also
 * drops the model and the agent; Compare's handleNew clears its own
 * run), and the notice that needs to offer it renders inside the
 * composer, about ten layers below. `<Thread />` takes no props, so
 * there is no prop to drill.
 *
 * ⚠️ A ROUTER PUSH WOULD NOT HAVE DONE. Navigating to /chat remounts
 * the whole screen — which ChatScreen's own notes call out as what lost
 * the first message of a promoted draft — and it skips the model and
 * agent reset, so the "new" conversation would inherit the old one's
 * model. The screens already have handlers that do this correctly; this
 * only carries the call to them.
 *
 * ⚠️ LAST PUBLISHER WINS, AND UNPUBLISHING IS GUARDED. Chat and Compare
 * are separate routes and only one is mounted at a time, but their
 * unmount and the next screen's mount can interleave — so a screen
 * clears the handler only if it is still its own, never blindly.
 */

/** @type {(() => void)|null} */
let handler = null;

/**
 * Publish this screen's "new conversation" action.
 * @param {() => void} fn
 * @returns {() => void} call on unmount
 */
export function publishNewChat(fn) {
  if (typeof fn !== "function") return () => {};
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}

/**
 * Start a new conversation on whichever screen is mounted.
 *
 * @returns {boolean} false when no screen has published one — the
 *   caller can then fall back to a link rather than render a button
 *   that does nothing.
 */
export function startNewChat() {
  if (!handler) return false;
  handler();
  return true;
}
