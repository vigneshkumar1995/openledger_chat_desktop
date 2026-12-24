/**
 * The Slides editor's model (R2 O4, plan §3.1) — pure, client + server safe.
 * ------------------------------------------------------------------
 *   {kind:"slides", theme:"light"|"dark"|"brand", aspect?:"16:9"|"1:1"|"4:5",
 *    colors?:{bg?, title?, text?, accent?} (6-digit hex over the theme's), title, slides:[
 *     {id, layout, title, bullets?, left?, right?, image_asset_id?, notes?}]}
 * Layouts and themes are Studio's (agenticDocumentRender.js); the theme
 * colours below are the PPTX ones, so a preview looks like the download.
 */

import { BLOCK_ID_RE, newBlockId, plainInline, withIds } from "./doc-model";

export const SLIDE_LIMITS = Object.freeze({ slides: 40, bullets: 12, title: 200, item: 2_000, notes: 5_000 });

export const SLIDE_LAYOUTS = Object.freeze([
  { id: "title", label: "Title" },
  { id: "section", label: "Section" },
  { id: "bullets", label: "Bullets" },
  { id: "two_column", label: "Two columns" },
  { id: "image", label: "Picture" },
  { id: "quote", label: "Quote" },
]);
const LAYOUT_IDS = new Set(SLIDE_LAYOUTS.map((l) => l.id));
export const LAYOUT_LABEL = Object.fromEntries(SLIDE_LAYOUTS.map((l) => [l.id, l.label]));

/** The PPTX colours (Studio agenticDocumentRender.js THEMES). */
export const SLIDE_THEMES = Object.freeze({
  light: { label: "Light", bg: "#FFFFFF", title: "#111827", text: "#374151", accent: "#2563EB" },
  dark: { label: "Dark", bg: "#111827", title: "#F9FAFB", text: "#D1D5DB", accent: "#60A5FA" },
  brand: { label: "Brand", bg: "#F5F3FF", title: "#3B0764", text: "#4C1D95", accent: "#7C3AED" },
});

/** Colours a deck may set over its theme (Studio SLIDE_COLOR_KEYS; "bold yellow and black"). */
export const SLIDE_COLOR_KEYS = Object.freeze(["bg", "title", "text", "accent"]);
const HEX_RE = /^#?([0-9a-f]{6})$/i;

/** A deck's own colours as Studio stores them ({bg: "FFD400"}: hex, no "#"), or undefined when none are valid. */
export function cleanColors(colors) {
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) return undefined;
  const out = {};
  for (const k of SLIDE_COLOR_KEYS) {
    const m = typeof colors[k] === "string" ? HEX_RE.exec(colors[k].trim()) : null;
    if (m) out[k] = m[1].toUpperCase();
  }
  return Object.keys(out).length ? out : undefined;
}

/** The theme's colours ("#RRGGBB"), with any the deck sets in place of the theme's. */
export function themeOf(name, colors) {
  const base = SLIDE_THEMES[name] || SLIDE_THEMES.light;
  const own = cleanColors(colors);
  if (!own) return base;
  const out = { ...base };
  for (const k of Object.keys(own)) out[k] = `#${own[k]}`;
  return out;
}

/**
 * T1 C9: slide shapes. 16:9 is the classic 13.333 × 7.5 in deck; 1:1 and
 * 4:5 (carousels) are 7.5 in wide, 7.5 and 9.375 in tall. Layout
 * positions scale with the slide (x with the width, y with the height) and
 * type sizes with the width, so a square slide looks like a narrower deck.
 * ⚠️ Studio's PPTX/PDF renderer should use the same sizes (contract C9 sets
 * the ratio only).
 */
export const SLIDE_ASPECTS = Object.freeze({
  "16:9": Object.freeze({ id: "16:9", label: "Wide (16:9)", w: 13.333, h: 7.5 }),
  "1:1": Object.freeze({ id: "1:1", label: "Square (1:1)", w: 7.5, h: 7.5 }),
  "4:5": Object.freeze({ id: "4:5", label: "Portrait (4:5)", w: 7.5, h: 9.375 }),
});
export const cleanAspect = (a) => (typeof a === "string" && Object.hasOwn(SLIDE_ASPECTS, a) ? a : "16:9");
export const aspectOf = (a) => SLIDE_ASPECTS[cleanAspect(a)];

const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const list = (v) => (Array.isArray(v) ? v.map(str).slice(0, SLIDE_LIMITS.bullets) : undefined);

