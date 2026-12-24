/**
 * Model-picker tabs
 * ------------------------------------------------------------------
 * The model dropdown groups models by tab. Client-safe (no icons — the
 * selector maps icons itself).
 *
 * `kind`        — a real tab backed by catalog models of that kind.
 * `placeholder` — a "coming soon" tab that renders no model list yet.
 * `offers`      — the models on promo (lib/billing/model-promo.js); see
 *                 the Offers row in MODEL_TABS.
 *
 * ⚠️ TABS ARE THE DIRECTION NOW, NOT THE MEDIA KIND. Each generation
 * direction has its own tab and the in-tab dropdown is gone. This
 * reverses what this file used to say, and the reason it said it still
 * applies: eight tabs do not fit on one line. Measured at the time of
 * the change — the strip is 482px, 586px once the dropdown's 96px is
 * reclaimed, and the eight labels need 678px. The strip therefore
 * WRAPS (see the picker) instead of scrolling, which is what keeps the
 * last tab from being the clipped one it was the first time this was
 * tried.
 *
 * ⚠️ THE DROPDOWN IS GONE FROM THE STRIP, NOT FROM THE CODEBASE.
 * Consensus mounts this same panel with `tabs={[]}` and opens it on a
 * KIND (`initialTabId="image"`), so the kind tabs below still exist and
 * still carry the catalogue-derived dropdown. Deleting them outright
 * made getTab() fall back to Text, which filtered Consensus's image
 * picker down to chat models and emptied it.
 */

import {
  IMAGE_TO_IMAGE,
  IMAGE_TO_VIDEO,
  TEXT_TO_IMAGE,
  TEXT_TO_VIDEO,
  VIDEO_TO_VIDEO,
} from "./capabilities";
import { msg } from "@/lib/i18n/msg";
import { modelPromo } from "@/lib/billing/model-promo";

/**
 * ⚠️ AUDIO IS ONE TAB OVER TWO KINDS, WHICH IS WHY `kinds` EXISTS.
 * Every other tab maps to exactly one kind, and `kind` stayed a string
 * for all of them. The gateway serves audio as two separate modes —
 * `audio_speech` (text in, audio out) and `audio_transcription` (audio
 * in, text out) — because they are different endpoints taking different
 * parameters, and lib/ai/registry.js deliberately does not collapse
 * them. A reader looking for "the audio models" does not care about
 * that split, so the TAB spans both while the kinds stay apart.
 *
 * `kind` and `kinds` are both honoured everywhere (see tabKinds), so no
 * existing tab had to change shape to add this one.
 */
/**
 * Video-to-video: SWITCHED OFF while the backend is unfinished
 * (2026-11-20, at the product team's request). Flip to `true` to put it
 * back — no deploy of anything else is needed, and the catalogue keeps
 * serving the models either way.
 *
 * ⚠️ DO NOT DELETE THE TAB ROW TO HIDE IT. The row is not only the strip
 * button: stripDirectionsOfKind() derives the set of KNOWN video
 * directions from MODEL_TABS, and tabHasModel() uses that set for its
 * "a model declaring no known direction of its kind appears on every
 * direction tab of its kind" net (see below). Remove the row and a
 * video-to-video model reads as UNDIRECTED, so it would appear on
 * Text-Video AND Image-Video — the two tabs this change had to leave
 * untouched. `hidden` takes it out of the strip and leaves the direction
 * known.
 *
 * ⚠️ IT SWITCHES OFF TWO THINGS, which is why it lives here and not in
 * the picker: the TAB (`hidden` below) and the MODELS
 * (isHiddenByDirection below, applied once in lib/chat/model-store.js so
 * the strip, the All tab, search, the pill's label and Compare cannot
 * disagree about what exists).
 *
 * Same convention as VOICE_CHAT_ENABLED and ONCHAIN_BTC_ENABLED.
 */
export const VIDEO_TO_VIDEO_ENABLED = false;

