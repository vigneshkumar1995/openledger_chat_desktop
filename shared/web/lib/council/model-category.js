/**
 * One Compare lineup, one category.
 * ------------------------------------------------------------------
 * A comparison is only a comparison if the columns were asked the same
 * question under the same rules. An uncensored model and a normal one
 * answer to different content policies, so a lineup mixing them is not
 * four answers to one question — it is two questions, and the judge is
 * asked to pick a winner between them.
 *
 * ⚠️ THE TAG IS THE BACKEND'S, NOT A LIST KEPT HERE. isUncensoredModel
 * reads the visibility values the catalogue publishes, which is the
 * same reading the pills, the filters and the Community share gate use
 * — so a model the backend reclassifies changes category here the same
 * day, with nothing to edit. See lib/ai/model-visibility.js.
 */

import { isUncensoredModel } from "@/lib/ai/model-visibility";
import { tx } from "@/lib/i18n/translate";

/** What the reader is told to pick instead. */
const WANT_UNCENSORED =
  "Please select an Unsensor Model. All models in Compare Mode must belong to the same category.";
const WANT_NORMAL =
  "Please select a Normal Model. All models in Compare Mode must belong to the same category.";

/**
 * The category a lineup has settled on, or null while it is empty.
 *
 * ⚠️ DERIVED FROM THE LINEUP, NOT REMEMBERED FROM THE FIRST CLICK. The
 * brief describes it as "the first selected model decides", and storing
 * that would be the obvious reading — but then removing that model
 * leaves the rule enforcing a category nothing in the lineup has any
 * more, and clearing the lineup would not reset it. Reading the current
 * members gives the same answer while the first model is still there,
 * and the right one after it is replaced.
 *
 * @param {object[]} lineup  the models currently in Compare
 * @returns {boolean|null} true = uncensored, false = normal, null = empty
 */
export function lineupCategory(lineup) {
  const models = (Array.isArray(lineup) ? lineup : []).filter(Boolean);
  if (models.length === 0) return null;
  return isUncensoredModel(models[0]);
}

/**
 * Why this model may not join that lineup, or null if it may.
 *
 * @param {object[]} lineup     models already chosen
 * @param {object} candidate    the model being added
 * @returns {string|null} the sentence to show, or null to allow
 */
export function categoryConflict(lineup, candidate) {
  if (!candidate) return null;
  const want = lineupCategory(lineup);
  if (want === null) return null; // first pick decides; nothing to clash with

  /* Already in the lineup — removing is always allowed, and a toggle
     off must never be refused. */
  const already = (Array.isArray(lineup) ? lineup : []).some(
    (m) => m && m.id === candidate.id,
  );
  if (already) return null;

  const isUncensored = isUncensoredModel(candidate);
  if (isUncensored === want) return null;

  /* The constants above are the English (tests compare against them);
     the reader is shown it in their language. */
  return want
    ? tx("compare:category.wantUncensored", "Please select an Unsensor Model. All models in Compare Mode must belong to the same category.")
    : tx("compare:category.wantNormal", "Please select a Normal Model. All models in Compare Mode must belong to the same category.");
}

export { WANT_NORMAL, WANT_UNCENSORED };