function cleanSlide(s) {
  if (!s || typeof s !== "object") return null;
  const layout = LAYOUT_IDS.has(s.layout) ? s.layout : "bullets";
  const out = { id: s.id, layout, title: str(s.title) };
  for (const k of ["bullets", "left", "right"]) {
    const l = list(s[k]);
    if (l) out[k] = l;
  }
  if (typeof s.image_asset_id === "string" && s.image_asset_id) out.image_asset_id = s.image_asset_id;
  if (s.notes) out.notes = str(s.notes);
  return out;
}

export function normalizeSlidesSpec(spec) {
  const s = spec && typeof spec === "object" ? spec : {};
  const slides = withIds((Array.isArray(s.slides) ? s.slides : []).map(cleanSlide).filter(Boolean).slice(0, SLIDE_LIMITS.slides));
  const colors = cleanColors(s.colors);
  return {
    kind: "slides",
    theme: SLIDE_THEMES[s.theme] ? s.theme : "light",
    aspect: cleanAspect(s.aspect),
    ...(colors ? { colors } : {}),
    title: str(s.title),
    slides: slides.length ? slides : [emptySlide("title", { title: str(s.title) })],
  };
}

export function emptySlide(layout = "bullets", extra = {}) {
  const id = newBlockId();
  switch (layout) {
    case "two_column":
      return { id, layout, title: "", left: [""], right: [""], ...extra };
    case "image":
      return { id, layout, title: "", ...extra };
    case "quote":
      return { id, layout, title: "", bullets: [""], ...extra };
    case "title":
    case "section":
      return { id, layout, title: "", ...extra };
    default:
      return { id, layout: "bullets", title: "", bullets: [""], ...extra };
  }
}

const idx = (spec, id) => spec.slides.findIndex((s) => s.id === id);

export function addSlide(spec, afterId, layout = "bullets", slide = emptySlide(layout)) {
  if (spec.slides.length >= SLIDE_LIMITS.slides) return spec;
  const i = idx(spec, afterId);
  const slides = [...spec.slides];
  slides.splice(i < 0 ? slides.length : i + 1, 0, slide);
  return { ...spec, slides };
}

export function duplicateSlide(spec, id) {
  const i = idx(spec, id);
  if (i < 0 || spec.slides.length >= SLIDE_LIMITS.slides) return spec;
  const copy = JSON.parse(JSON.stringify(spec.slides[i]));
  copy.id = newBlockId();
  const slides = [...spec.slides];
  slides.splice(i + 1, 0, copy);
  return { ...spec, slides };
}

/** A deck keeps at least one slide. */
export function removeSlide(spec, id) {
  if (spec.slides.length <= 1) return spec;
  return { ...spec, slides: spec.slides.filter((s) => s.id !== id) };
}

export function moveSlide(spec, id, delta) {
  const i = idx(spec, id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= spec.slides.length) return spec;
  const slides = [...spec.slides];
  const [s] = slides.splice(i, 1);
  slides.splice(j, 0, s);
  return { ...spec, slides };
}

/** Move slide `id` to position `to` (drag and drop in the strip). */
export function moveSlideTo(spec, id, to) {
  const i = idx(spec, id);
  if (i < 0) return spec;
  return moveSlide(spec, id, Math.max(0, Math.min(spec.slides.length - 1, to)) - i);
}

export function updateSlide(spec, id, patch) {
  const i = idx(spec, id);
  if (i < 0) return spec;
  const slides = [...spec.slides];
  slides[i] = { ...slides[i], ...patch, id: slides[i].id };
  return { ...spec, slides };
}

/**
 * Change a slide's layout, keeping its words: bullets ↔ two columns split
 * or join the points; a picture stays on the slide for the layouts that
 * show one (bullets, picture).
 */
export function changeLayout(spec, id, layout) {
  const i = idx(spec, id);
  if (i < 0 || !LAYOUT_IDS.has(layout)) return spec;
  const s = spec.slides[i];
  if (s.layout === layout) return spec;
  const points = [...(s.bullets || []), ...(s.left || []), ...(s.right || [])].filter((x) => x.trim());
  const next = { id: s.id, layout, title: s.title };
  if (layout === "two_column") {
    const half = Math.ceil(points.length / 2);
    next.left = points.slice(0, half).length ? points.slice(0, half) : [""];
    next.right = points.slice(half).length ? points.slice(half) : [""];
  } else if (layout === "bullets" || layout === "quote") {
    next.bullets = points.length ? points.slice(0, SLIDE_LIMITS.bullets) : [""];
  } else if ((layout === "title" || layout === "section") && points.length) {
    next.bullets = points.slice(0, 3);
  }
  if (s.image_asset_id && (layout === "bullets" || layout === "image")) next.image_asset_id = s.image_asset_id;
  if (s.notes) next.notes = s.notes;
  const slides = [...spec.slides];
  slides[i] = next;
  return { ...spec, slides };
}

