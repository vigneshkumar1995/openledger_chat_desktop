"use client";

/**
 * An async media job in chat or a team chat (R1 §3.3/§3.6): music, a
 * podcast, finishing a video, a slow picture operation.
 *
 * Two ways in:
 *   - own-confirm: the agent proposes a paid job and sends its quote
 *     (`quote_id`, `price_usd`); the card shows the price and Start / Skip,
 *     and nothing runs until Start (M9).
 *   - an agent proposal in chat (`status: "quoted"`, `op`, `input`,
 *     `price_usd`/`max_usd`, usually Studio's `quote_id`): Start uses that
 *     quote. Without one (Studio couldn't quote) or once it has expired,
 *     Start asks for a fresh quote and starts it when it is within the
 *     shown price; a higher price is shown and Start is pressed again.
 *   - already running: `job_id`; the card polls it.
 * While it runs the card is a small progress chip with Stop; when it is
 * done it shows the result (picture, video or player) from the library.
 *
 * data: {op, kind, job_id?, quote_id?, price_usd?, max_usd?, status?, progress?, asset_id?, label?}
 * The card's saved state ("approved" with the job id, or "skipped") keeps a
 * reload from offering Start twice.
 */

import { useEffect, useRef, useState } from "react";
import { AudioLines, Coins, ExternalLink, Image as ImageIcon, Loader2, Play, Video } from "lucide-react";
import { useTranslation } from "react-i18next";
import { assetSrc } from "@/lib/agentic-v2/library";
import { isAssetId, isMediaJobId, isMediaStudioEnabled, isQuoteId, opKind, opTitle, openInStudioHref, priceWords } from "@/lib/agentic-v2/media";
import { isFinalJob, pollJob } from "@/lib/agentic-v2/media-runner";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { FailedVideoNote } from "@/components/chat/failed-video-note";
import { MediaProgressCard } from "@/components/chat/media-progress-card";
import { useImageReveal } from "@/components/chat/image-reveal";
import { AudioPlayer } from "../media/audio-player";
import { JobProgress } from "../media/job-list";
import { useCardActions } from "./card-actions";
import {
  GEN_BUTTON,
  GEN_CENTER,
  GEN_ON_ART_SOFT,
  GenerationCard,
  GenerationCardHeader,
  GenerationErrorLine,
  GenerationStatusPill,
} from "@/components/chat/generation-card-shell";

/* The header tile names what the job makes. */
const KIND_ICONS = { video: Video, image: ImageIcon, audio: AudioLines };

const stateOf = (s) => (s && typeof s === "object" ? s : { state: s });

function initial(card) {
  const d = card?.data || {};
  const saved = stateOf(card?.state);
  if (saved.state === "skipped" || saved.state === "dismissed") return { phase: "skipped", job: null };
  const jobId = isMediaJobId(saved.job_id) ? saved.job_id : isMediaJobId(d.job_id) ? d.job_id : null;
  if (jobId) return { phase: "running", job: { id: jobId, op: d.op, kind: d.kind || opKind(d.op), status: d.status || "queued", progress: d.progress ?? null, asset_id: isAssetId(d.asset_id) ? d.asset_id : null } };
  if (saved.state === "approved" || saved.state === "started") return { phase: "started", job: null };
  if (isQuoteId(d.quote_id) || isProposal(d)) return { phase: "offered", job: null };
  return { phase: "started", job: null };
}

/** An agent's proposal that has no Studio quote yet. */
function isProposal(d) {
  return d?.status === "quoted" && typeof d.op === "string" && Boolean(d.input) && typeof d.input === "object";
}

const sameWords = (a, b) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The line under the card's title: the job's label, else its own title,
 * whichever says something the title doesn't. The agent's label for a
 * podcast is "Podcast", the same as the card's title, so it showed twice.
 */
export function jobSubtitle(d, title) {
  for (const raw of [d?.label, d?.title]) {
    if (typeof raw !== "string") continue;
    const text = raw.trim().slice(0, 140);
    if (text && !sameWords(text, String(title || ""))) return text;
  }
  return null;
}

// A quote may differ from the agent's estimate by rounding; above this it asks again.
const PRICE_SLACK_USD = 0.005;

