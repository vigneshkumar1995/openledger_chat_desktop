"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DownloadLink, extensionFor } from "../parts/actions";
import { ResultBar } from "../parts/result-bar";
import { GoneMedia } from "../parts/result-bits";

/** Generated pictures in a grid; `transparent` puts a checkerboard behind them. `onPick` makes them selectable. */
export function ImageOutput({ run, tool, transparent = false, picked = null, onPick = null }) {
  // A saved result's picture can be gone (deleted from our asset store): say so instead of a broken image.
  const { t } = useTranslation("tools");
  const [broken, setBroken] = useState(() => new Set());
  if (!run.images.length) return null;
  // One picture with nothing to pick: its Download joins the footer row instead of a row of its own.
  const single = run.images.length === 1 && !onPick ? run.images[0] : null;
  return (
    <div className="ws-result ws-fit">
      <ul className={`ws-grid ${run.images.length === 1 ? "ws-grid-one" : ""}`} aria-label={t("tools:result.resultsAria", "Results")}>
        {run.images.map((img, i) => (
          <li key={img.url} className={`ws-shot ${picked === i ? "ws-shot-on" : ""}`}>
            <div className={`ws-shot-frame ${transparent ? "ws-checker" : ""}`} style={img.width && img.height ? { aspectRatio: `${img.width} / ${img.height}` } : undefined}>
              {broken.has(img.url) ? (
                <GoneMedia>{t("tools:result.pictureGone", "This picture is no longer available.")}</GoneMedia>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- generated result served by our API
                <img src={img.url} alt={t("tools:result.imageAlt", "{{name}} result {{n}}", { name: tool.name, n: i + 1 })} width={img.width} height={img.height} onError={() => setBroken((s) => new Set(s).add(img.url))} />
              )}
            </div>
            {single ? null : (
              <div className="ws-actions">
                <DownloadLink url={img.url} name={`${tool.slug}-${i + 1}.${extensionFor(img.mime, "png")}`} />
                {onPick ? (
                  <button type="button" className="ws-btn ws-btn-sm" aria-pressed={picked === i} onClick={() => onPick(i)}>
                    {picked === i ? t("tools:result.captioning", "Captioning this one") : t("tools:result.caption", "Caption this one")}
                  </button>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ul>
      <ResultBar>
        {single ? <DownloadLink url={single.url} name={`${tool.slug}-1.${extensionFor(single.mime, "png")}`} /> : null}
      </ResultBar>
    </div>
  );
}
