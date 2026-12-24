/**
 * MediaProgressCard — loading / processing UI for image + video generation.
 * ------------------------------------------------------------------
 * Used while the gateway is queued / in_progress, and for the initial
 * empty assistant message before the first progress data part arrives.
 *
 *     ┌──────────────────────────────────────────┐
 *     │                                          │
 *     │                  ( 3% )                  │
 *     │                                          │
 *     │     Standby, we're generating your       │
 *     │              creation…                   │
 *     │            ~8m remaining                 │
 *     └──────────────────────────────────────────┘
 *
 * ⚠️ THE PANEL IS THE WHOLE LOADING STATE, DELIBERATELY. It used to share
 * the job with a spinner, a label and a running timer in the message
 * header, plus an action row offering Copy and Regenerate on a turn that
 * had produced nothing yet. Four things describing one wait, and two
 * buttons that could not do anything useful. The header and the row now
 * stand down for the duration (see useMediaGenerationInFlight below) and
 * this says everything: what is happening, how far along, how much
 * longer.
 *
 * When the user hits Stop, the message leaves `running` — the renderer
 * hides this card immediately so it never stays stuck.
 */

"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuiState } from "@assistant-ui/react";
import { modelStore, useSelectedModelEntry } from "@/lib/chat/model-store";
import { placeholderCountFor } from "@/lib/chat/media-placeholders";
import { OCTA_BOX } from "./gen-loader-octa";
import { GenLoaderImage } from "./gen-loader-image";
import { noteImageGenerationWait } from "./image-reveal";
import { useTranslation } from "react-i18next";

/**
 * ⚠️ THE GATEWAY SENDS NO ETA, so this is OUR estimate, from percent and
 * elapsed time — and the "~" is not decoration. Early on it is wildly
 * wrong (3% of a job that has barely started extrapolates to anything),
 * which is why the caller withholds it until there is enough signal.
 */
function formatRemaining(t, ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const seconds = Math.round(ms / 1000);
  if (seconds < 45) {
    return t("chat:progress.remainingSeconds", "~{{seconds}}s remaining", { seconds: Math.max(5, Math.round(seconds / 5) * 5) });
  }
  const minutes = Math.round(seconds / 60);
  return t("chat:progress.remainingMinutes", "~{{minutes}}m remaining", { minutes: Math.max(1, minutes) });
}

/**
 * @param {object} props
 * @param {"image"|"video"} [props.kind="video"]
 * @param {string} [props.status="generating"]
 * @param {number|null} [props.progress]
 * @param {number|null} [props.remainingMs] estimated time left, or null
 *   when there is not yet enough signal to guess honestly
 */