/**
 * Audio: SWITCHED OFF while the backend is unfinished (2026-11-21, at
 * the product team's request). Flip to `true` to put the tab back.
 *
 * ⚠️ DO NOT DELETE THE TAB ROW TO HIDE IT — FOR A DIFFERENT REASON THAN
 * VIDEO-VIDEO ABOVE. This row carries no `capability`, so the direction
 * set is not at stake; what is, is `audioOffered` in
 * components/chat/model-selector.jsx, which asks the `tabs` PROP
 * whether any tab covers an audio kind and uses the answer to decide
 * `sendable`:
 *
 *     const sendable = audioOffered ? catalog : catalog.filter(…)
 *
 * With `hidden` the row is still in `tabs`, so that stays true and the
 * audio models remain in All and in search — only the strip loses the
 * button, which is what was asked for. Delete the row and audioOffered
 * flips false, silently removing every audio model from All and search
 * as well.
 *
 * ⚠️ AND THE MODELS ARE DELIBERATELY NOT HIDDEN, unlike video-to-video.
 * Transcription genuinely works in Classic Chat — the composer's audio
 * input panel is driven by the SELECTED MODEL's kind (lib/ai/audio-inputs.js),
 * not by this tab — so removing the models would switch off a working
 * feature rather than hide an unfinished one. Audio is unbrowsable
 * here, not unreachable.
 *
 * Same convention as VOICE_CHAT_ENABLED and ONCHAIN_BTC_ENABLED.
 */
export const AUDIO_TAB_ENABLED = false;

export const MODEL_TABS = [
  { id: "favourite", label: "Favourite", favourite: true },
  { id: "all", label: "All", all: true },
  /*
    The models on promo (user, 2026-12-22): whatever modelPromo() answers
    for, so there is no second list. Not kind-backed, like All. With the
    promo switched off it holds nothing, and the picker leaves it out of
    the strip whenever it would be empty (ModelPickerPanel's
    offersOffered). tabForModel never opens on it by itself.
  */
  { id: "offers", label: "Offers", offers: true },
  { id: "text", label: "Text", kind: "chat" },
  { id: "text-image", label: "Text-Image", kind: "image", capability: TEXT_TO_IMAGE },
  { id: "image-image", label: "Image-Image", kind: "image", capability: IMAGE_TO_IMAGE },
  { id: "text-video", label: "Text-Video", kind: "video", capability: TEXT_TO_VIDEO },
  { id: "image-video", label: "Image-Video", kind: "video", capability: IMAGE_TO_VIDEO },
  {
    id: "video-video",
    label: "Video-Video",
    kind: "video",
    capability: VIDEO_TO_VIDEO,
    // See VIDEO_TO_VIDEO_ENABLED. Hidden from the strip, still a known
    // direction — getTab() and stripDirectionsOfKind() both still see it.
    hidden: !VIDEO_TO_VIDEO_ENABLED,
  },
  {
    id: "audio",
    label: "Audio",
    kinds: ["audio_transcription", "audio_speech"],
    // See AUDIO_TAB_ENABLED. Hidden from the strip; still in `tabs`, so
    // audioOffered stays true and audio models keep their place in All
    // and in search.
    hidden: !AUDIO_TAB_ENABLED,
  },
];

/**
 * Kind-level tabs that are addressable by id but are NOT in the strip.
 *
 * ⚠️ CONSENSUS DEPENDS ON THESE EXISTING. It renders the picker with
 * `tabs={[]}` — no strip at all — and opens it on `"image"` or
 * `"text"`, letting the catalogue-derived dropdown do the narrowing.
 * With the kind tabs removed, getTab("image") fell through to its Text
 * default and Consensus's image picker listed chat models, i.e.
 * nothing. They pin no `capability`, so they still match every model of
 * their kind and still get a dropdown from filtersForTab.
 */
const KIND_TABS = [
  { id: "image", label: "Image", kind: "image" },
  { id: "video", label: "Video", kind: "video" },
];

/**
 * The directions the strip offers for one kind, taken FROM THE TABS
 * THEMSELVES so there is no second list to fall out of step with.
 */
function stripDirectionsOfKind(kind) {
  return MODEL_TABS.filter((t) => t.capability && t.kind === kind).map((t) => t.capability);
}

/**
 * Every kind a tab covers — one for most tabs, two for Audio, none for
 * "All" and "Favourite", which are not kind-backed at all.
 *
 * @param {{kind?: string, kinds?: string[]}|null|undefined} tab
 * @returns {string[]}
 */
export function tabKinds(tab) {
  if (Array.isArray(tab?.kinds)) return tab.kinds;
  return tab?.kind ? [tab.kind] : [];
}

