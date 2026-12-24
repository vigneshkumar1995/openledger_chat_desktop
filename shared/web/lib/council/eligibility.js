/**
 * Who may use Council, and which models may sit on it.
 * ------------------------------------------------------------------
 * Client-side gating, same stance as the model picker: the UI hides what
 * the plan does not cover, and the gateway's own access control is the
 * real enforcement behind it.
 */

import { isE2eeModel } from "@/lib/e2ee/constants";
import { isAutoModel, GATEWAY_AUTO_POOL_ID } from "@/lib/ai/auto-model-client";
import { isModelLocked, rankForPlan } from "@/lib/ai/model-access";
import { IMAGE_TO_IMAGE, TEXT_TO_IMAGE } from "@/lib/ai/capabilities";
import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import {
  COUNCIL_MIN_PLAN,
  COUNCIL_MAX_MEMBERS,
  COUNCIL_TEXT_MODELS,
  DEFAULT_JUDGE_MODEL,
  NO_JUDGE,
} from "./constants";

/** Pro and above. */
export function canUseCouncil(planId) {
  return rankForPlan(planId) >= rankForPlan(COUNCIL_MIN_PLAN);
}

/**
 * A model that can sit on the council: a servable text model the plan
 * covers, that the GATEWAY searches the web for.
 *
 * E2EE models are out because the judge (and this server) must read
 * every answer in the clear; Auto is out because a comparison needs to
 * know which model it is comparing. Models without gateway search are
 * out because Council attaches no client tools — such a model would
 * answer from memory beside columns that searched, which reads as a
 * fair comparison and is not one.
 */
export function isCouncilEligible(model, planId, opts) {
  return councilRejectReason(model, planId, opts) === null;
}

/**
 * WHY a model may not sit on the council, or null if it may.
 *
 * The rules live here rather than inside isCouncilEligible so the
 * development warning below reports the same reason the gate acted on,
 * instead of a second copy that can drift away from it.
 *
 * ⚠️ `ignorePlan` IS A DISPLAY SWITCH, NOT A SECOND RULE SET. The
 * picker LISTS more models than it lets you pick: a plan-locked model is
 * shown dimmed with the plan that unlocks it, the way the chat picker
 * has always shown them. Both lists come from this one function so they
 * cannot drift — the only difference between "listable" and "eligible"
 * is this flag, and everything that decides what actually RUNS (the
 * judge, the send-time lineup check) asks without it.
 *
 * @param {object} model
 * @param {string} planId
 * ⚠️ `ignoreList` IS FOR ASKING "WOULD THIS QUALIFY IF SOMEONE ADDED
 * IT?" — and it has to exist because the list check runs FIRST. Without
 * it every model off the list reports "not on the Council text list",
 * including Auto, the E2EE variants and everything with no web search,
 * so a caller trying to spot genuine omissions is handed the whole
 * catalogue. (Measured: 41 "omissions", of which 30 were models that
 * fail a real rule anyway.)
 *
 * @param {{ignorePlan?: boolean, ignoreList?: boolean}} [opts]
 */
export function councilRejectReason(
  model,
  planId,
  { ignorePlan = false, ignoreList = false } = {},
) {
  if (!model?.id || model.kind !== "chat") return "not a text model";
  if (!ignoreList && !COUNCIL_TEXT_MODELS.has(model.id)) {
    return "not on the Compare text list";
  }
  if (isAutoModel(model.id) || model.id === GATEWAY_AUTO_POOL_ID || model.auto) {
    return "Auto picks a model, so there is nothing to name in a comparison";
  }
  if (isE2eeModel(model.id)) return "E2EE — the judge could not read the answer";
  if (model.ready === false || model.available === false) return "not servable right now";
  if (!model.webSearch) return "the gateway publishes no web search for it";
  if (!ignorePlan && isModelLocked(model, planId)) return "the plan does not cover it";
  return null;
}

/** Warned about once per id, so a re-render does not repeat itself. */
const warnedHidden = new Set();