export function MediaJobCard({ card, studioEnabled = isMediaStudioEnabled(), sleep, intervalMs }) {
  const { t } = useTranslation("agents");
  const { media, setCardState } = useCardActions();
  const d = card?.data || {};
  const [{ phase, job }, setView] = useState(() => initial(card));
  const [error, setError] = useState(null);
  const alive = useRef(true);
  const title = opTitle(d.op);
  const subtitle = jobSubtitle(d, title);
  const kind = d.kind || opKind(d.op);
  // A fresh Studio quote for a proposal whose price came back higher.
  const [requote, setRequote] = useState(null);
  const price = priceWords(requote ? requote.price_usd : d.price_usd);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Poll a running job (also one started in an earlier session).
  const jobId = job?.id || null;
  useEffect(() => {
    if (!jobId || !media?.getMediaJob || phase !== "running") return undefined;
    let stopped = false;
    pollJob(media, { id: jobId, status: "queued" }, {
      sleep,
      intervalMs,
      isStopped: () => stopped,
      onUpdate: (next) => setView((v) => ({ ...v, job: { ...v.job, ...next } })),
    }).then((last) => {
      if (stopped || !alive.current) return;
      setView((v) => ({ phase: isFinalJob(last) ? last.status : "started", job: { ...v.job, ...last } }));
    });
    return () => {
      stopped = true;
    };
  }, [jobId, media, phase, sleep, intervalMs]);

  async function start() {
    if (!media?.createMediaJob) return;
    setError(null);
    setView({ phase: "starting", job: null });
    try {
      const quoteId = requote?.quote_id || (isQuoteId(d.quote_id) ? d.quote_id : null);
      let created = null;
      if (quoteId) {
        try {
          created = await media.createMediaJob({ quote_id: quoteId });
        } catch (err) {
          // A chat proposal's quote lasts 30 minutes: past that, price it again.
          const expired = err?.code === "quote_expired" || err?.status === 410;
          if (!(expired && isProposal(d) && !requote)) throw err;
        }
      }
      if (!created) {
        if (!media.mediaQuote) throw new Error(t("cards.mediaJob.startFailed", "It could not be started. Try again."));
        const quote = await media.mediaQuote(d.op, d.input);
        if (!isQuoteId(quote?.quote_id)) throw new Error(t("cards.mediaJob.quoteFailed", "Could not work out the price. Try again."));
        const shown = typeof d.max_usd === "number" ? d.max_usd : d.price_usd;
        if (typeof quote.price_usd === "number" && (typeof shown !== "number" || quote.price_usd > shown + PRICE_SLACK_USD)) {
          // Never charge more than the card showed without asking again.
          if (alive.current) {
            setRequote(quote);
            setView({ phase: "offered", job: null });
          }
          return;
        }
        created = await media.createMediaJob({ quote_id: quote.quote_id });
      }
      if (!created?.id) throw new Error(t("cards.mediaJob.startFailed", "It could not be started. Try again."));
      // Saved first: a reload must never offer Start (and bill) twice.
      setCardState?.(card, { state: "approved", job_id: created.id });
      if (alive.current) setView({ phase: isFinalJob(created) ? created.status : "running", job: created });
    } catch (err) {
      if (!alive.current) return;
      setError(friendlyError(err, t("cards.mediaJob.startFailed", "It could not be started. Try again.")));
      setView({ phase: "offered", job: null });
    }
  }

  async function stop() {
    if (!job?.id || !media?.cancelMediaJob) return;
    try {
      const next = await media.cancelMediaJob(job.id);
      if (alive.current && next) setView({ phase: next.status === "cancelled" ? "cancelled" : "running", job: { ...job, ...next } });
    } catch (err) {
      if (alive.current) setError(friendlyError(err, t("cards.mediaJob.stopFailed", "Could not stop it. Try again.")));
    }
  }

  const resultId = job?.asset_id && isAssetId(job.asset_id) ? job.asset_id : null;
  const badge = phase === "done" ? <GenerationStatusPill tone="success">{t("cards.mediaJob.ready", "Ready")}</GenerationStatusPill> : phase === "skipped" ? <GenerationStatusPill>{t("cards.mediaJob.skipped", "Skipped")}</GenerationStatusPill> : phase === "cancelled" ? <GenerationStatusPill>{t("cards.mediaJob.stopped", "Stopped")}</GenerationStatusPill> : null;
  const skip = () => {
    setView({ phase: "skipped", job: null });
    setCardState?.(card, "skipped");
  };
  return (
    /* The generation-card standard (user, 2026-12-12): brand artwork,
       icon-tile header, centred text, Skip beside a wider brand-orange
       Start. The finished result inside is unchanged. One component for
       every job kind, so music and podcasts wear it too. */
    <GenerationCard className="max-w-md" data-card-kind="media_job" data-card-shell="" data-job-phase={phase} aria-label={title || undefined}>
      <GenerationCardHeader icon={KIND_ICONS[kind] || Coins} title={title} badge={badge} />
      {subtitle || phase === "offered" || phase === "starting" || phase === "started" ? (
        <div className={GEN_CENTER}>
          {subtitle ? <p className={`max-w-md break-words text-sm ${GEN_ON_ART_SOFT}`}>{subtitle}</p> : null}
          {phase === "offered" ? (
            <p className="max-w-md text-sm text-ink">
              {t("cards.mediaJob.thisCosts", "This costs")}{" "}
              <span className="font-semibold tabular-nums" data-testid="job-price">
                {price || t("cards.mediaJob.smallAmount", "a small amount")}
              </span>
              {!requote && typeof d.max_usd === "number" && d.max_usd > (d.price_usd ?? 0) ? <span className={GEN_ON_ART_SOFT}> {t("cards.mediaJob.atMost", "(at most {{price}})", { price: priceWords(d.max_usd) })}</span> : null}.{" "}
              {t("cards.mediaJob.notCharged", "Nothing is charged until you start it.")}
            </p>
          ) : null}
          {phase === "offered" && requote ? (
            <p className={`max-w-md text-sm ${GEN_ON_ART_SOFT}`} data-testid="job-requote">
              {t("cards.mediaJob.requote", "The price changed since this was suggested. Start again to go ahead at the new price.")}
            </p>
          ) : null}
          {phase === "starting" ? (
            <p className={`flex items-center gap-1.5 text-sm ${GEN_ON_ART_SOFT}`}>
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t("cards.mediaJob.starting", "Starting…")}
            </p>
          ) : null}
          {phase === "started" ? <p className={`text-sm ${GEN_ON_ART_SOFT}`}>{t("cards.mediaJob.started", "Started. It appears in your library when it is ready.")}</p> : null}
        </div>
      ) : null}
      {phase === "offered" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
          <button type="button" className={GEN_BUTTON.secondary} onClick={skip}>
            {t("cards.mediaJob.skip", "Skip")}
          </button>
          <button type="button" className={GEN_BUTTON.primary} onClick={start} disabled={!media} data-testid="job-start">
            <Play className="fill-current" aria-hidden />
            {t("cards.mediaJob.start", "Start")}
            {price ? ` · ${price}` : ""}
          </button>
        </div>
      ) : null}
      {phase === "running" && job && kind === "image" ? (
        /* A long picture job (user, 2026-12-15): the same arcade loader as
           an image step in the turn and as Quick Chat, with the job's real
           percentage when it reports one (MediaProgressCard treats 0 as
           none), and Stop under it. Audio and video jobs keep the chip. */
        <div className="flex flex-col items-center gap-3" data-testid="job-image-loader">
          <MediaProgressCard kind="image" status="generating" progress={typeof job.progress === "number" ? job.progress : null} />
          {media?.cancelMediaJob ? (
            <button type="button" className={GEN_BUTTON.secondaryInline} onClick={stop} data-testid="job-stop">
              {t("cards.mediaJob.stop", "Stop")}
            </button>
          ) : null}
        </div>
      ) : null}
      {phase === "running" && job && kind !== "image" ? (
        <div className="flex items-center gap-3" data-testid="job-chip">
          <div className="min-w-0 flex-1">
            <JobProgress job={job} mutedClass={GEN_ON_ART_SOFT} />
          </div>
          {media?.cancelMediaJob ? (
            <button type="button" className={`${GEN_BUTTON.secondaryInline} shrink-0`} onClick={stop} data-testid="job-stop">
              {t("cards.mediaJob.stop", "Stop")}
            </button>
          ) : null}
        </div>
      ) : null}
      {phase === "failed" ? (
        <div role="alert">
          <JobProgress job={job} compact />
        </div>
      ) : null}
      {(phase === "failed" || phase === "cancelled") && kind === "video" ? <FailedVideoNote billedAtCreate={false} className={`justify-center text-xs leading-relaxed ${GEN_ON_ART_SOFT}`} /> : null}
      {phase === "done" && resultId ? (
        <div className="flex flex-col gap-2" data-testid="job-result">
          {kind === "audio" ? (
            <AudioPlayer src={assetSrc(resultId)} title={title} seed={resultId} />
          ) : kind === "video" ? (
            <video src={assetSrc(resultId)} controls playsInline className="w-full rounded-xl" />
          ) : (
            <JobResultImage src={assetSrc(resultId)} alt={title} />
          )}
          {studioEnabled && openInStudioHref(kind, resultId) ? (
            <a href={openInStudioHref(kind, resultId)} className={`${GEN_BUTTON.secondaryInline} self-start`} data-testid="open-in-studio">
              <ExternalLink aria-hidden /> {t("cards.mediaJob.openInStudio", "Open in studio")}
            </a>
          ) : null}
        </div>
      ) : null}
      {error ? <GenerationErrorLine data-testid="job-error">{error}</GenerationErrorLine> : null}
    </GenerationCard>
  );
}

/**
 * The finished picture, handed over from the image loader above
 * (2026-12-16, chat/image-reveal.jsx): the loader covers the download in
 * a square of this card's picture size, then dissolves into it.
 */
function JobResultImage({ src, alt }) {
  const imgRef = useRef(null);
  const reveal = useImageReveal(src, imgRef);
  const wait = reveal.phase === "wait";
  return (
    <span className={`relative block max-w-full rounded-xl ${wait ? "aspect-square w-[min(100%,20rem)]" : "w-fit"}`}>
      {reveal.phase === "done" ? null : <span className="absolute inset-0 isolate z-[1] block overflow-hidden rounded-xl">{reveal.overlay}</span>}
      {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={reveal.onLoad()}
        onError={reveal.onError()}
        className={`max-h-80 w-auto max-w-full rounded-xl object-contain ${reveal.phase === "done" ? "" : wait ? "invisible absolute" : "invisible"}`}
      />
    </span>
  );
}