/**
 * Does this model belong on this tab?
 *
 * Kind first, then direction. A tab with no `capability` (Text, Audio,
 * and the Consensus-only kind tabs) takes the whole kind, as before.
 *
 * ⚠️ A MODEL WITH NO DIRECTION AT ALL APPEARS ON EVERY DIRECTION TAB OF
 * ITS KIND, SO THAT IT CANNOT VANISH. Tabs are directions now, so a
 * model carrying none would belong to no tab and disappear from every
 * media tab — findable only by search or under "All".
 *
 * In practice this rarely fires, and the honest reason is that the
 * problem is already solved upstream: lib/ai/image-models.js and
 * lib/ai/video-models.js substitute a curated default (TEXT_TO_IMAGE,
 * TEXT_TO_VIDEO) whenever the gateway publishes nothing, so an
 * unlabelled model reaches the picker already labelled — and lands on
 * Text-Image or Text-Video rather than on all of them. This stays as
 * the net under that: it costs two lines, and it is what keeps a future
 * kind with no curated default from silently losing its models.
 *
 * The test is "declares NO direction of this kind", not "declares no
 * capabilities" — a model that names one direction is taken at its word
 * and stays off the others.
 */
export function tabHasModel(tab, model) {
  // Offers is the promo list, across kinds (see its row in MODEL_TABS).
  if (tab?.offers) return modelPromo(model) != null;
  if (!tabKinds(tab).includes(model?.kind)) return false;
  if (!tab?.capability) return true;

  const caps = Array.isArray(model?.capabilities) ? model.capabilities : [];
  if (caps.includes(tab.capability)) return true;
  return !stripDirectionsOfKind(tab.kind).some((id) => caps.includes(id));
}

/**
 * Should this model be left OUT of the catalogue entirely, because the
 * only thing it does is a direction that is switched off?
 *
 * ⚠️ "ONLY", AND THAT IS THE WHOLE PRECISION OF IT. A model carrying
 * both TEXT_TO_VIDEO and VIDEO_TO_VIDEO still does a direction that
 * works, and still belongs on Text-Video; hiding it would empty a tab
 * this change must not touch. Note this is NOT the existing
 * `requiresVideo` flag from lib/ai/video-models.js, which is also true
 * for an image-to-video + video-to-video model that has to stay.
 *
 * ⚠️ A MODEL THAT DECLARES NOTHING IS NOT HIDDEN. It names no direction
 * at all, so it is not a video-to-video model — it is an unlabelled one,
 * and tabHasModel's net above is what places it. Hiding it here would
 * delete a model on the strength of a guess.
 *
 * The sibling directions are read from MODEL_TABS rather than listed, so
 * a fourth video direction added tomorrow is accounted for by existing.
 *
 * @param {{kind?: string, capabilities?: string[]}} model
 * @returns {boolean}
 */
export function isHiddenByDirection(model) {
  if (VIDEO_TO_VIDEO_ENABLED) return false;
  if (model?.kind !== "video") return false;

  const caps = Array.isArray(model?.capabilities) ? model.capabilities : [];
  if (!caps.includes(VIDEO_TO_VIDEO)) return false;

  return !stripDirectionsOfKind("video")
    .filter((id) => id !== VIDEO_TO_VIDEO)
    .some((id) => caps.includes(id));
}

/** The filter every list starts on — hides nothing. */
export const DEFAULT_CAPABILITY_FILTER = "all";

/** What the "everything" row is called, per kind. */
const ALL_LABEL_MSGS = {
  image: msg("chat:picker.filters.allImages", "All images"),
  video: msg("chat:picker.filters.allVideos", "All videos"),
};
const ALL_FALLBACK_MSG = msg("chat:picker.filters.all", "All");
const ALL_LABEL = { image: ALL_LABEL_MSGS.image.defaultValue, video: ALL_LABEL_MSGS.video.defaultValue };

/**
 * Wording for the directions we already know about.
 *
 * ⚠️ THE WORDING IS HERE; THE SET IS NOT. This table only decides how an
 * id READS. Which ids exist is answered by the catalogue, so a direction
 * the gateway adds tomorrow still appears — it simply gets its label
 * from labelFor() below instead of from this table.
 */
const DIRECTION_LABEL_MSGS = {
  [TEXT_TO_IMAGE]: msg("chat:picker.filters.textToImage", "Text to Image"),
  [IMAGE_TO_IMAGE]: msg("chat:picker.filters.imageToImage", "Image to Image"),
  [TEXT_TO_VIDEO]: msg("chat:picker.filters.textToVideo", "Text to Video"),
  [IMAGE_TO_VIDEO]: msg("chat:picker.filters.imageToVideo", "Image to Video"),
  [VIDEO_TO_VIDEO]: msg("chat:picker.filters.videoToVideo", "Video to Video"),
};
const DIRECTION_LABELS = Object.fromEntries(
  Object.entries(DIRECTION_LABEL_MSGS).map(([id, m]) => [id, m.defaultValue]),
);

