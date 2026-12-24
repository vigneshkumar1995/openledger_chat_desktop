/**
 * Generation options
 * ------------------------------------------------------------------
 * The composer's small dropdowns (aspect ratio, image count, video
 * duration), keyed off the SELECTED MODEL's `kind`.
 *
 * The model is the only thing that decides what gets generated: the
 * chat route dispatches on `kind` alone (app/api/chat/route.js), so
 * picking an image model is what makes an image. This module answers
 * the follow-up question — which knobs that model exposes.
 *
 * Each option becomes a dropdown in the composer whose value is sent on
 * the request `options` object:
 *   - `key`   → the field name on `options`
 *   - `icon`  → lucide icon name (mapped in the component)
 *   - `choices[].value` → what the server receives (matching the shapes
 *     the /api/chat image/video handlers already use, e.g. "1024x1024")
 *   - first choice is the default.
 *
 * Only options mapping to a REAL generation parameter live here. Fuzzy
 * controls from the reference (Style, Palette, High Motion) are omitted
 * until they have a defined effect.
 *
 * Client-safe: no secrets, no icon components.
 */

import { msg } from "@/lib/i18n/msg";

const IMAGE_ASPECT = {
  key: "size",
  icon: "Square",
  choices: [
    { value: "1024x1024", label: "1:1" },
    { value: "1536x1024", label: "3:2" },
    { value: "1024x1536", label: "2:3" },
  ],
};
const IMAGE_COUNT_MSG = msg("chat:generationOptions.imageCount", "{{count}} images", {
  defaultValue_one: "{{count}} image",
  defaultValue_other: "{{count}} images",
});
const IMAGE_COUNT = {
  key: "n",
  icon: "LayoutGrid",
  choices: [
    /* `labelMsg` is the translatable form of `label`: render with
       tm(t, choice.labelMsg, { count: choice.value }). */
    { value: 1, label: "1 image", labelMsg: IMAGE_COUNT_MSG },
    { value: 2, label: "2 images", labelMsg: IMAGE_COUNT_MSG },
    { value: 4, label: "4 images", labelMsg: IMAGE_COUNT_MSG },
  ],
};
const VIDEO_ASPECT = {
  key: "size",
  icon: "Monitor",
  choices: [
    { value: "1280x720", label: "16:9" },
    { value: "720x1280", label: "9:16" },
  ],
};
/**
 * Last-resort duration list — reached only by a video model carrying no
 * `durations` at all, which the catalog should never produce.
 *
 * Real durations are PER MODEL and differ sharply (Sora 4/8/12, Hailuo
 * 2.3 6/10, Veo 3.1 4/6/8, Seedance 2.5 anything from 4 to 30), and
 * sending an unsupported value is a hard 400 from the provider — so
 * optionsForModel() overlays the selected model's own list below. Those
 * lists are measured from the providers, not guessed: see
 * scripts/probe-model-limits.mjs.
 *
 * 5 and 10 because they are the only two values every probed provider
 * accepts, so even this fallback cannot offer something that errors.
 */
const VIDEO_DURATION = {
  key: "seconds",
  icon: "Clock",
  choices: [
    { value: "5", label: "5s" },
    { value: "10", label: "10s" },
  ],
};

/**
 * Model kind → its option controls. Chat has none, which is why the
 * composer shows no extra dropdowns for a text model.
 */
const OPTIONS_BY_KIND = {
  chat: [],
  image: [IMAGE_ASPECT, IMAGE_COUNT],
  video: [VIDEO_ASPECT, VIDEO_DURATION],
};

/**
 * The option controls for a model, refined by that model's own limits.
 *
 * Models disagree on valid durations and sizes, and sending an
 * unsupported value is a hard provider error — so when the catalog
 * gives us a model's own lists, they replace the kind-level defaults.
 * Both video and image models carry `sizes`; only video carries
 * `durations`.
 *
 * @param {{ kind?: string, durations?: string[], sizes?: string[] }} [model]
 */
