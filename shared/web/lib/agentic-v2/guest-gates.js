/**
 * What a signed-out guest (and a Free account) is steered to sign in or
 * upgrade for, instead of starting a run. Pure; client + server safe.
 */

/** Refusals a guest's run can end in that signing in (or a free account) fixes: shown as the in-thread sign-in reply. */
export const GUEST_SIGN_IN_CODES = Object.freeze(["no_credits", "access_denied", "plan_limit", "upgrade_required", "allowance_used"]);
export const isGuestSignInCode = (code) => GUEST_SIGN_IN_CODES.includes(code);

/**
 * Videos are not made for guests or Free accounts: the request gets the
 * video card (Sign in / Upgrade) instead of a run. A plan still loading is
 * not "Free", so a Pro account is never stopped while it loads.
 */
export function videoNeedsUpgrade({ signedIn, plan, planStatus }) {
  return !signedIn || (planStatus === "ready" && plan === "free");
}

/*
 * ⚠️ THE VIDEO HALF OF lib/ai/auto-model.js classifyIntent, KEPT IN STEP BY
 * A PARITY TEST (guest-gates.test.js). auto-model.js is server-only (it pulls
 * lib/ai/gateway.js, node:crypto and gateway secrets), so the browser cannot
 * import it. TODO: move classifyIntent's regexes to a client-safe lib/ai module
 * that both import, then delete this copy.
 */
const INFORMATIONAL =
  /\b(how (do|does|did|can|could|would|should|to)\b|what('s| is| are|s)\b|why\b|when\b|which\b|who\b|explain\b|describe\b|tell me\b|difference between\b|compare\b|tutorial\b|guide\b|best way\b|help me (understand|learn|with)\b|recommend\b|suggest\b|example of\b|meaning of\b|define\b)/i;
const GENERATE_VERB = /\b(generate|create|make|produce|render|design|build|compose|imagine|visuali[sz]e)\b/i;
const VIDEO_VERB = /\banimate\b/i;
const VIDEO_NOUN = /\b(videos?|clips?|animations?|movies?|footage|reels?|montages?|time-?lapses?|gifs?|shorts?)\b/i;

/** Same answer as `classifyIntent(text) === "video"`. */
export function isVideoRequest(text) {
  const s = String(text || "").trim();
  if (!s || INFORMATIONAL.test(s)) return false;
  return VIDEO_VERB.test(s) || (GENERATE_VERB.test(s) && VIDEO_NOUN.test(s));
}

/** The assistant reply that draws the existing video card (components/chat/widgets/video-suggestion-widget.jsx). */
export function videoSuggestionReply(prompt) {
  return `\`\`\`videosuggestion\n${JSON.stringify({ prompt: String(prompt || "").trim() })}\n\`\`\``;
}
