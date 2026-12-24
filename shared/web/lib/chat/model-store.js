/**
 * Selected-model + catalog store (client only)
 * ------------------------------------------------------------------
 * Holds the currently selected model id AND the live model catalog
 * fetched from /api/models (which reads it from the gateway).
 *
 * Why a store instead of React state? The chat transport needs to read
 * the current model at *send time* (via `body: () => ({ model })`),
 * which lives outside the React tree. This store lets the transport
 * read the latest value while the UI still re-renders via
 * useSyncExternalStore.
 */

"use client";

import {
  readSelectedModel,
  setSelectedModelUser,
  writeSelectedModel,
} from "./selected-model-storage";

import { useSyncExternalStore } from "react";
import { STATIC_MODELS } from "@/lib/ai/registry";
import {
  AUTO_MODEL_ENTRY,
  AUTO_MODEL_ID,
  GATEWAY_AUTO_POOL_ID,
} from "@/lib/ai/auto-model-client";
import { clampOptions } from "@/lib/ai/generation-options";
import {
  FREE_TIER_MODEL_ID,
  isFreeTierViewer,
  isModelHidden,
  isModelLocked,
} from "@/lib/ai/model-access";
import { isHiddenByDirection } from "@/lib/ai/model-tabs";
import { isModeBlocked, warnPartialModeRollout } from "@/lib/ai/modes";
import { DEFAULT_PRIVACY, isPrivacyBlocked, normalisePrivacy } from "@/lib/ai/privacy";
import { DEFAULT_PLAN_ID } from "@/lib/billing/plans";
import { sessionMarker } from "@/lib/auth/cookies";

/**
 * Auto by default ON A PAID PLAN. It is a SYNTHETIC entry
 * (lib/ai/auto-model.js), not a gateway model — the concrete model is
 * chosen per message, server-side. DEFAULT_MODEL_ID stays the route's
 * own fallback for a request that names no model at all; it is not what
 * the composer starts on.
 *
 * A guest or Free-plan user starts on FREE_TIER_MODEL_ID instead, which
 * defaultModelId() decides. The initial value stays AUTO_MODEL_ID
 * because useSelectedModel's SERVER snapshot returns it: the two have to
 * agree at hydration. Guests are moved off it by the reconcile that the
 * catalogue load triggers, exactly as they always were.
 */
let currentModel = AUTO_MODEL_ID;
// The plan decides which models are reachable. Held here because
// reconcileSelection runs outside React (on catalog load) and must not
// land the user on something their plan locks.
let currentPlanId = DEFAULT_PLAN_ID;
/**
 * Is the plan above a FACT, or still DEFAULT_PLAN_ID's paid guess?
 *
 * ⚠️ A FAILED SUBSCRIPTION LOOKUP IS INDISTINGUISHABLE FROM A PRO
 * ACCOUNT BY PLAN ID ALONE. lib/chat/plan-store.js resolves BOTH an
 * error and a signed-out session to DEFAULT_PLAN_ID ("pro"), on purpose
 * — failing open beats locking someone out over a transient error. So
 * this cannot be inferred from the plan id, nor from "setPlan has been
 * called at least once": it is passed in from the plan store's own
 * `status`, the only value that knows the difference.
 *
 * Only free-tier visibility reads it (see isModelHidden). Every other
 * rule degrades harmlessly under the guess — a Free user wrongly taken
 * for Pro is offered MORE models — but hiding the one model they can
 * actually run degrades the wrong way.
 */
let planKnown = false;
/**
 * Sign-in state, which gates model access ahead of the plan — see
 * PRE_LOGIN_MODEL_ID in lib/ai/model-access.js.
 *
 * Starts FALSE, the safe direction: a guest never sees a locked model
 * offered for a moment before the truth arrives. A signed-in user gets
 * the correction on the same effect that loads their subscription, so
 * the window is one render.
 */
let currentSignedIn = false;
/**
 * Set by any deliberate selection, so restoring a default never
 * overrides a choice the user actually made.
 */
let pickedByUser = false;
/**
 * A model an OPENED CONVERSATION asked for, still waiting for the
 * catalogue to make it selectable.
 *
 * ⚠️ THIS EXISTS BECAUSE TWO LOADS RACE. Opening /chat/<id> fetches the
 * conversation from IndexedDB and the model list from /api/models
 * independently, and either can win. When the conversation wins, the id
 * it asks for is not in the catalogue yet, so reconcileSelection would
 * find it unusable and fall back — silently discarding the selection a
 * moment before the list that would have justified it arrives.
 *
 * Remembering the request lets the LATER reconcile honour it. Cleared
 * once applied, and by any deliberate choice, so it can never resurface
 * to override a sign-in or a plan change later in the session.
 */
