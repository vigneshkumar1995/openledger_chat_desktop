/**
 * Friendly words for video settings, pure — shared by the video card and
 * the approval card. Raw values ("wan-3.0", "1:1", "720p") stay in the
 * data; only what the user reads changes.
 */

import { motionById } from "./photo-styles";
import { assetSrc } from "./library";
import { UUID_RE } from "./ids";
import { mentionsVendor } from "@/lib/chat/redact-vendor";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";

/** Short words kept in capitals in a model name. */
const ACRONYMS = new Set(["ai", "hd", "hq", "ltx", "sd", "sdxl", "xl", "gpt", "4k", "i2v", "t2v"]);
const VERSION_RE = /^v?\d+(\.\d+)*[a-z]?$/i;

/**
 * A model id → a readable name: "wan-3.0" → "Wan 3.0",
 * "kling-v2.1-master" → "Kling 2.1 Master", "provider/ltx-video" → "LTX Video".
 * A last segment that names a vendor behind the gateway reads "Other", as in driverName.
 */
export function friendlyModelName(id) {
  if (typeof id !== "string" || !id.trim()) return null;
  const last = id.trim().split("/").pop();
  if (mentionsVendor(last)) return tx("agents:lib.answerMeta.otherModel", "Other");
  const words = last.split(/[-_\s]+/).filter(Boolean);
  if (!words.length) return null;
  return words
    .map((w) => {
      const lower = w.toLowerCase();
      if (VERSION_RE.test(w)) return lower.replace(/^v(?=\d)/, "");
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

const ASPECT_NAMES = {
  "1:1": msg("agents:lib.mediaFormat.aspect.square", "Square"),
  "9:16": msg("agents:lib.mediaFormat.aspect.portrait", "Portrait"),
  "16:9": msg("agents:lib.mediaFormat.aspect.landscape", "Landscape"),
};

/** "1:1" → "Square", "9:16" → "Portrait", "16:9" → "Landscape", any other ratio as is. */
export function friendlyAspect(aspect) {
  if (typeof aspect !== "string" || !aspect.trim()) return null;
  const a = aspect.trim();
  return ASPECT_NAMES[a] ? tx(ASPECT_NAMES[a].key, ASPECT_NAMES[a].defaultValue) : a;
}

const QUALITY_NAMES = { "720p": "HD", "1080p": "Full HD", "1440p": "2K", "2160p": "4K" };

/** "720p" → "HD", "1080p" → "Full HD", anything else as is. */
export function friendlyQuality(resolution) {
  if (typeof resolution !== "string" || !resolution.trim()) return null;
  const r = resolution.trim();
  return QUALITY_NAMES[r.toLowerCase()] || r;
}

/** 5 → "5 s" (null when not a positive number). */
export function friendlyLength(seconds) {
  const n = typeof seconds === "string" && seconds.trim() ? Number(seconds) : seconds;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? `${n} s` : null;
}

/** The first sentence of a text, at most `max` characters (cut on a word, with "…"). */
export function firstSentence(text, max = 140) {
  if (typeof text !== "string") return "";
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const m = /^(.+?[.!?])(\s|$)/.exec(flat);
  const sentence = m ? m[1] : flat;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** One short line saying what the video will show: a motion preset's blurb, else the prompt's first sentence. */
export function videoSummary(data = {}) {
  const motion = motionById(data.motion);
  if (motion) return motion.blurb;
  return firstSentence(data.prompt);
}

/** The card's title: the motion preset's name ("Slow zoom"), else "Video". */
export function videoTitle(data = {}) {
  const t = typeof data.motion_title === "string" && data.motion_title.trim() ? data.motion_title.trim() : motionById(data.motion)?.title;
  return t || tx("agents:lib.mediaFormat.video", "Video");
}

/**
 * The picture a video starts from, as a URL we can show, or null (a
 * text-only video, or a reference we can't resolve). `source_id` is a
 * Studio asset id, or a thread label ("@img2") that `resolveLabel` may map.
 */
export function videoSourceSrc(data = {}, resolveLabel = null) {
  const id = typeof data.source_id === "string" ? data.source_id.trim() : "";
  if (!id) return null;
  if (UUID_RE.test(id)) return assetSrc(id);
  if (typeof resolveLabel === "function") {
    const src = resolveLabel(id.replace(/^@/, ""));
    return typeof src === "string" && src ? src : null;
  }
  return null;
}

/** The chips under a video: length, shape, quality, model (only the ones known). */
export function videoChips(data = {}) {
  return [
    { key: "seconds", value: friendlyLength(data.seconds) },
    { key: "aspect", value: friendlyAspect(data.aspect) },
    { key: "resolution", value: friendlyQuality(data.resolution) },
    { key: "model", value: friendlyModelName(data.model) },
  ].filter((c) => c.value);
}
