/**
 * Which lane a v2 run runs in: "standard" or "uncensored" (hybrid lanes).
 * ------------------------------------------------------------------
 *   Mature content OFF (Studio preference `mature_content`, or Studio's
 *   preferences could not be loaded): always standard, reason "mature_off",
 *   and the classifier is not called. A pin of "uncensored" is refused
 *   (`denied: "mature_off"`, the route answers 403).
 *
 *   Mature content ON, the classifier is asked on EVERY message (owner
 *   decision 2026-12-10, replacing "an Unfiltered thread sticks forever"):
 *     1. pin         the user chose a lane for this message (Retry). The
 *                    classifier is still asked, only for `requestedOutput`,
 *                    unless the retry sent back the first run's reading
 *                    (`pinnedHint`): then that is reused and nothing is asked.
 *                    The hint never moves the lane.
 *     2. attachment  a tagged stored picture is Unfiltered → uncensored (the
 *                    classifier only reads text; it is still asked, beside
 *                    the attachment lookup, for `requestedOutput`)
 *     3. classifier  UNCENSORED_ELIGIBLE → uncensored, STANDARD → standard
 *                    (a plainly normal request leaves an Unfiltered thread)
 *     4. sticky      UNCERTAIN, an error or a timeout keeps the thread's
 *                    previous lane
 *     5. fail_safe   undecided with no previous lane → standard
 *
 *   A chat in child-safety strict mode (it had a child-safety refusal) is
 *   decided exactly the same way: strict mode never moves the lane, it only
 *   asks the harness and the gateway for extra checks (runs/route.js).
 *
 * `requestedOutput` is the classifier's text/image/video reading, returned
 * whenever the classifier answered (the route sends it as `intent_hint`).
 *
 * Pure apart from the injected `classify`, so it is unit-tested directly.
 */

export const LANES = ["standard", "uncensored"];

/**
 * How the lane check calls classifyPrivateIntent (lib/ai/intent-classifier.js):
 * the wider output set the harness takes as `intent_hint`, Redpill's
 * qwen3.8-27b as a backup on a different host from the self-hosted
 * Qwen3-27b, and a tag so rewards and attribution skip this hidden call.
 */
export const AGENTIC_CLASSIFIER_OPTIONS = Object.freeze({
  outputs: "agentic",
  backupModel: "qwen3.8-27b",
  tags: Object.freeze(["agentic-internal"]),
});

/** The `requestedOutput` values the harness takes as `intent_hint`. */
export const INTENT_HINTS = new Set(["TEXT", "IMAGE_GENERATE", "IMAGE_EDIT", "VIDEO_GENERATE", "AMBIGUOUS"]);

/** Refusal reasons that hold on every lane and every model: never retried, automatically or by hand. */
export const HARD_REFUSAL_REASONS = new Set(["policy", "child_safety"]);

export const isHardRefusal = (reason) => HARD_REFUSAL_REASONS.has(reason);

/** Strict mode for a device or temporary chat: its own history (sent by the browser) holds a child-safety refusal. */
export const historyHasChildSafetyRefusal = (history) => Array.isArray(history) && history.some((m) => m?.refused_reason === "child_safety");

/** The browser's side of the same check: a live or stored turn with a child-safety refusal. */
export function threadHasChildSafetyRefusal(state) {
  const runs = state?.runs || {};
  return (state?.turns || []).some((t) => t?.stored?.refusedReason === "child_safety" || (t?.runIds || []).some((id) => runs[id]?.refusedReason === "child_safety"));
}

const isLane = (v) => LANES.includes(v);

const VERDICT_LANE = new Map([
  ["UNCENSORED_ELIGIBLE", "uncensored"],
  ["STANDARD", "standard"],
]);

async function askClassifier(classify) {
  if (typeof classify !== "function") return null;
  try {
    return (await classify()) ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {object} p
 * @param {boolean} [p.mature] the user's Mature content setting (anything but `true` is off)
 * @param {string} [p.pin]
 * @param {string} [p.threadLane] the thread's previous lane (the tie-breaker when the classifier can't decide)
 * @param {() => Promise<{requestedOutput?: string, contentPolicy?: string}>} [p.classify]
 * @param {string} [p.pinnedHint] a retry's earlier reading (client-sent); used only with a valid pin and a known INTENT_HINTS value
 * @param {boolean|Promise<boolean>} [p.attachedUncensored] a stored picture attached to this message is Unfiltered
 * @returns {Promise<{lane: "standard"|"uncensored", reason: "pin"|"attachment"|"classifier"|"sticky"|"fail_safe"|"mature_off", requestedOutput?: string, denied?: "mature_off"}>}
 */
export async function decideLane({ mature, pin, threadLane, classify, pinnedHint, attachedUncensored = false } = {}) {
  if (mature !== true) {
    return pin === "uncensored" ? { lane: "standard", reason: "mature_off", denied: "mature_off" } : { lane: "standard", reason: "mature_off" };
  }
  if (isLane(pin) && INTENT_HINTS.has(pinnedHint)) return { lane: pin, reason: "pin", requestedOutput: pinnedHint };
  const [result, attached] = await Promise.all([askClassifier(classify), Promise.resolve(attachedUncensored).then((v) => v === true, () => false)]);
  const hint = typeof result?.requestedOutput === "string" ? { requestedOutput: result.requestedOutput } : {};
  if (isLane(pin)) return { lane: pin, reason: "pin", ...hint };
  if (attached) return { lane: "uncensored", reason: "attachment", ...hint };
  const verdict = VERDICT_LANE.get(result?.contentPolicy);
  if (verdict) return { lane: verdict, reason: "classifier", ...hint };
  if (isLane(threadLane)) return { lane: threadLane, reason: "sticky", ...hint };
  return { lane: "standard", reason: "fail_safe", ...hint };
}