let desiredModel = null;
/**
 * An id read back from storage, waiting for a catalogue to validate it.
 *
 * ⚠️ ONE SHOT, AND CHECKED AGAINST `usable` — see reconcileSelection.
 * Restoring by assigning currentModel directly would put the reader on
 * a model their plan may since have locked, or one the gateway has
 * dropped, and the failure would only appear at send time.
 */
let restoredModel = null;
// Generation options (aspect/count/duration) for the selected model.
// Re-derived whenever the model changes, because they belong to the
// model's kind — see lib/ai/generation-options.js.
let currentOptions = {};

// Server snapshots for useSyncExternalStore. These MUST be cached: the hook
// compares snapshots by identity, so a getServerSnapshot that builds a fresh
// object/array each call ("The result of getServerSnapshot should be cached
// to avoid an infinite loop"). Both values are constant per build.
// No Auto: the static fallback carries no pool, and withAuto would drop
// it anyway. Constant per build, which useSyncExternalStore requires.
const SERVER_CATALOG = STATIC_MODELS;
const SERVER_OPTIONS = {};

// The gateway's list, exactly as published. `catalog` is this plus Auto,
// and is rebuilt whenever either the list or the plan changes.
let liveModels = STATIC_MODELS;
// Starts as the static fallback so the pill never renders empty; replaced
// by the gateway's real list once the server-rendered catalogue lands
// (seedCatalog, fed by components/providers/catalog-bridge.jsx).
let catalog = SERVER_CATALOG;
// True only once a LIVE catalog has been adopted. The guard below used to
// test `catalog.length > 0`, which is always true because `catalog` starts
// as the static fallback — so a first fetch that failed was never retried
// and the user stayed stuck on a one-model picker until a hard reload.
let catalogIsLive = false;

/**
 * How the live catalogue load is going: "idle" | "loading" | "ready" |
 * "error".
 *
 * ⚠️ WITHOUT THIS THE UI CANNOT TELL "STILL LOADING" FROM "GONE". A
 * failed or empty /api/models used to be swallowed whole — the catch
 * kept the static fallback and said nothing — and STATIC_MODELS is ONE
 * chat model with no image models at all. So a gateway that could not
 * answer left Consensus showing "No models available." with no reason
 * and no way back, which is exactly how it was reported. The value is
 * what lets the picker say which of the three it is.
 */
let catalogStatus = "idle";

/**
 * The catalogue no longer comes from a browser request: app/layout.js
 * renders it into the page (lib/ai/catalog-for-request.js) and
 * CatalogBridge hands it to seedCatalog(). The only way to ask for a
 * different or fresher list is to re-render that layout — router.refresh(),
 * registered here by CatalogBridge. So /api/models never appears in the
 * Network tab; a refresh shows as the page's own `?_rsc=` request.
 */
let refreshCatalogPage = null;

/** The latest server answer, and the session cookie it was adopted under. */
let seeded = null;
let seededSession = null;

/** The session a refresh is already under way for, so callers don't stack refreshes. */
let refreshPendingFor;

/**
 * How long to wait before asking again after a degraded answer, per
 * failed attempt. Its LENGTH is the retry budget: two entries means three
 * answers in all, then the error stands.
 *
 * ⚠️ WITHOUT THIS A FAILED FIRST LOAD WAS FINAL, AND THAT WAS THE BUG.
 * A `degraded` answer — the gateway unreachable, or a key the backend has
 * not finished provisioning, which is the ordinary state for the first
 * seconds after a sign-in — left "The model list could not be loaded" up
 * with nothing ever asking again. These few refreshes are the manual
 * page reload users were doing, done for them.
 */
const CATALOG_RETRY_MS = [800, 2500];
let catalogRetryCount = 0;

/** Pending retry, so a newer answer can call it off. */
let catalogRetryTimer = null;

/** Stop a retry that is no longer wanted. */
function cancelCatalogRetry() {
  if (catalogRetryTimer === null) return;
  clearTimeout(catalogRetryTimer);
  catalogRetryTimer = null;
}

/**
 * Auto rides at the head of the catalog — but ONLY on a plan that can
 * reach the pool behind it.
 *
 * Prepending it here rather than special-casing the picker is what keeps
 * the rest of the app unchanged: selectedEntry(), the pill's label, the
 * tab filters, favourites and plan gating all look models up in this one
 * list, so Auto answers to each of them for free.
 *
 * ⚠️ HIDDEN, NOT LOCKED, when the pool is out of reach. `auto-model` is
 * PRO-tier, so on Free there is nothing for Auto to route conversation
 * to. Showing it greyed out would be consistent with other locked
 * models — but Auto is the DEFAULT, and a default that cannot run is
 * worse than no entry at all. Omitting it lets reconcileSelection fall
 * through to a model the user can actually use.
 */