export function MediaProgressCard({
  kind = "video",
  status = "generating",
  progress = null,
  remainingMs = null,
}) {
  const { t } = useTranslation("chat");
  const isImage = kind === "image";
  /* A picture arriving shortly after this was on screen is revealed by
     the loader (image-reveal.jsx); an old conversation's are not. */
  useEffect(() => {
    if (!isImage) return undefined;
    noteImageGenerationWait();
    return () => noteImageGenerationWait();
  }, [isImage]);
  // Hide once the job finishes — the file part renders in its place.
  if (status === "completed" || status === "cancelled") return null;

  /**
   * ⚠️ ZERO IS TREATED AS "NOT REPORTED YET", NOT AS A READING. A queued
   * job reports progress: 0, and a bare "0%" printed under the animation
   * reads as a job that has stalled — the opposite of what a queue
   * means. The animation alone says "starting"; the number appears the
   * moment there is one worth showing.
   */
  const raw =
    typeof progress === "number" && Number.isFinite(progress)
      ? Math.max(0, Math.min(100, Math.round(progress)))
      : null;
  const pct = raw === 0 ? null : raw;

  const failed = status === "failed";
  // Width must drive the box — a `max-h` on a fixed-ratio box shrinks
  // the width too and leaves empty space beside the placeholder, which
  // is why this card sets no height cap of its own.
  /* ⚠️ SQUARE AND AT MOST 400px, IMAGE AND VIDEO ALIKE (2026-12-16,
     reff/prethvi/octa-loader.zip). The Octa game is laid out for a
     square box (its preview is min(400px, 94vw), 1:1); the 576px card
     read as too large, and the old 4/3 video box only clipped the game.
     ⚠️ thread.jsx's two BUFFERING wrappers (image and video) use the
     same OCTA_BOX classes, so generation → download stays one
     continuous box. Change it there (one constant), never here alone. */

  /**
   * ⚠️ MEASURED IN AN EFFECT, NOT HERE. `Date.now()` is impure and the
   * purity lint rejects it in a render body — rightly, since a component
   * that re-renders for an unrelated reason would silently produce a
   * different estimate. GenerationLoader takes the reading when a new
   * percentage arrives and passes the result down.
   */
  const remaining = formatRemaining(t, remainingMs);

  /**
   * ⚠️ THE PERCENTAGE MOVED OUT OF THE DIAL, IT DID NOT GO AWAY. The
   * animation covers the card now, so there is no ring centre left to
   * print it in — but video generation really does report progress, and
   * silently dropping it would have been a regression dressed up as a
   * restyle. It joins the ETA on one line instead ("42% · ~8m
   * remaining"), and shows either half alone when that is all there is.
   */
  const meta = [pct == null ? null : `${pct}%`, remaining]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      /* `isolate`: Safari can fail to clip a canvas to a rounded
         overflow-hidden box without its own stacking context. */
      className={`relative isolate mt-1 overflow-hidden rounded-2xl border border-line bg-surface ${OCTA_BOX}`}
      role="status"
      aria-live="polite"
      aria-busy={!failed}
      aria-label={failed ? t("chat:progress.failedAria", "Generation failed. Please try again.") : t("chat:progress.creatingAria", "Creating your content")}
    >
      {failed ? (
        <>
          {/* The soft corner wash from the reference — kept for the
              failed state ALONE, where it is the only thing filling the
              card. Purely decorative and pointer-transparent, so it
              never intercepts a click. */}
          <div
            className="pointer-events-none absolute inset-0 opacity-70"
            style={{
              background:
                "radial-gradient(120% 120% at 85% 8%, var(--color-raised) 0%, transparent 55%)," +
                "radial-gradient(110% 110% at 10% 95%, var(--color-raised) 0%, transparent 50%)",
            }}
            aria-hidden
          />
          <div className="relative flex h-full w-full items-center justify-center px-6 text-center">
            <p className="text-[15px] text-muted">
              {t("chat:progress.failed", "Something went wrong. Please try again.")}
            </p>
          </div>
        </>
      ) : (
        <>
          {/* ⚠️ THE ARCADE LOADER (2026-12-12), EDGE TO EDGE. It replaced
              the magnet loader here and in thread.jsx's buffering
              overlays; the Studio panel keeps the magnet. See
              gen-loader-octa.jsx. No `label` — the card itself is the
              live region announcing this.

              ⚠️ THE OPAQUE TEXT BAND WENT WITH THE MAGNET. The game draws
              its own status line, Play button and bottom notice in the
              space the band covered, so the band would have hidden the
              game's controls. The "42% · ~8m remaining" line did NOT go
              away: it is passed in as `meta` and drawn by the game, and
              the real percentage drives its top bar. With no reading
              (image jobs report none) the bar slides instead of
              inventing a number. */}
          <div className="absolute inset-0 rounded-[inherit]" data-media-progress-meta={meta || undefined}>
            {/* ⚠️ THE FUSION LOADER FOR IMAGE AND VIDEO (gen-loader-image.jsx):
                images since 2026-12-16, video since 2026-12-17 (it was the
                Octa game). The pill shows the real state and, when the job
                reports one, the percentage / estimate (the reference's
                timed steps were declined). No reveal for video: the
                finished video replaces the card, as before. */}
            <GenLoaderImage
              status={[
                status === "queued"
                  ? t("chat:loader.image.queued", "Waiting to start")
                  : isImage
                    ? t("chat:loader.image.creating", "Creating image")
                    : t("chat:loader.video.creating", "Creating video"),
                meta,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          </div>
          {/* Canvas text is invisible to screen readers; the percentage
              and estimate were announced as text before, so they still
              are. */}
          {meta ? <span className="sr-only">{meta}</span> : null}
        </>
      )}
    </div>
  );
}

/**
 * The data part this module owns.
 *
 * The route streams `type: "data-media-progress"`, and assistant-ui
 * normalises that into a part of type `"data"` whose `name` is the
 * suffix — so the transport type and the part name are NOT the same
 * string. Exported because several places have to agree on it.
 */
export const MEDIA_PROGRESS_PART = "media-progress";

/**
 * Registered for `data-media-progress`, and deliberately renders NOTHING.
 *
 * ⚠️ EVERY progress event is its OWN data part — they accumulate on the
 * message, they do not replace one another. A real video generation
 * emits queued, then one in_progress per poll, then completed, so a
 * per-part renderer drew a fresh card for each of them and only the
 * `completed` one ever hid itself. The result was a column of identical
 * cards appearing one after another — the duplicate loader.
 *
 * The card is now rendered ONCE per message by GenerationLoader. This
 * stays registered so assistant-ui has a renderer for the part and does
 * not fall back to anything of its own.
 */
export function MediaProgressDataPart() {
  return null;
}

/**
 * Is THIS message currently generating media?
 *
 * ⚠️ ONE ANSWER, SHARED, BECAUSE THREE COMPONENTS ACT ON IT. The loader
 * shows itself, the message header hides its spinner/label/timer, and
 * the action row hides entirely. Computed separately in each, they would
 * drift and the reader would get a row of buttons over a panel that says
 * the answer does not exist yet — which is exactly what this replaced.
 *
 * True only while the turn is RUNNING, has reported progress, and has no
 * renderable media yet. The moment a file part lands this goes false in
 * the same render that the media appears, so nothing flickers between.
 */
export function useMediaGenerationInFlight() {
  const status = useAuiState((s) => s.message.status);
  const content = useAuiState((s) => s.message.content);
  const placeholderKind = useMediaPlaceholderKind();
  return readGeneration(status, content).inFlight || Boolean(placeholderKind);
}

/**
 * The window BEFORE the first progress part: a media turn that has
 * started but has not reported anything yet.
 *
 * ⚠️ THIS WINDOW IS WHY THE HOOK ABOVE IS NOT JUST `inFlight`. The panel
 * is on screen for this stretch too — a video job waits on the gateway's
 * create call before its first poll — but there is no progress part yet
 * to detect it by, so the kind comes from the SELECTED MODEL instead.
 * Measured without this: the panel appeared while the header still read
 * "Crafting your video · 3.20s" and the row still offered Copy and
 * Regenerate, for the first second or so of every generation.
 *
 * Exported so AssistantWorking (thread.jsx) renders the placeholder from
 * the SAME answer the header and the action row hide themselves on.
 * Computed twice, they drift, and the drift is invisible until it is on
 * screen.
 *
 * @returns {"image"|"video"|null}
 */
export function useMediaPlaceholderKind() {
  const status = useAuiState((s) => s.message.status);
  const content = useAuiState((s) => s.message.content);
  const selected = useSelectedModelEntry();

  const parts = content || [];
  const running = status?.type === "running";
  const hasText = parts.some((p) => p?.type === "text" && Boolean(p.text?.trim()));
  /**
   * ⚠️ The part type is "data", NOT "data-media-progress". The route
   * streams `data-<name>` over the wire, but assistant-ui splits that
   * into `{ type: "data", name: "media-progress" }` before it reaches
   * the message — testing for a "data-" PREFIX never matches, which once
   * put two progress cards on screen at the same time.
   */
  const hasOutput = parts.some(
    (p) =>
      p?.type === "file" ||
      p?.type === "image" ||
      (p?.type === "data" && p.name === MEDIA_PROGRESS_PART),
  );

  if (!running || hasText || hasOutput) return null;
  return selected?.kind === "image" || selected?.kind === "video" ? selected.kind : null;
}

/**
 * How many placeholders a running IMAGE generation should show.
 *
 * ⚠️ ONE CARD USED TO STAND IN FOR ALL OF THEM. Asking for four images
 * showed a single loader, so the wait said nothing about how much was
 * coming and the grid appeared all at once at the end — the layout
 * jumped from one box to four.
 *
 * ⚠️ READ FROM LIVE COMPOSER STATE, NOT SNAPSHOTTED AT SEND. That is
 * deliberate consistency rather than laziness: useMediaPlaceholderKind
 * above already derives the KIND from the currently selected model the
 * same way. Snapshotting one and not the other is how a video loader
 * ends up counting images.
 *
 * Video has no count, and anything unexpected falls back to one — a
 * single placeholder is never wrong, only incomplete.
 *
 * @returns {number} at least 1
 */
export function useMediaPlaceholderCount() {
  const options = useSyncExternalStore(
    modelStore.subscribe,
    modelStore.getOptions,
    () => EMPTY_OPTIONS,
  );
  return placeholderCountFor(options);
}


/* useSyncExternalStore compares server snapshots by identity, so this
   must be a stable reference rather than a fresh {} per call. */
const EMPTY_OPTIONS = {};

/** Shared derivation for the hook and the loader — see the hook's note. */
function readGeneration(status, content) {
  const parts = content || [];
  const hasMedia = parts.some(
    (part) =>
      part?.type === "file" &&
      /^(image|video)\//i.test(part.mimeType || part.mediaType || ""),
  );

  // Latest wins — earlier updates are stale, not additional.
  let latest = null;
  for (const part of parts) {
    if (part?.type === "data" && part.name === MEDIA_PROGRESS_PART && part.data) {
      latest = part.data;
    }
  }

  const isRunning = status?.type === "running";
  return {
    latest,
    hasMedia,
    isRunning,
    wasCancelled: status?.type === "incomplete" && status?.reason === "cancelled",
    inFlight: Boolean(isRunning && latest && !hasMedia),
  };
}

/**
 * THE loader for a generation — exactly one per message.
 *
 * Owned by the message rather than by any single progress event, which
 * is what makes it continuous:
 *
 *   • it reads the LATEST media-progress part, so the stream of queued /
 *     in_progress / completed updates moves one card instead of adding
 *     one card per update;
 *   • `completed` does NOT hide it. That status means the JOB finished,
 *     not that the picture is on screen — hiding there left a hole until
 *     the file part arrived and AssistantVideo took over;
 *   • it hides the moment the message HAS a renderable media part, which
 *     is the same render in which AssistantVideo appears. So the handover
 *     has no frame with two loaders and none with neither.
 */
export function GenerationLoader() {
  const { t } = useTranslation("chat");
  const status = useAuiState((s) => s.message.status);
  const content = useAuiState((s) => s.message.content);

  /**
   * The highest percentage this message has shown.
   *
   * ⚠️ PROGRESS MUST ONLY EVER MOVE FORWARD. Two things made it look
   * like it reset:
   *
   *   • the provider omits `progress` on some polls, and a null flips
   *     the card to its INDETERMINATE state — a spinning arc with no
   *     number, which reads as starting over;
   *   • the reported number itself can go backwards (50 then 40).
   *
   * Holding the high-water mark fixes both. It lives on this component,
   * which is per assistant message, so a new generation — a new message
   * — starts from nothing rather than inheriting a stale number.
   *
   * State adjusted DURING RENDER rather than a ref: reading or writing a
   * ref in render is a lint error here (and has caused real bugs), while
   * this is React's documented pattern for deriving state from a changed
   * input. React re-renders immediately with the corrected value, so the
   * ring never paints the lower number even for a frame.
   */
  const [highWater, setHighWater] = useState(null);
  /** When this turn began, for the remaining-time estimate. */
  const [startedAt] = useState(() => Date.now());
  /** Bumped by the interval below; the estimate is derived from it. */
  const [now, setNow] = useState(null);

  const { latest, hasMedia, isRunning, wasCancelled } = readGeneration(status, content);

  const reported =
    latest && typeof latest.progress === "number" && Number.isFinite(latest.progress)
      ? Math.max(0, Math.min(100, Math.round(latest.progress)))
      : null;

  // Rises, never falls; a missing reading holds the last one rather than
  // dropping back to the indeterminate arc.
  if (reported !== null && (highWater === null || reported > highWater)) {
    setHighWater(reported);
  }
  const progress =
    reported !== null && (highWater === null || reported > highWater)
      ? reported
      : highWater;

  /**
   * A ticking clock, so the estimate counts DOWN between polls instead of
   * freezing at whatever it was when the last percentage arrived — a
   * video job can go a minute between updates, and a stuck "~8m" through
   * all of it reads as a stalled job.
   *
   * ⚠️ THE TIMER IS THE ONLY HONEST WAY TO DO THIS HERE. `Date.now()` in
   * a render body is impure (the purity lint rejects it, rightly: an
   * unrelated re-render would silently change the number), and setting
   * state synchronously in an effect is a cascading render. Subscribing
   * to an external source and setting state from ITS callback is the one
   * shape that is both correct and sanctioned.
   *
   * ⚠️ MUST RUN BEFORE THE EARLY RETURNS BELOW — a hook after a
   * conditional return changes hook order between renders.
   */
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(id);
  }, []);

  /**
   * Withheld below 2%, or in the first few seconds: extrapolating from
   * "3% after two seconds" produces a number ("~4h") that is noise
   * wearing a suit. Showing nothing is more honest.
   */
  const elapsed = (now ?? startedAt) - startedAt;
  const remainingMs =
    progress != null && progress >= 2 && progress < 100 && elapsed > 4000
      ? (elapsed * (100 - progress)) / progress
      : null;

  if (hasMedia || !latest) return null;

  if (!isRunning) {
    if (wasCancelled) {
      return (
        <p className="py-1 text-sm text-muted" role="status">
          {t("chat:mediaJobs.stopped", "Generation stopped.")}
        </p>
      );
    }
    // Finished with no media — a failure, which ErrorPrimitive reports.
    return null;
  }

  const kind = latest.kind === "image" ? "image" : "video";
  const raw = typeof latest.status === "string" ? latest.status : "generating";
  // See above: the job being done is not the picture being visible.
  const shown = raw === "completed" ? "generating" : raw;

  return (
    <MediaProgressCard
      kind={kind}
      status={shown}
      progress={progress}
      remainingMs={remainingMs}
    />
  );
}
