/**
 * The one string that says "this failed turn is the guest cap".
 * ------------------------------------------------------------------
 * Its own module because both sides of the suppression need it and they
 * live in different trees: the transport writes it
 * (chat-runtime-provider.jsx) and the renderer reads it (thread.jsx).
 * Importing either from the other would drag a client component's whole
 * dependency graph along for a constant.
 *
 * ⚠️ A CONTROL CHARACTER, NOT A WORD. It is prefixed to a sentence the
 * BACKEND wrote, which we never get to vet — so the marker has to be
 * something that cannot occur in ordinary prose, and must not survive
 * into anything a reader sees. U+0000 satisfies both: no message
 * contains it, and the renderer that matches on it draws nothing at all.
 *
 * ⚠️ IF THE SUPPRESSION EVER FAILS, THE FALLBACK IS THE OLD BEHAVIOUR —
 * the cap rendered as an inline notice in the thread. That is worse
 * than the composer alert but still truthful, which is the right way
 * round for a marker to break.
 */

export const GUEST_LIMIT_MARKER = "\u0000guest-limit\u0000";

/** Does this failed turn's text carry the marker? */
export const isGuestLimitText = (text) =>
  typeof text === "string" && text.startsWith(GUEST_LIMIT_MARKER);