/**
 * ⚠️ A LISTED MODEL THAT NEVER APPEARS IS OTHERWISE INVISIBLE.
 *
 * COUNCIL_TEXT_MODELS names the lineup, but a model still has to clear
 * the rules above — and when it does not, it is simply absent from the
 * picker with nothing to say why. This says why, once, in development.
 *
 * ⚠️ ONLY MODELS THE CATALOGUE ACTUALLY HAS. "On the list but not in the
 * catalogue" was the obvious second warning to write, and it is useless:
 * it fires for all thirteen on the first render, before the catalogue has
 * loaded, every single time. A warning that cries wolf on every page load
 * is worse than no warning, because it trains the reader to scroll past
 * the one that is real.
 */
function warnHiddenFromList(catalog, planId) {
  if (process.env.NODE_ENV === "production") return;
  for (const model of catalog) {
    const id = model?.id;
    if (!id || !COUNCIL_TEXT_MODELS.has(id) || warnedHidden.has(id)) continue;
    /* ignorePlan: a plan-locked model is no longer hidden — it is
       listed with a lock badge — so warning that it "is hidden" would
       be false. This warns only about the reasons that really do keep a
       listed model off the screen. */
    const reason = councilRejectReason(model, planId, { ignorePlan: true });
    if (!reason) continue;
    warnedHidden.add(id);
    console.warn(`[Compare] "${id}" is on the Compare text list but is hidden: ${reason}.`);
  }
}

/** Warned about once per id, like warnedHidden above. */
const warnedMissing = new Set();

/**
 * ⚠️ THE LIST FALLING BEHIND THE CATALOGUE IS SILENT, AND THAT IS HOW
 * IT ROTTED. warnHiddenFromList() above only looks at models that ARE on
 * the list. A model the gateway added which clears every Consensus rule
 * and simply was never added here produces nothing at all — so by
 * 2026-10-25 twenty-two of them had accumulated, five providers had no
 * representation, and the only sign was a picker that looked short.
 *
 * ⚠️ THIS IS THE WARNING THE COMMENT ABOVE REJECTED, INVERTED — and
 * the inversion is what makes it safe. "On the list but not in the
 * catalogue" fires for every id before the catalogue loads, on every
 * page load. This iterates the CATALOGUE, so it cannot say anything
 * until there is a catalogue to say it about, and an empty one is
 * simply a no-op.
 */
function warnMissingFromList(catalog, planId) {
  if (process.env.NODE_ENV === "production") return;

  const missing = [];
  for (const model of catalog) {
    const id = model?.id;
    if (!id || COUNCIL_TEXT_MODELS.has(id) || warnedMissing.has(id)) continue;
    /* ignoreList: "would this qualify if it were listed?". ignorePlan:
       a model this reader cannot afford is still one the LINEUP should
       name — the list is the product's panel, not this account's. */
    if (councilRejectReason(model, planId, { ignorePlan: true, ignoreList: true }) !== null) {
      continue;
    }
    warnedMissing.add(id);
    missing.push(id);
  }
  if (missing.length === 0) return;

  /* ⚠️ ONE LINE, NOT ONE PER MODEL. There are a dozen of these at any
     time and they are suggestions, not faults; a dozen separate warnings
     on every page load is the "cries wolf" failure the comment above
     warns about, just from the other direction. */
  console.warn(
    `[Compare] ${missing.length} Compare-eligible model(s) are not on the Compare ` +
      `text list (lib/council/constants.js): ${missing.join(", ")}.`,
  );
}

export function councilEligibleModels(catalog, planId) {
  const list = (catalog || []).filter((m) => isCouncilEligible(m, planId));
  warnHiddenFromList(catalog || [], planId);
  warnMissingFromList(catalog || [], planId);
  return list;
}

/**
 * What the PICKER shows: everything eligible on some plan, including the
 * models this one does not cover.
 *
 * ⚠️ FOR DISPLAY ONLY. Nothing here may be selected, judged with, or
 * sent — those all read councilEligibleModels(). A Pro account was
 * seeing two rows out of thirteen with nothing on screen to say why, or
 * that the rest come with Pro+; this is the list that answers that, and
 * the panel renders its locked rows dimmed and badged.
 */
export function councilListableModels(catalog, planId) {
  return (catalog || []).filter((m) => isCouncilEligible(m, planId, { ignorePlan: true }));
}

