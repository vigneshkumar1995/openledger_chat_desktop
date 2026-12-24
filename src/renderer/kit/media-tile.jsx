/** What a file looks like in a grid, a row or the details panel, and how the viewer is told about it. */
import { useRef, useState } from "react";
import { FileSpreadsheet, FileText, Film, Image as ImageIcon, Music, Play, Presentation } from "lucide-react";
import { Picture } from "./page";

const GLYPHS = { image: ImageIcon, video: Film, audio: Music, slides: Presentation, sheet: FileSpreadsheet };
export const Glyph = ({ kind, ...rest }) => {
  const Icon = GLYPHS[kind] ?? FileText;
  return <Icon aria-hidden {...rest} />;
};

/** A sheet of paper with its type on it, for anything that has no picture of its own. */
export const Paper = ({ kind, label }) => <span className="kit-paper" data-kind={kind} data-testid="paper"><Glyph kind={kind} />{label ? <b>{label}</b> : null}</span>;

/** A video's first frame; it plays without sound while the pointer is on it. */
export function VideoStill({ src, poster, live = true, fallback, onSize, ...rest }) {
  const video = useRef(null);
  const [failed, setFailed] = useState(null);
  if (failed === src) return fallback ?? <Paper kind="video" />;
  return (
    <span
      className="kit-still"
      onPointerEnter={() => live && video.current?.play().catch(() => {})}
      onPointerLeave={() => {
        if (!video.current) return;
        video.current.pause();
        video.current.currentTime = 0.1;
      }}
    >
      {/* #t asks for the first frame. Nothing more is fetched until it plays. */}
      <video ref={video} src={`${src}#t=0.1`} poster={poster ?? undefined} muted loop playsInline preload="metadata" aria-hidden tabIndex={-1} onError={() => setFailed(src)} onLoadedMetadata={(e) => onSize?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} {...rest} />
      <span className="kit-badge" aria-hidden><Play /></span>
    </span>
  );
}
export function Thumb({ item, live, onSize }) {
  if (item.kind === "image") return <Picture src={item.url} onSize={onSize} fallback={<Paper kind="image" />} />;
  if (item.kind === "video") return <VideoStill src={item.url} poster={item.poster} live={live} onSize={onSize} />;
  return <Paper kind={item.glyph ?? item.kind} label={item.label} />;
}
