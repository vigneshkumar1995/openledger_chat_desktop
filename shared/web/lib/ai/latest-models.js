/**
 * Latest models, listed first in the model picker (user, 2026-12-18)
 * ------------------------------------------------------------------
 * The models in this list lead every picker tab they appear on, in
 * exactly this order. In the live catalogue the first seven are chat
 * models (they lead Text) and muse-video-2 is text-to-video (it leads
 * Text-Video); All shows every one of them.
 *
 * ⚠️ ORDER ONLY. Nothing is added, removed or unlocked by this list. An
 * id that is not in the catalogue (or not on the tab) is simply not
 * there to rank. Used by the comparator in components/chat/model-selector.jsx,
 * where the rule sits below the current selection, Auto and Recently
 * used, and above favourites; a latest model the reader cannot run
 * stays in the greyed block at the bottom.
 *
 * Matching ignores case and any provider prefix ("openai/gpt-6-astra"
 * matches "gpt-6-astra"), because the gateway's ids are not written here.
 */
export const LATEST_MODEL_IDS = [
  "gpt-6-astra-pro",
  "gpt-6-astra",
  "muse-wonder",
  "muse-spark-1.3",
  "muse-spark-open",
  "muse-glimmer-30b",
  "muse-ember-1.1",
  // A video model (text-to-video): it leads Text-Video, and sits 8th on All.
  "muse-video-2",
];

const RANK = new Map(LATEST_MODEL_IDS.map((id, i) => [id.toLowerCase(), i]));

/** Position in LATEST_MODEL_IDS, or undefined for a model not on the list. */
export function latestRank(id) {
  if (typeof id !== "string" || !id) return undefined;
  const lower = id.toLowerCase();
  const exact = RANK.get(lower);
  if (exact !== undefined) return exact;
  const slash = lower.lastIndexOf("/");
  return slash >= 0 ? RANK.get(lower.slice(slash + 1)) : undefined;
}