/**
 * A model that can sit on an IMAGE council.
 *
 * Deliberately looser than the text rules. There is no judge reading the
 * answers — the reader's own eye is the verdict — so the "this server
 * must read every answer" constraint that rules out E2EE for text does
 * not apply. Gateway web search is meaningless for a picture. What is
 * left: it draws, the plan covers it, and it is servable.
 *
 * Auto is still out, for the same reason as text: a comparison has to
 * be able to name what it is comparing.
 *
 * ⚠️ NO UNCENSORED IMAGE MODELS (2026-12-15, owner). Out for every plan,
 * not just locked: the backend's "uncensored" tag OR an "(Unfiltered)"
 * id, the same isUnfilteredModel test the picker's age lock uses. Text
 * Compare keeps its uncensored models; Chat and the Studio keep theirs.
 */
export function isCouncilImageEligible(model, planId, { ignorePlan = false } = {}) {
  if (!model?.id || model.kind !== "image") return false;
  if (isUnfilteredModel(model)) return false;
  if (isAutoModel(model.id) || model.id === GATEWAY_AUTO_POOL_ID || model.auto) return false;
  if (model.ready === false || model.available === false) return false;
  if (!takesTextPrompt(model)) return false;
  return ignorePlan || !isModelLocked(model, planId);
}

/**
 * Can this image model work from a PROMPT, with nothing attached?
 *
 * ⚠️ COMPARE SENDS A PROMPT AND NOTHING ELSE, which is the whole reason
 * this rule exists. An image-to-image model needs a source picture; a
 * lineup containing one produced a column that could only ever fail,
 * next to columns that drew something — and the picker offered twelve
 * of them.
 *
 * ⚠️ A MODEL DECLARING NO DIRECTION IS KEPT, and that is deliberate
 * rather than an oversight. The gateway publishes no capabilities at
 * all for models that demonstrably have them, so "says nothing" must
 * not mean "excluded" — lib/ai/image-models.js already substitutes
 * TEXT_TO_IMAGE in that case, and tabHasModel takes the same view so an
 * unlabelled model cannot vanish from every tab. Only a model that
 * names a direction and does NOT name text-to-image is dropped.
 */
function takesTextPrompt(model) {
  const caps = Array.isArray(model?.capabilities) ? model.capabilities : [];
  if (caps.includes(TEXT_TO_IMAGE)) return true;
  /* Declares some image direction, just not this one. */
  return !caps.includes(IMAGE_TO_IMAGE);
}

export function councilEligibleImageModels(catalog, planId) {
  return (catalog || []).filter((m) => isCouncilImageEligible(m, planId));
}

/** The image picker's display list — see councilListableModels(). */
export function councilListableImageModels(catalog, planId) {
  return (catalog || []).filter((m) => isCouncilImageEligible(m, planId, { ignorePlan: true }));
}

/**
 * A sensible starting lineup: up to `count` models from DIFFERENT
 * providers, in catalogue order, so the first Council a user runs
 * actually compares something.
 */
export function pickDefaultMembers(eligible, count = 3) {
  const picked = [];
  const providers = new Set();
  for (const m of eligible) {
    if (picked.length >= Math.min(count, COUNCIL_MAX_MEMBERS)) break;
    const provider = m.provider || m.id;
    if (providers.has(provider)) continue;
    providers.add(provider);
    picked.push(m.id);
  }
  // Fewer providers than seats: fill from whatever is left.
  for (const m of eligible) {
    if (picked.length >= Math.min(count, COUNCIL_MAX_MEMBERS)) break;
    if (!picked.includes(m.id)) picked.push(m.id);
  }
  return picked;
}

/**
 * The judge for a turn, or null for none.
 *
 * No choice (null/undefined) and an explicit NO_JUDGE both mean no judge
 * — the judge is opt-in. A chosen model that is no longer eligible (plan
 * change, model withdrawn) falls back to the suggested default, then the
 * first eligible model, so a reader who opted in keeps a judge.
 */
export function resolveJudge(eligible, preferred) {
  if (!preferred || preferred === NO_JUDGE) return null;
  const ids = new Set(eligible.map((m) => m.id));
  if (ids.has(preferred)) return preferred;
  if (ids.has(DEFAULT_JUDGE_MODEL)) return DEFAULT_JUDGE_MODEL;
  return eligible[0]?.id || null;
}