/* Tab labels for DISPLAY, keyed by tab id. MODEL_TABS keeps its plain
   English `label` (tests and lookups read it); render with
   tm(t, tabLabelMsg(tab)). */
const TAB_LABEL_MSGS = {
  favourite: msg("chat:picker.tabs.favourite", "Favourite"),
  all: msg("chat:picker.tabs.all", "All"),
  offers: msg("chat:picker.tabs.offers", "Offers"),
  text: msg("chat:picker.tabs.text", "Text"),
  "text-image": msg("chat:picker.tabs.textImage", "Text-Image"),
  "image-image": msg("chat:picker.tabs.imageImage", "Image-Image"),
  "text-video": msg("chat:picker.tabs.textVideo", "Text-Video"),
  "image-video": msg("chat:picker.tabs.imageVideo", "Image-Video"),
  "video-video": msg("chat:picker.tabs.videoVideo", "Video-Video"),
  audio: msg("chat:picker.tabs.audio", "Audio"),
  image: msg("chat:picker.tabs.image", "Image"),
  video: msg("chat:picker.tabs.video", "Video"),
};

/** A tab's label for display: a msg() descriptor, or its plain label. */
export function tabLabelMsg(tab) {
  return (tab && TAB_LABEL_MSGS[tab.id]) || tab?.label || "";
}

/**
 * A capability-filter row's label for display (directionsForKind's
 * rows): a msg() descriptor when we have words for it, otherwise the
 * row's own label.
 */
export function filterLabelMsg(filter, kind) {
  if (!filter) return "";
  if (filter.id === DEFAULT_CAPABILITY_FILTER) return ALL_LABEL_MSGS[kind] || ALL_FALLBACK_MSG;
  return DIRECTION_LABEL_MSGS[filter.id] || filter.label;
}

/**
 * A stable place in the menu for the ids we know, so the order does not
 * follow whatever sequence the catalogue happened to load in. Anything
 * unknown sorts after these, alphabetically.
 */
const DIRECTION_ORDER = [
  TEXT_TO_IMAGE,
  IMAGE_TO_IMAGE,
  TEXT_TO_VIDEO,
  IMAGE_TO_VIDEO,
  VIDEO_TO_VIDEO,
];

