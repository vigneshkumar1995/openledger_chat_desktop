"use client";

/**
 * A generated video: our loader until its first frame exists, then the
 * player at the video's own size; a notice if the file is gone.
 * ------------------------------------------------------------------
 * ⚠️ ONE COMPONENT FOR BOTH PLACES A FINISHED VIDEO IS DRAWN (2026-12-17).
 * It was thread.jsx's AssistantVideo. The live job card
 * (pending-media-jobs.jsx) used a bare <video>, so between "generated"
 * and "downloaded" the reader saw the browser's small default player
 * with its own spinner for several seconds (reff/video_loading.mov).
 * The job card now draws this too, so the wait reads as one loader:
 * generation card → "Loading video" → the video.
 */
import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { markMediaUnavailable } from "@/lib/chat/media-availability";
import { GenLoaderImage } from "./gen-loader-image";
import { OCTA_BOX } from "./gen-loader-octa";

/* Same cap as the thread's and the job card's other media. */
const MEDIA_CAP = "max-h-[min(32rem,70vh)]";

export function GeneratedVideo({ src }) {
  const { t } = useTranslation("chat");
  const [failed, setFailed] = useState(false);
  /**
   * Can this video actually be PAINTED yet?
   *
   * The generation loader stops at `status: "completed"`, which the route
   * writes before the file part — but the browser then has to download
   * several MB from /api/media before it has a single frame. Nothing
   * owned that interval, so the loader vanished and left an unsized empty
   * box for a few seconds: the blank gap.
   *
   * `loadeddata` (readyState >= 2) is the honest signal — a frame exists.
   * `canplay` is a second chance in case the first is missed.
   */
  const [ready, setReady] = useState(false);
  const videoRef = useRef(null);

  /**
   * A cached video may already be loaded before React attaches the
   * handlers above — reopening a conversation, or a re-render with the
   * same src. No event would fire then, and the loader would never
   * clear. Ask the element directly instead of waiting to be told.
   */
  useEffect(() => {
    const el = videoRef.current;
    if (el && el.readyState >= 2) setReady(true);
  }, [src]);

  if (failed) {
    return (
      <div className="mt-3 flex max-w-xl items-start gap-2.5 rounded-xl border border-line bg-sunken px-3.5 py-3 text-sm text-muted">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          {t(
            "thread.media.videoGone",
            "This video is no longer available. Generated videos are stored by the provider for a limited time only.",
          )}
        </span>
      </div>
    );
  }

  return (
    <div
      // While loading, the wrapper reserves EXACTLY the loader's
      // footprint (OCTA_BOX: square, up to 400px — the same constant as
      // media-progress-card.jsx, so the box never resizes between
      // generating and buffering). Once a frame exists the video sizes
      // itself again, so the finished video is not letterboxed.
      className={`group relative mt-3 ${ready ? "w-fit max-w-full" : `${OCTA_BOX} ${MEDIA_CAP}`
        }`}
    >
      {/*
        BUFFERING, NOT GENERATING.
        This slot used to render the generation card, which meant a video
        that had already been produced sat under the words "Generating
        video…" while it merely downloaded — the card reported the wrong
        state, and its progress bar reported a percentage that belonged
        to a job already finished. The loading animation says only what
        is true: something is on its way.
      */}
      {!ready && (
        <div className="absolute inset-0 isolate overflow-hidden rounded-xl border border-line bg-sunken">
          {/* See the image slot above — same loader, same reason, and
              the same label requirement. A centred square loader used
              to leave bare bands down both sides as well as above and
              below; this one covers. */}
          {/* The image loader since 2026-12-17 (was the Octa game), as the
              generation card. No bottom notice: the video is made, only
              downloading. */}
          <GenLoaderImage
            status={t("chat:loader.loadingVideo", "Loading video")}
            // eslint-disable-next-line i18n/no-hardcoded-text -- translated inside GenLoaderImage (KNOWN_LABELS); the artwork suite pins this literal
            label="Loading video"
            notice={false}
          />
        </div>
      )}
      {/* No <track>: the empty `<track kind="captions" />` that used to
          sit here had no `src`, so it supplied NO captions at all — its
          only effect was a "Captions" entry in Chrome's overflow menu.
          Nothing required it either; jsx-a11y/media-has-caption is not
          enabled in this config. Add a real track here if generated
          video ever gains a caption source. */}
      <video
        ref={videoRef}
        src={src}
        controls
        playsInline
        // MOUNTED WHILE HIDDEN, deliberately: `display: none` stops some
        // browsers fetching the media at all, so the loader would sit
        // there forever waiting for bytes nobody asked for.
        onLoadedData={() => setReady(true)}
        onCanPlay={() => setReady(true)}
        // Chrome builds its own overflow ("⋮") menu into native controls.
        // These strip every entry it can hold — Download, Playback speed,
        // Picture-in-Picture, Cast — and with nothing left to show, Chrome
        // renders no overflow button at all. Play/pause, scrubber, volume
        // and fullscreen are untouched.
        controlsList="nodownload noplaybackrate noremoteplayback"
        disablePictureInPicture
        onError={() => {
          setFailed(true);
          /**
           * Published, not just kept locally: the action row is a
           * SIBLING of this component and cannot see its state, so
           * without this it went on offering Download, Share and Share
           * to Community over the "no longer available" notice.
           */
          markMediaUnavailable(src);
        }}
        /*
          ⚠️ NO `w-full max-w-xl` HERE ANY MORE, AND THAT IS THE FIX.
          It pinned the element to 576px wide whatever the video's shape,
          and `object-contain` then letterboxed the real video inside
          that box — a 9:16 portrait arrived with black pillars either
          side, which is the "forced container ratio" this is meant to
          avoid. With maximums only, the element takes the video's own
          intrinsic ratio once metadata lands.

          `bg-black` went with it: there are no bars left to fill, and
          keeping it only risked a black flash before the first frame.
        */
        className={
          ready
            ? `max-w-full ${MEDIA_CAP} rounded-xl border border-line object-contain`
            : "absolute inset-0 h-full w-full opacity-0"
        }
      />
    </div>
  );
}