function withAuto(models) {
  // Read the pool BEFORE dropping it — its tier is what decides whether
  // Auto is offered at all.
  const pool = models.find((m) => m.id === GATEWAY_AUTO_POOL_ID);
  const reachable =
    Boolean(pool) && pool.available !== false && !isModelLocked(pool, currentPlanId, { signedIn: currentSignedIn });
  /**
   * The pool never appears in its own right. "Auto" IS `auto-model`, so
   * listing both put two near-identical rows side by side — "Auto" above
   * "Auto Model" — with no way to tell what picking the second would do
   * differently. Selecting Auto is what reaches the pool; the raw entry
   * only added a second door to the same room.
   */
  const clean = models.filter(
    (m) => m?.id !== AUTO_MODEL_ID && m?.id !== GATEWAY_AUTO_POOL_ID,
  );
  return reachable ? [AUTO_MODEL_ENTRY, ...clean] : clean;
}

/**
 * The request mode the catalogue is narrowed to, or null for all of it.
 *
 * Held here beside the plan for the same reason: rebuildCatalog() runs
 * outside React and needs the current value, and both narrow the same
 * list in the same place.
 */
let currentMode = null;

/**
 * The privacy level the catalogue is gated by. Same residence and same
 * reason as currentMode above: read outside React, pushed in by
 * lib/chat/privacy-store.js so there is one value, not two.
 */
let currentPrivacy = DEFAULT_PRIVACY;

/** Re-derive the visible catalog after the list or the plan changes. */
function rebuildCatalog() {
  /**
   * ⚠️ THE MODE NO LONGER NARROWS THIS LIST, AND THAT IS THE WHOLE
   * DESIGN. It used to: forMode() ran here, the incompatible models
   * left the catalogue, and reconcileSelection then quietly moved the
   * user onto something else. So choosing Boost silently swapped your
   * model, and there was never a moment at which the UI could say why.
   *
   * Mode is now an ELIGIBILITY FLAG, tested per model by isModeBlocked
   * where availability and plan locks are tested — the picker greys the
   * row, the composer refuses the send and says which mode is at fault.
   * Nothing is removed, so nothing moves under the user.
   *
   * What remains here is the one narrowing that IS about existence:
   * free-tier models a paying viewer is never offered, and a direction
   * the product has switched off.
   *
   * ⚠️ isHiddenByDirection IS APPLIED HERE RATHER THAN IN THE PICKER, and
   * that is the point. Filtering the picker's own list would have left
   * the SELECTION behind: a reader who had already chosen a
   * video-to-video model would keep it, the pill would fail to find it in
   * the catalogue and read "Select model", and a send would still go to a
   * model no longer on offer. Removing it from the catalogue means
   * reconcileSelection() below moves them off it through the path it
   * already has for a withdrawn model — and the strip, the All tab,
   * search and Compare all read this same list.
   *
   * Note this is NOT the `available: false` route. That one DIMS a row
   * and badges it "Not available", deliberately — a reason beats an
   * absence — which is the opposite of what a hidden direction wants.
   */
  const narrowed = liveModels.filter(
    (m) =>
      !isModelHidden(m, currentPlanId, {
        signedIn: currentSignedIn,
        planKnown,
      }) && !isHiddenByDirection(m),
  );

  catalog = withAuto(narrowed);
}

const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

/** The full catalog entry for the current selection (or undefined). */
function selectedEntry() {
  return catalog.find((m) => m.id === currentModel);
}

/**
 * The model a viewer with no stored choice should land on.
 *
 * Auto for a paying subscriber; the free-tier model for a guest or a
 * Free plan, who have no auto pool to route through — `auto-model` is
 * itself PRO-tier, so withAuto() does not offer them Auto at all and a
 * default of "Auto" would be a default they cannot run.
 */
function defaultModelId() {
  return isFreeTierViewer(currentPlanId, { signedIn: currentSignedIn })
    ? FREE_TIER_MODEL_ID
    : AUTO_MODEL_ID;
}

/**
 * Keep the selection pointing at something the catalog can actually
 * serve. The live catalog replaces the static fallback after a fetch and
 * may not carry the previously selected id at all, which would otherwise
 * strand the picker on a model the gateway rejects.
 *
 * Prefers a chat model when falling back, so a fresh composer never
 * lands on a video model and silently turns the next message into a
 * generation request.
 */
