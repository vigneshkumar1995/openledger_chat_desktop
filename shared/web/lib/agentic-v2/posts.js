/**
 * Post card helpers (plan §3.3 G9): `{variants:[{platform, text, hashtags,
 * chars, limit}], image?:{id, asset_id, url}}`. Client + server safe.
 */

import { tx } from "@/lib/i18n/translate";

export const PLATFORM_META = {
  instagram: { label: "Instagram", limit: 2200 },
  linkedin: { label: "LinkedIn", limit: 3000 },
  x: { label: "X", limit: 280 },
  facebook: { label: "Facebook", limit: 63206 },
  threads: { label: "Threads", limit: 500 },
  tiktok: { label: "TikTok", limit: 2200 },
};

export function platformLabel(p) {
  const key = String(p || "").toLowerCase();
  if (key === "twitter") return "X";
  return PLATFORM_META[key]?.label || (key ? key[0].toUpperCase() + key.slice(1) : tx("agents:lib.posts.post", "Post"));
}

const normPlatform = (p) => {
  const key = String(p || "").toLowerCase().trim();
  return key === "twitter" ? "x" : key;
};

const tag = (h) => {
  const t = String(h || "").trim().replace(/^#+/, "").replace(/\s+/g, "");
  return t ? `#${t}` : "";
};

/** The text as posted: the copy, then any hashtags it doesn't already contain. */
export function postCopy(variant) {
  const text = String(variant?.text || "").trim();
  const have = new Set((text.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase()));
  const extra = (Array.isArray(variant?.hashtags) ? variant.hashtags : []).map(tag).filter((t) => t && !have.has(t.toLowerCase()));
  const uniq = [...new Set(extra)];
  return uniq.length ? `${text}\n\n${uniq.join(" ")}` : text;
}

/** Characters as the platform counts them (code points; close enough for every platform listed). */
export const charCount = (s) => [...String(s || "")].length;

/** Variants grouped by platform, in first-seen order: [{platform, label, variants:[{…, copy, chars, limit, over}]}]. */
export function postTabs(data) {
  const groups = new Map();
  for (const v of Array.isArray(data?.variants) ? data.variants : []) {
    if (!v || typeof v.text !== "string" || !v.text.trim()) continue;
    const platform = normPlatform(v.platform) || "post";
    const copy = postCopy(v);
    const chars = charCount(copy);
    const lim = Number(v.limit);
    const limit = Number.isInteger(lim) && lim > 0 ? lim : PLATFORM_META[platform]?.limit || null;
    if (!groups.has(platform)) groups.set(platform, { platform, label: platformLabel(platform), variants: [] });
    groups.get(platform).variants.push({ ...v, platform, copy, chars, limit, over: limit ? chars > limit : false });
  }
  return [...groups.values()];
}
