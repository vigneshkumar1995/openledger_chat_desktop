/**
 * The little logo beside a model's name.
 * ------------------------------------------------------------------
 * Lifted out of model-selector.jsx so the picker and the response
 * metadata header cannot drift apart — the same model has to look the
 * same in both, and two copies of a brand rule list would not stay that
 * way for long.
 */

"use client";

import { useState } from "react";
import { Image as ImageIcon, Sparkles, Video as VideoIcon, Wand2 } from "lucide-react";
import { isAutoModel } from "@/lib/ai/auto-model-client";
import { isColorModelIcon, resolveModelIconSrc } from "@/lib/ai/model-display";

const BRAND_BADGE = [
  { re: /llama|meta/i, letter: "M", bg: "#2563EB", fg: "#fff" },
  { re: /sora/i, letter: "S", bg: "#111827", fg: "#fff" },
  // No Runway asset in /public/Models yet — letter badge until there is one.
  { re: /runway|gen-?\d/i, letter: "R", bg: "#0F172A", fg: "#fff" },
];

export function modelHaystack(model) {
  return [model?.id, model?.label, model?.providerModel, model?.name, model?.brand]
    .filter(Boolean)
    .join(" ");
}

/**
 * @param {object} props
 * @param {object} props.model
 * @param {string} [props.size] - tailwind size classes; defaults to the
 *   picker's 16px. The response header passes a larger desktop step.
 */
export function ModelIcon({ model, size = "h-4 w-4" }) {
  const [failed, setFailed] = useState(false);

  // Checked first: Auto is synthetic, so no brand rule or icon file
  // matches it and it would land on the generic fallback below.
  if (isAutoModel(model?.id)) return <Wand2 className={size} strokeWidth={1.5} />;

  const src = resolveModelIconSrc(model);
  // A brand path is wired for several vendors whose logo file has not
  // been added yet (see ICON in lib/ai/model-display.js). Rendering it
  // blind would put a BROKEN IMAGE where a plain mark used to be, so a
  // failed load drops through to the badge and kind icons below —
  // exactly what these models showed before. Drop the file in and it
  // starts working with no code change.
  if (src && !failed) {
    const invert = !isColorModelIcon(src);
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className={`${size} ${invert ? "dark:invert" : ""}`}
        onError={() => setFailed(true)}
      />
    );
  }

  const hay = modelHaystack(model);
  for (const rule of BRAND_BADGE) {
    if (rule.re.test(hay)) {
      return (
        <span
          className={`flex ${size} items-center justify-center rounded-[3px] text-[9px] font-bold leading-none`}
          style={{ backgroundColor: rule.bg, color: rule.fg }}
        >
          {rule.letter}
        </span>
      );
    }
  }

  if (model?.kind === "image") return <ImageIcon className={size} strokeWidth={1.5} />;
  if (model?.kind === "video") return <VideoIcon className={size} strokeWidth={1.5} />;
  return <Sparkles className={size} strokeWidth={1.5} />;
}