function reconcileSelection() {
  /**
   * ⚠️ NOT WHILE THE CATALOGUE IS STILL THE STATIC FALLBACK. This is
   * the whole of the "GPT 3.5 Turbo, then Auto" flicker.
   *
   * setSignedIn() and setPlan() both call this, and both resolve BEFORE
   * /api/models answers. At that moment `catalog` is STATIC_MODELS —
   * ONE entry, gpt-3.5-turbo — and Auto is not in it, because withAuto
   * only offers Auto when the pool record is present and the static
   * list has no pool. So the default was absent, the current selection
   * ("auto") was absent, and the last line of this function dutifully
   * assigned the only thing left. The reader watched their model switch
   * to a model nobody chose and then switch back.
   *
   * It was not only cosmetic: gpt-3.5-turbo is not Boost-eligible, so
   * the lock alert fired on load and the composer refused to send —
   * which is the state the bug was reported from.
   *
   * Choosing from a one-model fallback is choosing from a list that is
   * not the reader's. Leave the selection alone; the load calls this
   * again the moment a real catalogue lands, which is the first point
   * at which "the default" exists to be chosen. A catalogue that FAILS
   * never sets the flag, so nothing is selected, the picker shows the
   * error with its retry, and the composer refuses — the same honest
   * outcome the no-catalog[0] note below argues for.
   */
  if (!catalogIsLive) return;

  // Auto needs no special case: it is only IN the catalog when the plan
  // can reach its pool, so a Free user simply falls through to a model
  // they can run.
  const usable = catalog.filter(
    (m) => m.available !== false && !isModelLocked(m, currentPlanId, { signedIn: currentSignedIn }),
  );

  /**
   * The choice from the reader's last visit, if it still stands.
   *
   * ⚠️ BEFORE THE DEFAULT BRANCH BELOW, WHICH RETURNS. That branch
   * re-derives the default whenever `pickedByUser` is false — which it
   * is on a fresh page — so a restore attempted after it would never
   * be reached.
   *
   * ⚠️ AND IT FALLS THROUGH RATHER THAN FORCING. An id that is no
   * longer `usable` (model withdrawn, plan changed, privacy narrowed)
   * is dropped here and the normal default logic runs underneath, so
   * the reader lands exactly where they would have with no saved
   * choice at all. Cleared either way: it is a restore, not a pin.
   */
  if (restoredModel) {
    const saved = restoredModel;
    restoredModel = null;
    if (usable.some((m) => m.id === saved)) {
      currentModel = saved;
      /* Treated as the reader's own pick, because it was — made in an
         earlier session. Without this the next reconcile would re-derive
         the default straight over the top of it. */
      pickedByUser = true;
      reconcileOptions();
      return;
    }
  }

  /**
   * Nothing the user chose is at stake, so re-derive rather than keep
   * what is already selected.
   *
   * This is what carries a visitor onto their default. Sign-in and the
   * plan are both known before the catalogue arrives, so at that moment
   * the default does not EXIST yet — Auto is not in the list until the
   * pool record lands, and the free-tier model is not either — and
   * reconcile can only leave them on the pre-login fallback.
   * Re-deriving means the LATER reconcile, the one the catalogue
   * triggers, still moves them onto the default instead of keeping a
   * fallback that is merely "usable".
   *
   * Which default that is depends on the tier, so it is asked for fresh
   * here rather than captured: a Free user is briefly treated as paid
   * (see planKnown) and this runs again when their plan corrects it.
   */
  if (!pickedByUser) {
    const preferred = usable.find((m) => m.id === defaultModelId());
    if (preferred) {
      currentModel = preferred.id;
      return;
    }
  }

  // A conversation asked for this and the catalogue can now serve it.
  if (desiredModel && usable.some((m) => m.id === desiredModel)) {
    currentModel = desiredModel;
    desiredModel = null;
    return;
  }

  if (usable.some((m) => m.id === currentModel)) return;
  const chat = usable.find((m) => m.kind === "chat");
  /**
   * ⚠️ NO `catalog[0]` FALLBACK. It used to end `|| catalog[0]`, which
   * reaches PAST the usable filter — so when nothing was usable (a guest
   * whose allowlist matches nothing in a degraded catalogue) it
   * deliberately selected a model the user is not allowed to call. The
   * send then failed at our own route with `Unknown model "…"`, naming a
   * model the user never chose.
   *
   * Selecting NOTHING is the honest outcome: the pill reads "Select
   * model", the composer refuses to send, and the picker shows why the
   * catalogue is empty with a retry. An empty id can no longer reach the
   * route, where it would have become DEFAULT_MODEL_ID — the same
   * `gpt-3.5-turbo` by another door.
   */
  currentModel = (chat || usable[0])?.id || "";
}

/**
 * Clamp option values to what the SELECTED model actually accepts.
 *
 * Durations differ per provider (Sora 4/8/12, Runway 5/10), so switching
 * models can leave `seconds` on a value the new provider rejects with a
 * hard error. Keep any value that is still valid; otherwise fall back to
 * that option's first choice.
 */
