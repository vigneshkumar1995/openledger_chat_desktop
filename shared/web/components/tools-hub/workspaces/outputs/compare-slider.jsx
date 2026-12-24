"use client";

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { GoneMedia } from "../parts/result-bits";

/** Before / after in one viewer; drag anywhere on it (or use the arrow keys) to move the divide. */
export function CompareSlider({ before, after, alt, checker = true }) {
  const { t } = useTranslation("tools");
  const [split, setSplit] = useState(50);
  const [gone, setGone] = useState(null);
  const id = useId();
  const edge = split < 8 ? "before" : split > 92 ? "after" : null;
  // A saved edit's picture can be gone from our asset store: say so instead of a broken image.
  if (gone === after) return <GoneMedia>{t("tools:result.pictureGone", "This picture is no longer available.")}</GoneMedia>;
  return (
    <div className="ws-compare">
      <div className={`ws-compare-stage ${checker ? "ws-checker" : ""}`} style={before ? { "--split": `${split}%` } : undefined} data-compare={before ? "" : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- result served by our API */}
        <img src={after} alt={t("tools:compare.afterAlt", "{{alt}}, after", { alt })} className="ws-compare-after" onError={() => setGone(after)} />
        {before ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob of the uploaded photo */}
            <img src={before} alt="" aria-hidden className="ws-compare-before" />
            <span className="ws-compare-line" aria-hidden>
              <span className="ws-compare-grip" />
            </span>
            <span className="ws-compare-tag ws-compare-tag-l" data-hide={edge === "before" || undefined} aria-hidden>
              {t("tools:compare.before", "Before")}
            </span>
            <span className="ws-compare-tag ws-compare-tag-r" data-hide={edge === "after" || undefined} aria-hidden>
              {t("tools:compare.after", "After")}
            </span>
            <label htmlFor={id} className="sr-only">
              {t("tools:compare.rangeLabel", "Show more of the before or after picture")}
            </label>
            <input id={id} type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="ws-compare-range" aria-valuetext={t("tools:compare.valueText", "{{pct}}% before", { pct: split })} />
          </>
        ) : null}
      </div>
    </div>
  );
}
