"use client";

/**
 * A slide deck the agent made (G2, plan §3.3 `slides`; R2 §3.4): slide
 * thumbnails drawn in the browser from the spec with the PPTX themes (the
 * card's own slide list when it carries one, else title + points from the
 * outline), the version badge, Download PPTX / PDF from Studio, and
 * "Open in Slides" for a saved deck.
 */

import { Presentation } from "lucide-react";
import { slideCount, slideTiles } from "@/lib/agentic-v2/documents";
import { DownloadButtons, OpenInEditor, VersionBadge } from "./document-card";
import { CardShell } from "./card-shell";
import { SlidePreview, previewFor } from "../office/slide-preview";
import { cardSlides } from "../office/slide-model";
import { useTranslation } from "react-i18next";

export function SlidesCard({ card, download }) {
  const { t } = useTranslation("agents");
  const d = card.data || {};
  const tiles = slideTiles(d);
  const slides = cardSlides(d, tiles);
  const count = slideCount(d);
  return (
    <CardShell
      kind="slides"
      data-document-id={d.document_id || undefined}
      className="w-full max-w-2xl"
      icon={Presentation}
      title={
        <span className="block truncate" data-testid="document-title">
          {d.title || t("cards.slides.title", "Presentation")}
        </span>
      }
      subtitle={
        count ? (
          <span data-testid="slide-count">
            {t("cards.slides.count", { count, defaultValue_one: "{{count}} slide", defaultValue_other: "{{count}} slides" })}
          </span>
        ) : null
      }
      badge={<VersionBadge version={d.version} />}
    >
      {slides.length ? (
        <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={t("cards.slides.aria", "Slides")} data-testid="slide-tiles">
          {slides.slice(0, 12).map((s, i) => (
            <li key={s.id} className="relative min-w-0 overflow-hidden rounded-lg border border-line" data-testid="slide-tile">
              <SlidePreview slide={s} image={previewFor(d.previews, i)} theme={d.theme} aspect={d.aspect} colors={d.colors} label={`Slide ${i + 1}${s.title ? `: ${s.title}` : ""}`} />
              <span className="absolute left-1 top-1 rounded bg-black/50 px-1 text-[10px] tabular-nums text-white">{i + 1}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {slides.length > 12 ? <p className="mt-2 text-sm text-faint">{t("cards.slides.more", "+{{n}} more", { n: slides.length - 12 })}</p> : null}
      <div className="mt-5 flex flex-wrap items-start gap-2 sm:gap-3">
        <DownloadButtons data={d} download={download} />
        <OpenInEditor kind="slides" documentId={d.document_id} />
      </div>
    </CardShell>
  );
}