function reconcileOptions() {
  /* The rule itself lives in lib/ai/generation-options.js so that the
     blocked-generation retry, which also moves options between models,
     cannot drift from what the picker does. */
  currentOptions = clampOptions(selectedEntry(), currentOptions);
}

/**
 * First model of `kind` this user can actually run, or undefined.
 *
 * ⚠️ IT ASKS ABOUT THE MODE TOO. This is what the "Generate image"
 * action on an answer picks with, and it picks WITHOUT showing the
 * user a list — so a blocked model chosen here would fail at the
 * composer with nothing on screen that the reader chose.
 */
function servableOfKind(kind) {
  return catalog.find(
    (m) =>
      m.kind === kind &&
      m.available !== false &&
      !isModelLocked(m, currentPlanId, { signedIn: currentSignedIn }) &&
      !isModeBlocked(m, currentMode) &&
      /* A quick action picks WITHOUT showing a list, so a privacy
         filter it ignored would be a send the reader never agreed to.
         Returns undefined when the level leaves nothing of this kind —
         the same outcome the mode rule above already has. */
      !isPrivacyBlocked(m, currentPrivacy),
  );
}

export const modelStore = {
  get: () => currentModel,

  /**
   * Point the store at an account and queue that account's saved model.
   *
   * ⚠️ QUEUED, NOT APPLIED. The catalogue may not have arrived yet, and
   * a model is only restorable once there is a list to check it against
   * — reconcileSelection does that. Called from UserInfoFetcher, which
   * is where recent-models' namespace is set too, so the two cannot
   * disagree about who is signed in.
   */
  setUser: (userKey) => {
    setSelectedModelUser(userKey);
    const saved = readSelectedModel();
    if (!saved || saved === currentModel) return;
    restoredModel = saved;
    reconcileSelection();
    emit();
  },
  set: (id) => {
    // Clears first: a deliberate pick outranks a conversation's request
    // even when it happens to select the same model.
    desiredModel = null;
    if (id === currentModel) return;
    currentModel = id;
    pickedByUser = true;
    /* Remembered for the next visit — see selected-model-storage.js. */
    writeSelectedModel(id);
    // Rebuilds the option set around the new model: keys its kind does
    // not have fall away (an image model has no `seconds`) while a value
    // the new model still accepts is kept, so switching between two
    // video models does not silently reset the aspect ratio.
    reconcileOptions();
    emit();
  },
  /**
   * Select the first servable model of a kind. Backs the home "Generate"
   * quick action, which asks for an image model by way of ?kind=image
   * rather than naming a specific id the gateway may not carry.
   *
   * @param {string} kind - "chat" | "image" | "video"
   * @returns {boolean} whether a model of that kind was found
   */
  /**
   * Sign-in changes WHICH models exist for this browser, so it rebuilds
   * the catalogue exactly as a plan change does.
   */
  setSignedIn: (signedIn) => {
    const next = Boolean(signedIn);
    if (next === currentSignedIn) return;
    currentSignedIn = next;
    rebuildCatalog();
    // Restoring the default on sign-in is reconcileSelection's job — it
    // runs again when the catalogue lands, which is the first moment
    // Auto actually exists to select.
    reconcileSelection();
    reconcileOptions();
    emit();
  },
  /**
   * Re-apply guest/plan locks without flipping sign-in (e.g. after the
   * guest allowlist arrives from /proxyllm/guest-session).
   */
  refreshAccess: () => {
    rebuildCatalog();
    reconcileSelection();
    reconcileOptions();
    emit();
  },
  /**
   * @param {string} planId
   * @param {{known?: boolean}} [opts] - whether `planId` came from the
   *   subscription API rather than DEFAULT_PLAN_ID's guess; see
   *   planKnown above. DEFAULTS TO FALSE, the direction that keeps a
   *   free-tier model on screen, so a caller that omits it cannot hide a
   *   model from the user who has nothing else to run.
   */
  setPlan: (planId, { known = false } = {}) => {
    const nextKnown = Boolean(known);
    /**
     * ⚠️ `known` IS PART OF THE IDENTITY CHECK, NOT JUST THE PLAN. A
     * real Pro subscriber's plan arrives as the id the store ALREADY
     * holds — DEFAULT_PLAN_ID is "pro" — so comparing plan ids alone
     * returned early before planKnown could flip, and the free-tier
     * model stayed listed to a paying user for the whole session. The
     * transition that matters here is often a change of CONFIDENCE, not
     * of plan.
     */
    if (planId === currentPlanId && nextKnown === planKnown) return;
    currentPlanId = planId;
    planKnown = nextKnown;
    // Rebuild FIRST: the plan decides whether Auto is in the catalog at
    // all, and reconcileSelection reads that catalog.
    rebuildCatalog();
    // A downgrade can lock the model on screen; reconcile moves off it
    // rather than leaving a selection the picker shows as unavailable.
    reconcileSelection();
    reconcileOptions();
    emit();
  },
  selectKind: (kind) => {
    const match = servableOfKind(kind);
    if (!match) return false;
    modelStore.set(match.id);
    return true;
  },
  /**
   * The model `selectKind` WOULD choose, returned without choosing it.
   *
   * ⚠️ THE POINT IS THE ABSENCE OF A SIDE EFFECT. Generating a picture
   * from an answer needs a model of that kind for ONE request; selecting
   * it moved the composer's picker too, so a reader who asked for an
   * image found their chat model silently replaced and every later
   * message going to an image model. The request can carry the model
   * instead — see runConfig in components/chat/response-media-actions.jsx.
   *
   * @param {"chat"|"image"|"video"} kind
   * @returns {object|null} the catalog entry, or null when the plan has none
   */
  pickKind: (kind) => servableOfKind(kind) || null,
  /**
   * Select one model by id, if this reader can run it. Backs /chat/<id>
   * links (the /models/<slug> pages' "Try it" buttons; lib/chat/use-model-route.js).
   *
   * Same rule as selectKind: available, not locked by the plan, not
   * blocked by the mode or the privacy level. A model the reader cannot
   * run is NOT forced: the picker stays where it was and shows the lock.
   *
   * @param {string} id
   * @returns {"selected"|"pending"|"unavailable"} pending: the live
   *   catalogue has not arrived yet, so it cannot be decided
   */
  selectModel: (id) => {
    const m = catalog.find((x) => x.id === id);
    if (
      m &&
      m.available !== false &&
      !isModelLocked(m, currentPlanId, { signedIn: currentSignedIn }) &&
      !isModeBlocked(m, currentMode) &&
      !isPrivacyBlocked(m, currentPrivacy)
    ) {
      modelStore.set(id);
      return "selected";
    }
    return catalogIsLive ? "unavailable" : "pending";
  },
  /**
   * Whether this user could generate media of `kind` right now — the
   * same question selectKind answers, without selecting anything.
   *
   * Exists so callers that need to DECIDE (the response action bar hides
   * its Image button when no image model is servable) do not have to
   * restate the availability-and-plan rule and drift from it.
   *
   * @param {string} kind - "chat" | "image" | "video"
   */
  hasKind: (kind) => Boolean(servableOfKind(kind)),
  /**
   * Back to a fresh composer: the default text model.
   *
   * Starting a new chat has to do this explicitly because the store is a
   * module singleton — without it a new chat inherits whatever the last
   * action left behind, most visibly staying on an image model after the
   * "Generate" quick action.
   *
   * Goes through reconcile rather than assigning blindly, so a catalog
   * that no longer carries the default model still lands on a usable one.
   */
  reset: () => {
    desiredModel = null;
    currentModel = defaultModelId();
    pickedByUser = false;
    reconcileSelection();
    reconcileOptions();
    emit();
  },
  /**
   * Select the model an OPENED CONVERSATION last answered with.
   *
   * Distinct from `set` because the source is different: `set` is the
   * user choosing, this is history being honoured. Both mark the
   * selection as deliberate — reconcileSelection must not treat a
   * restored model as a default it may re-derive — but only this one
   * survives the catalogue arriving late.
   *
   * A null id means the conversation has nothing to say about a model
   * (no assistant turn yet), and the current selection is left alone.
   *
   * @param {string|null} id
   */
  restore: (id) => {
    if (!id) return;
    pickedByUser = true;
    const usable = catalog.some(
      (m) =>
        m.id === id &&
        m.available !== false &&
        !isModelLocked(m, currentPlanId, { signedIn: currentSignedIn }),
    );
    // Not servable YET is the normal case on a cold load; remember it and
    // let the catalogue's own reconcile apply it.
    desiredModel = usable ? null : id;
    if (usable) currentModel = id;
    reconcileOptions();
    emit();
  },
  getOptions: () => currentOptions,
  setOption: (key, value) => {
    if (currentOptions[key] === value) return;
    currentOptions = { ...currentOptions, [key]: value };
    emit();
  },
  getCatalog: () => catalog,

  /** The mode the catalogue is currently narrowed to, or null. */
  getMode: () => currentMode,

  /** The privacy level the catalogue is currently gated by. */
  getPrivacy: () => currentPrivacy,

  /**
   * Gate the catalogue by a privacy level.
   *
   * ⚠️ NO reconcileSelection(), for exactly the reason setMode() gives
   * below: the selection stays where the reader put it and the composer
   * says the filter will not allow it. Moving them to another model
   * silently would be worse here than for the mode — the whole point of
   * the control is that the reader chooses what their prompt touches.
   */
  setPrivacy(next) {
    const value = normalisePrivacy(next);
    if (value === currentPrivacy) return;
    currentPrivacy = value;
    emit();
  },

  /**
   * Narrow the catalogue to a request mode (or null for all).
   *
   * Reconciles afterwards for the same reason setPlan() does: the
   * current selection may not survive the new list, and leaving the
   * picker pointing at a model the mode cannot serve is how you get a
   * send that fails for a reason nothing on screen explains.
   */
  setMode(next) {
    if (next === currentMode) return;
    currentMode = next || null;
    /**
     * ⚠️ NO reconcileSelection() HERE, DELIBERATELY. It used to run,
     * and that is precisely the behaviour being removed: the mode
     * narrowed the catalogue, the selected model fell out of it, and
     * reconcile moved the user to a different model without a word.
     * The selection now STAYS where the user put it, and the composer
     * says it cannot be sent in this mode — which is the only way the
     * user learns the mode and the model disagree.
     *
     * Nothing is rebuilt either: the catalogue no longer depends on the
     * mode. Subscribers still re-render, because eligibility is read
     * per model and every reader of it is subscribed here.
     */
    emit();
  },
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** The session cookie the catalogue's scope is decided by (server and client alike). */
function currentSession() {
  return sessionMarker() || null;
}

/**
 * CatalogBridge registers router.refresh() here; it is the store's only
 * way to get a new catalogue.
 * @param {(() => void) | null} fn
 * @returns {() => void} unregister
 */
export function setCatalogRefresher(fn) {
  refreshCatalogPage = fn;
  return () => {
    if (refreshCatalogPage === fn) refreshCatalogPage = null;
  };
}

/** Re-render the layout for the current session, once per session change. */
function requestCatalogRefresh() {
  const session = currentSession();
  if (refreshPendingFor === session || !refreshCatalogPage) return;
  refreshPendingFor = session;
  refreshCatalogPage();
}

/**
 * Make sure the catalogue on screen belongs to the current session.
 *
 * The server rendered it for the session cookie of that request. A
 * sign-in, sign-out or account switch without a page load changes the
 * cookie, and with it the list the reader should see (a signed-in
 * reader's catalogue is fetched with their own gateway key), so it is
 * re-rendered. Otherwise there is nothing to do: the list streams in on
 * its own, and until it does the status says "loading".
 *
 * Called by the session provider and the picker whenever the session or
 * its gateway key changes; it takes no credential.
 */
export function loadCatalog() {
  if (typeof window === "undefined") return;
  if (seeded) {
    if (currentSession() !== seededSession) requestCatalogRefresh();
    return;
  }
  if (catalogStatus === "idle") {
    catalogStatus = "loading";
    emit();
  }
}

/**
 * Adopt the catalogue the server rendered into the page (CatalogBridge).
 *
 * ⚠️ AN EMPTY LIST IS A FAILURE, NOT A CATALOGUE, AND SO IS A DEGRADED
 * ONE. lib/ai/catalog.js substitutes STATIC_MODELS when the gateway is
 * unreachable, so that answer is a perfectly valid-looking one-model
 * list; `degraded` is the only thing that tells them apart. Adopting it
 * is what once put a guest on `gpt-3.5-turbo` and had the send rejected
 * by our own route as an unknown model.
 *
 * @param {{models: object[], degraded?: boolean} | null} data null = app locked down
 */
export function seedCatalog(data) {
  if (typeof window === "undefined" || !data) return;
  seeded = data;
  seededSession = currentSession();
  refreshPendingFor = undefined;
  cancelCatalogRetry();

  const models = data.models;
  if (!Array.isArray(models) || models.length === 0 || data.degraded) {
    failCatalogLoad();
    return;
  }

  catalogRetryCount = 0;
  liveModels = models;
  // Says so, once, if the backend has labelled only part of the
  // catalogue — otherwise a stalled rollout is indistinguishable
  // from a finished one. See lib/ai/modes.js.
  warnPartialModeRollout(models);
  rebuildCatalog();
  catalogIsLive = true;
  catalogStatus = "ready";
  // Keep the selection servable, then clamp options to the resolved
  // model's own limits.
  reconcileSelection();
  reconcileOptions();
  emit();
}

/**
 * An answer that did not produce a catalogue.
 *
 * ⚠️ IT STAYS "loading" WHILE THERE IS BUDGET LEFT, rather than
 * flipping to "error" and back. The status drives the composer notice
 * and the picker's empty state, so announcing a failure we are about to
 * retry would blink the message on and off. The error is told once,
 * when the attempts are genuinely spent.
 */
function failCatalogLoad() {
  const delay = CATALOG_RETRY_MS[catalogRetryCount];

  if (delay === undefined) {
    catalogStatus = "error";
    emit();
    return;
  }

  catalogRetryCount += 1;
  catalogStatus = "loading";
  emit();
  catalogRetryTimer = setTimeout(() => {
    catalogRetryTimer = null;
    refreshPendingFor = undefined;
    requestCatalogRefresh();
  }, delay);
}

/**
 * Try the catalogue again (the Retry buttons): a fresh budget and a
 * fresh render of the layout.
 */
export function reloadCatalog() {
  if (typeof window === "undefined") return;
  cancelCatalogRetry();
  catalogRetryCount = 0;
  catalogStatus = "loading";
  emit();
  refreshPendingFor = undefined;
  requestCatalogRefresh();
}

/** React hook: [selectedModelId, setSelectedModelId] */
export function useSelectedModel() {
  const selected = useSyncExternalStore(
    modelStore.subscribe,
    modelStore.get,
    () => AUTO_MODEL_ID, // server snapshot
  );
  return [selected, modelStore.set];
}

/**
 * React hook: how the catalogue load is going.
 *
 * "ready" is also the honest answer for a catalogue that loaded and
 * simply has nothing matching a filter — the caller distinguishes that
 * by looking at the list it was given.
 */
export function useCatalogStatus() {
  return useSyncExternalStore(
    modelStore.subscribe,
    () => catalogStatus,
    () => "idle",
  );
}

/** React hook: the live model catalog. */
export function useModelCatalog() {
  return useSyncExternalStore(
    modelStore.subscribe,
    modelStore.getCatalog,
    () => SERVER_CATALOG, // server snapshot (cached — see above)
  );
}

/** React hook: current generation option values ({ key: value }). */
export function useGenerationOptions() {
  return useSyncExternalStore(
    modelStore.subscribe,
    modelStore.getOptions,
    () => SERVER_OPTIONS, // server snapshot (cached — see above)
  );
}

/** React hook: the full entry for the selected model (or undefined). */
export function useSelectedModelEntry() {
  const [selected] = useSelectedModel();
  const models = useModelCatalog();
  return models.find((m) => m.id === selected);
}

/** React hook: the active request mode, or null. */
export function useCatalogMode() {
  return useSyncExternalStore(
    modelStore.subscribe,
    modelStore.getMode,
    () => null, // server snapshot — constant per build
  );
}

/**
 * React hook: the privacy level the catalogue is gated by.
 *
 * ⚠️ READ FROM THE MODEL STORE, NOT THE PRIVACY STORE, for the same
 * reason useCatalogMode does: the level is pushed here on every change
 * and this store emits for it, so the value is the same one and
 * arrives in the same render as the catalogue it gates.
 */
export function useCatalogPrivacy() {
  return useSyncExternalStore(
    modelStore.subscribe,
    modelStore.getPrivacy,
    () => DEFAULT_PRIVACY, // server snapshot — constant per build
  );
}

/**
 * React hook: the selected model when the active mode cannot serve it,
 * otherwise null.
 *
 * ⚠️ READ FROM THE MODEL STORE, NOT THE MODE STORE. mode-store.js
 * imports this module, so importing it back would close a cycle; the
 * mode is pushed here on every change (syncCatalog) and this store
 * emits for it, so the value is the same one and arrives at the same
 * time.
 *
 * Both the composer notice and the Send button read this, so there is
 * ONE answer to "is this send blocked" rather than two that can drift —
 * a disabled button with no explanation, or an explanation beside a
 * button that still sends.
 */
export function useModeConflict() {
  const entry = useSelectedModelEntry();
  const mode = useCatalogMode();
  return isModeBlocked(entry, mode) ? entry : null;
}

/**
 * The same question, for code that runs OUTSIDE React — the composer's
 * submit and keydown guards, which fire from DOM listeners.
 */
export function selectedModeConflict() {
  const entry = catalog.find((m) => m.id === currentModel);
  return isModeBlocked(entry, currentMode) ? entry : null;
}

/**
 * React hook: the selected model when the PRIVACY FILTER excludes it.
 *
 * Deliberately separate from useModeConflict rather than folded into
 * it: the composer has to name which control is at fault, and "your
 * model is not available" with two sliders on screen tells the reader
 * nothing about which one to move.
 */
export function usePrivacyConflict() {
  const entry = useSelectedModelEntry();
  const level = useCatalogPrivacy();
  return isPrivacyBlocked(entry, level) ? entry : null;
}

/** The same question, for code that runs OUTSIDE React. */
export function selectedPrivacyConflict() {
  const entry = catalog.find((m) => m.id === currentModel);
  return isPrivacyBlocked(entry, currentPrivacy) ? entry : null;
}
