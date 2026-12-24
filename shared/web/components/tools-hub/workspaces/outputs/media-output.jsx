"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DownloadLink, extensionFor } from "../parts/actions";
import { Markdown } from "../parts/markdown";
import { ResultBar } from "../parts/result-bar";
import { GoneMedia } from "../parts/result-bits";

/** The finished video from the job, with download. */
export function VideoOutput({ run, tool }) {
  const { t } = useTranslation("tools");
  // A saved video's link can expire: say so instead of an empty player.
  const [gone, setGone] = useState(null);
  const media = run.media?.kind === "video" ? run.media : null;
  if (!media) return null;
  return (
    <div className="ws-result">
      {gone === media.url ? (
        <GoneMedia>{t("tools:result.videoGone", "This video is no longer available.")}</GoneMedia>
      ) : (
        <video className="ws-video" src={media.url} controls playsInline preload="metadata" onError={() => setGone(media.url)}>
          <track kind="captions" />
        </video>
      )}
      <ResultBar>
        <DownloadLink url={media.url} name={`${tool.slug}.${extensionFor(media.mime, "mp4")}`} label={t("tools:result.downloadVideo", "Download video")} />
      </ResultBar>
    </div>
  );
}

const audioTracks = (run) => [...run.audios, ...(run.media?.kind === "audio" ? [run.media] : [])];

/** Audio players with download; a podcast script streamed before the audio shows above them. */
export function AudioOutput({ run, tool, showScript = false }) {
  const { t } = useTranslation("tools");
  const [gone, setGone] = useState(() => new Set());
  const tracks = audioTracks(run);
  const script = showScript ? run.texts[0] ?? "" : "";
  if (!tracks.length && !script.trim()) return null;
  return (
    <div className="ws-result">
      {tracks.map((track, i) => (
        <div key={track.url} className="ws-audio">
          {gone.has(track.url) ? (
            <GoneMedia>{t("tools:result.audioGone", "This audio is no longer available.")}</GoneMedia>
          ) : (
            <audio src={track.url} controls preload="metadata" aria-label={t("tools:result.audioAria", "{{name}} audio {{n}}", { name: tool.name, n: i + 1 })} onError={() => setGone((s) => new Set(s).add(track.url))} />
          )}
          <DownloadLink url={t.url} name={`${tool.slug}${tracks.length > 1 ? `-${i + 1}` : ""}.${extensionFor(t.mime, "mp3")}`} label={t("tools:result.downloadAudio", "Download audio")} />
        </div>
      ))}
      {script.trim() ? (
        <details className="ws-script" open={!tracks.length}>
          <summary className="ws-lbl">{t("tools:result.script", "Script")}</summary>
          <Markdown text={script} running={run.phase === "running"} />
        </details>
      ) : null}
      <ResultBar />
    </div>
  );
}