export function optionsForModel(model) {
  const options = OPTIONS_BY_KIND[model?.kind] || [];
  if (!model) return options;

  return options.map((opt) => {
    if (opt.key === "seconds" && model.durations?.length) {
      return {
        ...opt,
        choices: model.durations.map((v) => ({ value: String(v), label: `${v}s` })),
      };
    }
    if (opt.key === "size" && model.sizes?.length) {
      const known = new Map(opt.choices.map((c) => [String(c.value), c.label]));
      return {
        ...opt,
        choices: model.sizes.map((v) => ({
          value: String(v),
          label: known.get(String(v)) || String(v),
        })),
      };
    }
    return opt;
  });
}

/**
 * ⚠️ RATIOS ARE MATCHED BY TOLERANCE, NOT BY gcd. 854x480 is the
 * industry's 16:9 but divides to 427:240 — a true reduction would print
 * that, which is noise. Anything within 2% of a known ratio IS that
 * ratio; only genuinely odd shapes fall back to a reduction.
 *
 * Lives here, not in the info card that first needed it, because the
 * composer's menus and that card must name a shape the same way — two
 * parsers would eventually disagree in front of the reader.
 */
const RATIOS = [
  [21, 9], [2, 1], [16, 9], [3, 2], [4, 3], [5, 4], [1, 1],
];
const RATIO_TOLERANCE = 0.02;

function gcd(a, b) {
  return b ? gcd(b, a % b) : a;
}

export function ratioOf(w, h) {
  const landscape = w >= h;
  const [long, short] = landscape ? [w, h] : [h, w];
  const value = long / short;
  for (const [rw, rh] of RATIOS) {
    if (Math.abs(value - rw / rh) / (rw / rh) <= RATIO_TOLERANCE) {
      return landscape ? `${rw}:${rh}` : `${rh}:${rw}`;
    }
  }
  const d = gcd(w, h) || 1;
  return `${w / d}:${h / d}`;
}

/**
 * How sharp a size is, named by its SHORT side.
 *
 * ⚠️ SHORT SIDE, NOT WIDTH. 720x1280 is a portrait 720p; keyed on width
 * it would read as "1280p", and the portrait and landscape halves of the
 * same model would land in different resolution groups — which is
 * exactly the pairing the two menus exist to let the reader choose
 * independently.
 */
/**
 * ⚠️ EXACT, NOT A THRESHOLD LADDER. A `>=` ladder labelled a 768-pixel
 * short side "720p", because 768 clears the 720 rung — and hailuo-3-max
 * publishes exactly 768p, so the menu contradicted the gateway. Only
 * 2160 earns a name of its own; everything else is simply its own
 * number, which is always true and never rounds a model's answer down.
 */
const RESOLUTION_NAMES = { 2160: "4K" };

export function resolutionOf(w, h) {
  const short = Math.min(w, h);
  return RESOLUTION_NAMES[short] || `${short}p`;
}

/**
 * A model's size list split into the two things a reader actually
 * chooses between: a SHAPE and a SHARPNESS.
 *
 * Seedance 2.0 publishes 25 sizes — one flat menu of raw dimensions that
 * nobody can scan. The same list is 7 ratios and 4 resolutions, which is
 * two short menus. Order is the model's own, so its preferred shape
 * stays first.
 */
export function sizeFacets(model) {
  const sizes = [];
  for (const raw of Array.isArray(model?.sizes) ? model.sizes : []) {
    const text = String(raw).trim();
    const dims = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(text);
    if (!dims) continue;
    const w = Number(dims[1]);
    const h = Number(dims[2]);
    if (!(w > 0 && h > 0)) continue;
    // `value` is the model's OWN string, never a reformatted one: it is
    // what gets sent, and the provider rejects anything it did not list.
    sizes.push({ value: text, w, h, pixels: w * h, ratio: ratioOf(w, h), resolution: resolutionOf(w, h) });
  }
  return {
    sizes,
    ratios: [...new Set(sizes.map((s) => s.ratio))],
    resolutions: [...new Set(sizes.map((s) => s.resolution))],
  };
}

