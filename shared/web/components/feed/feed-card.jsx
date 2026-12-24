/**
 * Feed card — one image or video tile in the masonry grid.
 * ------------------------------------------------------------------
 * Height is intentionally NOT fixed: the media's own aspect ratio sets
 * it, which is what makes the masonry columns interesting. A fixed
 * aspect would crop portrait and ultra-wide generations alike.
 *
 * No like/prompt/author UI — the API supplies none of that data. See
 * lib/feed/adapt.js.
 */

"use client";

import { memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ImageIcon, Minimize2, Play, Volume2, VolumeX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { relativeTime } from "@/lib/feed/adapt";
import { MediaActions } from "./media-actions";
import { feedAudio, useFeedAudible } from "@/lib/feed/feed-audio";
// Same "phone or tablet" test as the chat inputs: touch first, no hover.
import { useEnterInsertsNewline as useTouchFirst } from "@/lib/ui/enter-sends";

/** Fraction of the tile that must be visible before a video plays. */
const PLAY_THRESHOLD = 0.25;

/** On a phone, how long a tap keeps a video's icons up. */
const REVEAL_MS = 3000;

export const FeedCard = memo(function FeedCard({ item, onZoom, onMeasure, onRatio }) {
  const { t } = useTranslation("explore");
  const locale = useIntlLocale();
  const isVideo = item.kind === "video";
  const ref = useRef(null);
  const videoApi = useRef(null);
  const audible = useFeedAudible(item.id);

  /* Phones have no hover (user, 2026-12-18): a tap on a video shows its
     icons, a second tap hides them, and they go by themselves after
     REVEAL_MS. Using an icon keeps them up. Desktop keeps the hover;
     images keep "tap opens the preview". */
  const touchFirst = useTouchFirst();
  const tapReveal = isVideo && touchFirst;
  const [revealed, setRevealed] = useState(false);
  const hideTimer = useRef(null);
  const reveal = useCallback(() => {
    clearTimeout(hideTimer.current);
    setRevealed(true);
    hideTimer.current = setTimeout(() => setRevealed(false), REVEAL_MS);
  }, []);
  const toggleReveal = useCallback(() => {
    // A tap in full screen (play/pause, its buttons) is not about the card.
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    if (revealed) {
      clearTimeout(hideTimer.current);
      setRevealed(false);
    } else reveal();
  }, [revealed, reveal]);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  /**
   * Report the tile's real height to the masonry.
   *
   * ⚠️ A ResizeObserver, NOT an onLoad handler. The height settles in
   * more than one step — skeleton, then decoded media, then any layout
   * the hover chrome forces — and only the last one is the number the
   * column totals need. It never moves this card; it only informs where
   * LATER cards go. See lib/feed/placement.js.
   */
  useEffect(() => {
    const el = ref.current;
    if (!el || !onMeasure || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) onMeasure(item.id, h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [item.id, onMeasure]);

  return (
    <article
      ref={ref}
      className="group relative mb-4 block w-full break-inside-avoid overflow-hidden rounded-[16px] border border-line-subtle/40 bg-surface transition-all duration-300 hover:border-line hover:shadow-xl"
      // Only images open on a card click. A video has its own buttons
      // (sound, full screen) on the tile, so it zooms from the explicit
      // button instead.
      onClick={isVideo ? (tapReveal ? toggleReveal : undefined) : () => onZoom(item)}
    >
      {isVideo
        ? <FeedVideo item={item} onRatio={onRatio} apiRef={videoApi} />
        : <FeedImage item={item} onZoom={onZoom} onRatio={onRatio} />}

      {/* Overlay: pointer-events-none so it never swallows clicks meant
          for the media underneath (a video's buttons sit above it). */}
      {/* ⚠️ On a phone, NOT group-hover: a tap leaves :hover stuck on
          the card, and the icons would never go away again. Hidden icons
          are also not tappable there, so no unseen button fires. */}
      <div
        data-feed-overlay
        className={`pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-black/30 p-3 transition-opacity duration-300 ${
          tapReveal ? (revealed ? "opacity-100" : "opacity-0") : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <div
          className={`${tapReveal && !revealed ? "pointer-events-none" : "pointer-events-auto"} flex justify-end`}
          onClickCapture={tapReveal ? reveal : undefined}
        >
          {/* On a video: its sound is the first icon (one audible video in the
              feed, lib/feed/feed-audio.js), and "View full size" is real full
              screen, landscape for wide videos (user, 2026-12-18). */}
          <MediaActions
            url={item.url}
            kind={item.kind}
            onZoom={isVideo ? () => videoApi.current?.toggleFullscreen() : () => onZoom(item)}
            sound={isVideo ? { audible, onToggle: () => feedAudio.toggle(item.id) } : null}
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
            {isVideo ? <Play className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
            {isVideo ? t("feed.card.video", "Video") : t("feed.card.image", "Image")}
          </span>
          {item.createdAt && (
            <time
              dateTime={item.createdAt}
              title={new Date(item.createdAt).toLocaleString(locale)}
              className="rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md"
            >
              {relativeTime(item.createdAt)}
            </time>
          )}
        </div>
      </div>
    </article>
  );
});

function FeedImage({ item, onZoom, onRatio }) {
  const { t } = useTranslation("explore");
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  if (failed) return <MediaUnavailable label={t("feed.card.imageUnavailable", "Image unavailable")} />;

  return (
    // min-height only while loading: an <img> with no bytes yet is 0px
    // tall, which would collapse the card and the skeleton with it. Once
    // loaded, the image's own aspect ratio takes over — that variety is
    // what makes the masonry columns work.
    <div className={`relative w-full ${loaded ? "" : "min-h-[220px]"}`}>
      {!loaded && <div className="absolute inset-0 animate-pulse bg-raised" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary-origin feed media, not a known-size local asset */}
      <img
        src={item.url}
        alt={t("feed.card.imageAlt", "Generated image")}
        loading="lazy"
        decoding="async"
        onLoad={(e) => {
          setLoaded(true);
          /* The proportions, kept for the rest of the session so this
             tile is placed from fact rather than a guess next time. */
          onRatio?.(item.url, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
        }}
        onError={() => setFailed(true)}
        onClick={() => onZoom(item)}
        // NEVER `hidden` while loading: a display:none image with
        // loading="lazy" is never fetched, so onLoad never fires and it
        // stays hidden forever. Fade it in instead.
        className={`block h-auto w-full cursor-zoom-in transition-all duration-500 group-hover:scale-[1.03] ${
          loaded ? "opacity-100" : "opacity-0"
        }`}
      />
    </div>
  );
}

/**
 * Autoplaying and muted, with no native controls (user, 2026-12-18): a
 * custom mute/unmute button and a full-screen button instead.
 *
 * Playback is driven by an IntersectionObserver rather than the `autoplay`
 * attribute: a feed can hold dozens of clips, and letting every one of
 * them decode at once stalls low-end devices and burns mobile data. Only
 * what is on screen plays. Every visible video keeps playing on its own;
 * only the SOUND is shared — at most one video is audible at a time
 * (lib/feed/feed-audio.js).
 */
function FeedVideo({ item, onRatio, apiRef }) {
  const { t } = useTranslation("explore");
  const ref = useRef(null);
  const frameRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState(false);
  const [paused, setPaused] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const scrubbing = useRef(false);
  const audible = useFeedAudible(item.id);

  /* Sound refused (autoplay policy, e.g. after scrolling back on a phone):
     keep the video playing, muted, and say so on its button. */
  const playMutedInstead = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = true;
    feedAudio.mute(item.id);
    el.play().catch(() => {});
  }, [item.id]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        // In full screen the reader drives play/pause (click, Space); a
        // layout change there must neither resume nor pause it.
        if (isFullscreen(frameRef.current)) return;
        if (entry.isIntersecting) {
          // Autoplay can still be refused (e.g. a data-saver setting);
          // that is not an error worth surfacing.
          el.play().catch(() => {
            if (!el.muted) playMutedInstead();
          });
        } else if (!isFullscreen(frameRef.current)) {
          // A video in full screen is the one being watched; never pause it.
          el.pause();
        }
      },
      { threshold: PLAY_THRESHOLD },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [playMutedInstead]);

  /* ⚠️ THE PROPERTY, NOT THE ATTRIBUTE. React only sets `muted` on the
     first render, so the shared store drives the element directly. */
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = !audible;
    if (audible && el.paused) el.play().catch(playMutedInstead);
  }, [audible, playMutedInstead]);

  /* Full screen ends however the reader leaves it (button, Esc, the back
     gesture): follow the document, and release the orientation lock. */
  /* ⚠️ ONLY THE TILE THAT WAS IN FULL SCREEN releases the lock. Every
     tile hears every fullscreenchange; when one video goes full screen the
     others hear "not me" — had they unlocked, they would undo the
     landscape lock the moment it was taken. */
  useEffect(() => {
    let wasFull = false;
    const onChange = () => {
      const now = isFullscreen(frameRef.current);
      setFull(now);
      if (wasFull && !now) {
        unlockOrientation();
        // Back in the feed, silent again — as closing the old preview was.
        feedAudio.mute(item.id);
        // …and playing again if it was paused in full screen, so the feed
        // keeps its usual autoplay (the observer pauses it if off screen).
        const el = ref.current;
        if (el?.paused) el.play().catch(() => {});
      }
      wasFull = now;
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, [item.id]);

  /* Full screen only (user, 2026-12-18): a click on the video, or Space,
     plays and pauses it. In the feed a click on a video does nothing. */
  /* Drag or tap the timeline (user, 2026-12-18): a playing video keeps
     playing from there, a paused one stays paused. */
  const seekTo = useCallback((t) => {
    const el = ref.current;
    if (!el) return;
    const end = Number.isFinite(el.duration) ? el.duration : 0;
    const next = Math.min(Math.max(0, t), end);
    el.currentTime = next;
    setTime(next);
  }, []);

  const togglePlay = useCallback(() => {
    const el = ref.current;
    if (!el || !isFullscreen(frameRef.current)) return;
    if (el.paused) el.play().catch(playMutedInstead);
    else el.pause();
  }, [playMutedInstead]);

  useEffect(() => {
    if (!full) return undefined;
    const onKey = (e) => {
      const el = ref.current;
      // ← / → jump 5 s (also on the seek bar, instead of its own tiny step).
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && el) {
        if (e.target instanceof HTMLElement && e.target.closest("textarea, [contenteditable], input:not([data-feed-seek])")) return;
        e.preventDefault();
        seekTo(el.currentTime + (e.key === "ArrowRight" ? SEEK_STEP : -SEEK_STEP));
        return;
      }
      if (e.key !== " " || e.repeat) return;
      if (e.target instanceof HTMLElement && e.target.closest("button, input, textarea, [contenteditable]")) return;
      e.preventDefault();
      togglePlay();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full, togglePlay, seekTo]);

  /* The timeline follows the video every frame, in full screen only (the
     feed never pays for it). While the reader drags, the bar follows the
     finger instead. */
  useEffect(() => {
    if (!full) return undefined;
    let raf = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        if (Number.isFinite(el.duration)) setDuration(el.duration);
        if (!scrubbing.current) setTime(el.currentTime);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [full]);

  const toggleFullscreen = async () => {
    const frame = frameRef.current;
    const video = ref.current;
    if (!frame || !video) return;
    if (isFullscreen(frame)) {
      await (document.exitFullscreen?.() ?? document.webkitExitFullscreen?.())?.catch?.(() => {});
      return;
    }
    /* Full screen plays WITH sound, as the old "View full size" preview
       did (user, 2026-12-18): this video takes the feed's one sound.
       Inside the click, so the browser allows it. */
    video.muted = false;
    feedAudio.give(item.id);
    if (frame.requestFullscreen || frame.webkitRequestFullscreen) {
      try {
        await (frame.requestFullscreen ? frame.requestFullscreen({ navigationUI: "hide" }) : frame.webkitRequestFullscreen());
      } catch {
        return;
      }
      // Wide videos turn the phone to landscape; portrait and square stay
      // upright (user, 2026-12-18). Browsers without a lock skip it.
      if (video.videoWidth > video.videoHeight) lockLandscape();
      return;
    }
    // iPhone Safari: only its own player can go full screen.
    video.webkitEnterFullscreen?.();
  };

  // The card's "View full size" icon drives this (FeedCard, below).
  useImperativeHandle(apiRef, () => ({ toggleFullscreen }));

  if (failed) return <MediaUnavailable label={t("feed.card.videoUnavailable", "Video unavailable")} />;

  const muteLabel = audible ? t("feed.video.mute", "Mute video") : t("feed.video.unmute", "Unmute video");
  const exitLabel = t("feed.video.exitFullscreen", "Exit full screen");
  const seekLabel = t("feed.video.seek", "Seek");
  const progress = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;

  return (
    <div ref={frameRef} data-feed-video-frame className={full ? "flex h-full w-full items-center justify-center bg-black" : "relative"}>
      <video
        ref={ref}
        src={item.url}
        // muted + playsInline are what make autoplay permissible at all.
        muted
        loop
        playsInline
        preload="metadata"
        controls={false}
        // No overflow menu — see components/chat/thread.jsx.
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        onError={() => setFailed(true)}
        onClick={full ? togglePlay : undefined}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        /**
         * ⚠️ VIDEOS REPORT THEIR PROPORTIONS TOO. Only FeedImage did,
         * so every video was placed on the flat default ratio forever and
         * the masonry could never learn its real shape. `preload=
         * "metadata"` above is what makes this fire without downloading
         * the video. Caught by a sabotage that made the measured-height
         * feedback a no-op and still passed, because the fixture was all
         * images and nothing else depended on it.
         */
        onLoadedMetadata={(e) =>
          onRatio?.(item.url, e.currentTarget.videoWidth, e.currentTarget.videoHeight)
        }
        className={full ? "max-h-full max-w-full cursor-pointer object-contain" : "block h-auto w-full"}
      />
      {/* Paused in full screen: say so, and that a click resumes. Click-
          through (pointer-events-none), so the click lands on the video. */}
      {full && paused ? (
        <span aria-hidden data-feed-paused className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="grid h-16 w-16 place-items-center rounded-full border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-md">
            <Play className="ml-1 h-7 w-7" fill="currentColor" />
          </span>
        </span>
      ) : null}
      {/* Only in full screen, where the card's hover icons are not shown:
          a way out, and the sound. In the feed, both live in the card's
          own hover list (./media-actions.jsx) — user, 2026-12-18. */}
      {full ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-4 pb-5 pt-14 sm:px-6 sm:pb-6">
          <span data-feed-time className="shrink-0 text-xs tabular-nums text-white/90">
            {formatTime(time)} / {formatTime(duration)}
          </span>
          {/* The look is drawn; the interaction is a real range input laid
              over it (invisible), so drag, tap, touch and keyboard all come
              from the browser. */}
          <div className="pointer-events-auto relative flex h-6 min-w-0 flex-1 items-center">
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/25">
              <div data-feed-progress className="h-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
              style={{ left: `${progress}%` }}
            />
            <input
              type="range"
              data-feed-seek
              aria-label={seekLabel}
              aria-valuetext={`${formatTime(time)} / ${formatTime(duration)}`}
              min={0}
              max={duration || 0}
              step="any"
              value={Math.min(time, duration || 0)}
              onPointerDown={() => {
                scrubbing.current = true;
              }}
              onPointerUp={() => {
                scrubbing.current = false;
              }}
              onPointerCancel={() => {
                scrubbing.current = false;
              }}
              onChange={(e) => seekTo(Number(e.target.value))}
              className="absolute inset-x-0 -inset-y-2 h-10 w-full cursor-pointer opacity-0"
            />
          </div>
          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-feed-mute
            aria-pressed={audible}
            aria-label={muteLabel}
            title={muteLabel}
            onClick={() => feedAudio.toggle(item.id)}
            className={`${CONTROL} ${audible ? "text-accent" : ""}`}
          >
            {audible ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
          </button>
          <button type="button" data-feed-exit-fullscreen aria-label={exitLabel} title={exitLabel} onClick={toggleFullscreen} className={CONTROL}>
            <Minimize2 className="h-4 w-4" aria-hidden />
          </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* The card's hover icons (./media-actions.jsx ActionButton), one size up for full screen. */
const CONTROL =
  "grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-md transition hover:bg-black/70";

/** ← / → in full screen jump this many seconds. */
const SEEK_STEP = 5;

/** 75.4 → "1:15"; unknown → "0:00". */
function formatTime(sec) {
  const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Is this element (or the document) in full screen? */
function isFullscreen(el) {
  if (typeof document === "undefined" || !el) return false;
  const current = document.fullscreenElement || document.webkitFullscreenElement;
  return Boolean(current) && (current === el || el.contains(current));
}

function lockLandscape() {
  try {
    screen.orientation?.lock?.("landscape")?.catch?.(() => {});
  } catch {
    /* not supported here */
  }
}

function unlockOrientation() {
  try {
    screen.orientation?.unlock?.();
  } catch {
    /* not supported here */
  }
}

function MediaUnavailable({ label }) {
  return (
    <div className="grid aspect-[4/3] w-full place-items-center bg-raised px-4 text-center text-xs text-muted">
      {label}
    </div>
  );
}