/** What Studio will accept: blank points dropped, empty lists removed. */
export function prepareSlidesForSave(spec) {
  const slides = spec.slides.map((s) => {
    const out = { id: s.id, layout: s.layout, title: s.title.trim() };
    for (const k of ["bullets", "left", "right"]) {
      const l = (s[k] || []).map((x) => x.trim()).filter(Boolean);
      if (l.length) out[k] = l;
    }
    if (s.image_asset_id) out.image_asset_id = s.image_asset_id;
    if (s.notes?.trim()) out.notes = s.notes.trim();
    return out;
  });
  // The aspect is sent only when it isn't the default, so older Studio builds see the same spec as before.
  const aspect = cleanAspect(spec.aspect);
  // The deck's own colours are kept (a save from the editor must not drop them); sent only when set.
  const colors = cleanColors(spec.colors);
  return { spec: { kind: "slides", theme: spec.theme, ...(aspect !== "16:9" ? { aspect } : {}), ...(colors ? { colors } : {}), title: spec.title.trim(), slides } };
}

/** Problems Studio would refuse, in plain words, each with its slide. */
export function slideProblems(spec) {
  const out = [];
  if (!spec.title.trim()) out.push({ id: null, message: "Give the presentation a title." });
  spec.slides.forEach((s, i) => {
    const n = `Slide ${i + 1}`;
    if (s.layout !== "image" && !s.title.trim()) out.push({ id: s.id, message: `${n} needs a title.` });
    if (s.layout === "image" && !s.image_asset_id) out.push({ id: s.id, message: `${n} needs a picture.` });
    if (s.title.length > SLIDE_LIMITS.title) out.push({ id: s.id, message: `${n}'s title is too long.` });
    if ((s.notes || "").length > SLIDE_LIMITS.notes) out.push({ id: s.id, message: `${n}'s speaker notes are too long.` });
  });
  return out;
}

/** A slide's words as plain text (comments, before/after). */
export function slideText(s) {
  if (!s) return "";
  return [s.title, ...(s.bullets || []), ...(s.left || []), ...(s.right || [])].filter(Boolean).map(plainInline).join("\n");
}

/**
 * A proposed slide from a rewrite → only what it may change. `part`
 * "slide" takes the words (title and points) and keeps the notes; "notes"
 * takes only the speaker notes. Layout, picture and id never change.
 */
export function slideRewritePairs(spec, proposed, selectedIds, part = "slide") {
  const want = new Set(selectedIds);
  const out = [];
  for (const p of Array.isArray(proposed) ? proposed : []) {
    if (!p || !BLOCK_ID_RE.test(p.id || "") || !want.has(p.id)) continue;
    const before = spec.slides.find((s) => s.id === p.id);
    if (!before) continue;
    const clean = cleanSlide({ ...p, layout: before.layout, id: before.id });
    let after;
    if (part === "notes") {
      if (typeof p.notes !== "string") continue;
      after = { ...before, notes: str(p.notes).slice(0, SLIDE_LIMITS.notes) };
    } else {
      after = { ...before, title: clean.title || before.title };
      for (const k of ["bullets", "left", "right"]) if (before[k] && clean[k]) after[k] = clean[k];
    }
    out.push({ before, after });
    want.delete(p.id);
  }
  return out;
}

export function applySlideRewrite(spec, pairs) {
  const byId = new Map(pairs.map((p) => [p.after.id, p.after]));
  return { ...spec, slides: spec.slides.map((s) => byId.get(s.id) || s) };
}

/**
 * Slides for a chat card's thumbnails: the card's slide list when it has
 * one, else one per outline tile (title + a few points).
 */
export function cardSlides(data, tiles) {
  if (Array.isArray(data?.slides) && data.slides.some((s) => s && typeof s === "object")) {
    return data.slides.slice(0, 40).map((s, i) => cleanSlide({ ...s, id: `card_slide_${i}` })).filter(Boolean);
  }
  return (tiles || []).map((t, i) => ({ id: `card_slide_${i}`, layout: i === 0 && !t.bullets.length ? "title" : "bullets", title: t.title, bullets: t.bullets }));
}