/** "image-to-video" -> "Image to Video", for an id we have never seen. */
function labelFor(id) {
  return (
    DIRECTION_LABELS[id] ||
    String(id)
      .split("-")
      .map((w) => (w === "to" ? "to" : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(" ")
  );
}

/**
 * The direction dropdown for one kind, built from what the catalogue
 * actually offers.
 *
 * ⚠️ FEWER THAN TWO DIRECTIONS MEANS NO DROPDOWN. A menu whose only
 * entry is "All videos" is a control that cannot do anything — and it is
 * the shape this returns whenever the gateway publishes no capabilities
 * for a kind, which it is known to do. Returning null there leaves the
 * tab looking exactly as it does for Text, which has no directions
 * either.
 *
 * @param {string} kind         "image" | "video" | "chat"
 * @param {object[]} catalog    every model the picker knows about
 * @returns {{id: string, label: string}[] | null}
 */
export function directionsForKind(kind, catalog) {
  if (!kind || !Array.isArray(catalog)) return null;

  const present = new Set();
  for (const model of catalog) {
    if (model?.kind !== kind) continue;
    for (const cap of model?.capabilities || []) {
      if (typeof cap === "string" && cap) present.add(cap);
    }
  }
  if (present.size < 2) return null;

  const known = DIRECTION_ORDER.filter((id) => present.has(id));
  const extra = [...present].filter((id) => !DIRECTION_ORDER.includes(id)).sort();

  return [
    { id: DEFAULT_CAPABILITY_FILTER, label: ALL_LABEL[kind] || "All" },
    ...[...known, ...extra].map((id) => ({ id, label: labelFor(id) })),
  ];
}

/**
 * The sibling set the relevance rank compares a chosen direction
 * against — the same directions the menu offers, so ranking can never
 * disagree with what the reader was shown.
 */
export function directionIdsForKind(kind, catalog) {
  const list = directionsForKind(kind, catalog);
  return list ? list.filter((f) => f.id !== DEFAULT_CAPABILITY_FILTER).map((f) => f.id) : null;
}

/**
 * The dropdown for a tab, or null when that tab has no directions.
 *
 * ⚠️ A TAB THAT IS ALREADY A DIRECTION GETS NO DROPDOWN. That is what
 * removes it from the chat picker: every image/video tab there pins a
 * capability, so this returns null for all of them, and the control
 * stops rendering without the picker needing to know why. It still
 * answers for the kind tabs, which is how Consensus keeps its menu.
 */
export function filtersForTab(tab, catalog) {
  if (tab?.capability) return null;
  return directionsForKind(tab?.kind, catalog);
}

export const DEFAULT_TAB_ID = "text";

/** Message shown on placeholder (coming-soon) tabs. */
export const PLACEHOLDER_MESSAGE_MSG = msg("chat:picker.comingSoon", "These models are coming soon.");
export const PLACEHOLDER_MESSAGE = PLACEHOLDER_MESSAGE_MSG.defaultValue;

/**
 * Look up a tab by id (falls back to the default text tab).
 *
 * Searches the kind tabs too — see KIND_TABS for why Consensus needs
 * ids that the strip does not show.
 */
export function getTab(id) {
  return (
    MODEL_TABS.find((t) => t.id === id) ||
    KIND_TABS.find((t) => t.id === id) ||
    MODEL_TABS.find((t) => t.id === DEFAULT_TAB_ID)
  );
}

/**
 * The tab a model belongs to — used to open the picker on the tab that
 * already matches the current selection, rather than always on Text.
 *
 * ⚠️ tabHasModel DECIDES THIS, NOT A SECOND RULE. A kind can now span
 * several tabs, so "first tab of this kind" would open an image-editing
 * model on Text-Image. Asking the same predicate the list is built from
 * means the picker always opens on a tab that really does contain the
 * current selection — including the unlabelled-model fallback, which
 * lands on the first direction of its kind.
 *
 * ⚠️ A HIDDEN TAB IS NEVER OPENED ON. It is not in the strip, so landing
 * there would show a list with no tab marked active and no way back to
 * the one the reader is on. Falls through to DEFAULT_TAB_ID instead,
 * exactly as an unrecognised model already does.
 *
 * ⚠️ `preferredTabId` IS THE TAB THE READER CHOSE, AND IT WINS WHENEVER
 * IT STILL HOLDS THE SELECTION. Without it, picking a model that belongs
 * to two tabs moved the reader to whichever comes FIRST in MODEL_TABS: a
 * model doing both text-to-image and image-to-image, chosen on
 * Image-Image, threw them onto Text-Image — a tab they never clicked.
 * (Reported with a recording of the video pair: Gemini Omni 1.2 Flash,
 * picked on Image-Video, jumped to Text-Video.)
 *
 * ⚠️ IT IS A PREFERENCE, NOT A PIN, and that is what keeps the original
 * behaviour intact. When the selection changes from somewhere else — a
 * conversation opening on a video model while the reader was last on
 * Text — the preferred tab no longer holds it and the search below runs
 * as before. "Open where the current model lives" was the whole point of
 * this function and still applies; it just no longer overrides a choice
 * the reader made.
 *
 * @param {object|null} model
 * @param {string} [preferredTabId]  the tab the reader last clicked
 */
export function tabForModel(model, preferredTabId) {
  const withKind = { ...(model || {}), kind: model?.kind || "chat" };

  if (preferredTabId) {
    const preferred = getTab(preferredTabId);
    /* getTab falls back to Text for an id it does not know, so compare
       the id back: without this, a stale or misspelt preference would
       quietly become "text" and look like it had been honoured. */
    if (
      preferred?.id === preferredTabId &&
      !preferred.hidden &&
      /* All and Favourite are not kind-backed, so tabHasModel answers
         false for everything on them — but a reader sitting on either
         chose to be there and nothing they pick should move them. */
      (preferred.all || preferred.favourite || tabHasModel(preferred, withKind))
    ) {
      return preferred.id;
    }
  }

  /* Offers is skipped here: it sits before the kind tabs, and opening a
     promo model's picker on it would move readers who never chose it
     (Nano Banana Pro still opens on Text-Image). Only a reader's own
     click on Offers, honoured above, lands there. */
  return (
    MODEL_TABS.find((t) => !t.favourite && !t.all && !t.offers && !t.hidden && tabHasModel(t, withKind))?.id ||
    DEFAULT_TAB_ID
  );
}
