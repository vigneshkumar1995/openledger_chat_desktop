"use client";

/**
 * An audio file in chat or a team chat (R1 M7): speech, music or a
 * podcast. Play (with a waveform), Download, and — for a stored file when
 * Media Studio is on — "Use as voice-over" (Video Studio with this sound
 * ready to add) and "Open in studio".
 *
 * data: {asset_id?, url?, title?, op?: speech|music|podcast, duration_s?, voice?}
 * A private model's or temporary chat's audio has only a short-lived `url`
 * and is never stored, so it gets no studio links.
 */

import { Download, ExternalLink, Film, Music } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { assetSrc } from "@/lib/agentic-v2/library";
import { isAssetId, isMediaStudioEnabled, openInStudioHref, voiceOverHref } from "@/lib/agentic-v2/media";
import { AudioPlayer } from "../media/audio-player";
import { CARD_BUTTON, CardShell } from "./card-shell";

const OP_TITLES = {
  speech: msg("agents:cards.audio.op.speech", "Speech"),
  music: msg("agents:cards.audio.op.music", "Music"),
  podcast: msg("agents:cards.audio.op.podcast", "Podcast"),
};

export function audioSrc(data = {}) {
  if (isAssetId(data.asset_id)) return assetSrc(data.asset_id);
  if (typeof data.url === "string" && /^https:\/\//.test(data.url)) return data.url;
  return null;
}

export function AudioCard({ card, studioEnabled = isMediaStudioEnabled() }) {
  const { t } = useTranslation("agents");
  const data = card?.data || {};
  const src = audioSrc(data);
  if (!src) return null;
  const opTitle = OP_TITLES[String(data.op || "").split(":")[0]];
  const kindTitle = opTitle ? tm(t, opTitle) : t("cards.audio.title", "Audio");
  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim().slice(0, 120) : kindTitle;
  const stored = isAssetId(data.asset_id);
  const links = stored && studioEnabled;
  return (
    <CardShell kind="audio" icon={Music} title={title} subtitle={title !== kindTitle ? kindTitle : undefined} className="w-full max-w-md">
      <AudioPlayer src={src} title={title} seed={data.asset_id || src} durationS={data.duration_s} />
      <div className="mt-2 flex flex-wrap gap-1">
        <a href={src} download className={CARD_BUTTON.ghost} data-testid="audio-download">
          <Download className="h-3.5 w-3.5" aria-hidden /> {t("cards.audio.download", "Download")}
        </a>
        {links ? (
          <>
            {/* Video Studio is closed (2026-12-15): voiceOverHref gives null, so no button. */}
            {voiceOverHref(data.asset_id) ? (
              <a href={voiceOverHref(data.asset_id)} className={CARD_BUTTON.ghost} data-testid="audio-voiceover">
                <Film className="h-3.5 w-3.5" aria-hidden /> {t("cards.audio.voiceOver", "Use as voice-over")}
              </a>
            ) : null}
            {/* Audio Studio is closed (2026-12-15): openInStudioHref gives null, so no button. */}
            {openInStudioHref("audio", data.asset_id) ? (
              <a href={openInStudioHref("audio", data.asset_id)} className={CARD_BUTTON.ghost} data-testid="open-in-studio">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {t("cards.audio.openInStudio", "Open in studio")}
              </a>
            ) : null}
          </>
        ) : null}
      </div>
    </CardShell>
  );
}