/** The ratio and resolution of a stored size, or the first size's. */
export function facetsOfSize(facets, value) {
  const hit = facets.sizes.find((s) => s.value === String(value));
  const fallback = facets.sizes[0];
  if (hit) return { ratio: hit.ratio, resolution: hit.resolution };
  return fallback ? { ratio: fallback.ratio, resolution: fallback.resolution } : {};
}

/**
 * The size to SEND for a chosen shape and sharpness.
 *
 * ⚠️ ALWAYS ONE THE MODEL LISTED. Not every ratio exists at every
 * resolution, so a free combination of the two menus can name a size the
 * provider will reject with a hard 400. The ratio wins — it is the more
 * visible choice — and the resolution falls to the nearest the model
 * offers in that shape. The menu then shows what was actually used, so
 * the UI never claims a size it did not send.
 */
export function resolveSize(facets, { ratio, resolution }) {
  const { sizes } = facets;
  if (!sizes.length) return null;
  const inRatio = sizes.filter((s) => s.ratio === ratio);
  const pool = inRatio.length ? inRatio : sizes;
  const exact = pool.find((s) => s.resolution === resolution);
  if (exact) return exact.value;
  const reference = sizes.find((s) => s.resolution === resolution);
  if (!reference) return pool[0].value;
  let best = pool[0];
  for (const s of pool) {
    if (Math.abs(s.pixels - reference.pixels) < Math.abs(best.pixels - reference.pixels)) best = s;
  }
  return best.value;
}

/**
 * Which way round a size choice is.
 *
 * ⚠️ READ FROM THE VALUE, NOT THE LABEL. A model supplies its own size
 * list (optionsForModel above), and a size it has no curated name for is
 * LABELLED with its raw dimensions — so one menu holds both "16:9" and
 * "1080x1920". The value is always `WxH`, which makes it the only field
 * that answers this for every row. The label is parsed as `A:B` purely
 * as a fallback for a choice that somehow carries no dimensions.
 *
 * @param {string|number} value  e.g. "1280x720"
 * @param {string} [label]       e.g. "16:9"
 * @returns {"landscape"|"portrait"|"square"}
 */
export function aspectOrientation(value, label) {
  const dims = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(String(value ?? "").trim());
  const ratio = dims ? null : /^(\d+)\s*:\s*(\d+)$/.exec(String(label ?? "").trim());
  const pair = dims || ratio;
  if (!pair) return "square";

  const width = Number(pair[1]);
  const height = Number(pair[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width === height) {
    return "square";
  }
  return width > height ? "landscape" : "portrait";
}

/** { key: firstChoiceValue } for a model — the starting option values. */
export function defaultOptions(model) {
  const out = {};
  for (const opt of optionsForModel(model)) {
    out[opt.key] = opt.choices[0]?.value;
  }
  return out;
}

/**
 * Keep every option value this model still accepts; replace the rest
 * with its first choice.
 *
 * ⚠️ MOVING A GENERATION BETWEEN MODELS NEEDS THIS, NOT `defaultOptions`.
 * Providers differ — Sora does 4/8/12 seconds, Runway 5/10; one model
 * offers 1080p and the next stops at 720p — so carrying the old values
 * across unexamined sends a request the new provider rejects outright,
 * and resetting them all instead silently throws away a 16:9 the reader
 * deliberately chose. Keeping what still fits is the only option that
 * surprises nobody.
 *
 * ⚠️ COMPARED AS STRINGS. The choices carry numbers for seconds and
 * strings for sizes, and `5 !== "5"` would quietly discard a perfectly
 * valid duration.
 *
 * This is the rule `reconcileOptions` in lib/chat/model-store.js
 * applies when the SELECTED model changes; it lives here so the retry
 * path and the picker cannot drift apart.
 *
 * @param {object} model   the model being moved TO
 * @param {Record<string, unknown>} values  the options being carried
 * @returns {Record<string, unknown>}
 */
export function clampOptions(model, values) {
  const current = values || {};
  const out = {};
  for (const opt of optionsForModel(model)) {
    const valid = opt.choices.map((c) => String(c.value));
    out[opt.key] = valid.includes(String(current[opt.key]))
      ? current[opt.key]
      : opt.choices[0]?.value;
  }
  return out;
}
