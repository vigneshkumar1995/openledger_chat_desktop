/**
 * Did this finished turn's picture or video fail for lack of credits?
 * ------------------------------------------------------------------
 * (user, 2026-12-15) The agent service sends NO code for a tool step that
 * the gateway refused for credits: the step ends failed / refused / limit,
 * and the agent explains it in its own words ("your account doesn't have
 * enough credits…"). A run-level `no_credits` error has its own card; this
 * covers the in-run case so the reply can offer Upgrade.
 *
 * ⚠️ BOTH SIGNALS ARE REQUIRED. A media step that didn't finish AND credit
 * wording in that step's summary or the reply. Credit talk alone (a
 * question about pricing) or a failed picture alone (a content refusal)
 * never shows the card.
 *
 * ⚠️ WORDING IS THE ONLY SIGNAL TODAY. If the service ever puts `no_credits`
 * on the step (summary/code/error_code), that is matched too, no wording
 * needed.
 */

export const MEDIA_TOOLS = new Set(["generate_image", "edit_image", "photo_edit", "video_generate", "finish_video"]);
const UNFINISHED = new Set(["failed", "refused", "limit"]);

/** Credit-shortage wording, in the summary or the reply. */
export const CREDITS_SHORT_RE =
  /(?:\bnot|n't|\bwithout)\s+(?:have\s+|having\s+)?enough\s+credits?\b|\binsufficient\s+credits?\b|\b(?:out\s+of|no(?:\s+more|\s+remaining)?)\s+credits?\b|\bno_credits\b|\bcredits?\b[^.\n]{0,40}\b(?:insufficient|exhausted|too low|ran out|run out)\b/i;

/**
 * @param {object} view a turn view (reducer or stored)
 * @returns {boolean}
 */
export function creditShortfall(view) {
  if (!view || view.running || view.upgrade) return false;
  if (view.error?.code === "no_credits") return false; // the run-level card covers it
  const steps = (view.timeline || []).filter((it) => it?.kind === "tool" && MEDIA_TOOLS.has(it.tool) && UNFINISHED.has(it.status));
  if (!steps.length) return false;
  if (steps.some((it) => [it.code, it.error_code].includes("no_credits"))) return true;
  if (steps.some((it) => CREDITS_SHORT_RE.test(String(it.summary || "")))) return true;
  return CREDITS_SHORT_RE.test(String(view.text || ""));
}
