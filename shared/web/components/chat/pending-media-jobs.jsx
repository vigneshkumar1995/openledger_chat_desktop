/**
 * Concurrent media generations, rendered below the thread.
 * ------------------------------------------------------------------
 * These turns never entered the chat runtime (see lib/chat/media-jobs.js
 * for why), so assistant-ui's message renderers cannot draw them — they
 * need a message context that does not exist for a job. This is the
 * smallest honest stand-in: the same work header, the same progress
 * panel and the same action row the thread uses, around parts read
 * straight off the job's UIMessage.
 *
 * ⚠️ THEY ARE NO LONGER ALL PINNED BELOW THE THREAD. They used to be:
 * one <PendingMediaJobs/> after <ThreadPrimitive.Messages/>, rendering
 * every job the conversation had ever run, finished ones included
 * (useMediaJobs returns those, and they are only dropped when the
 * conversation changes). So a completed picture sat at the bottom for
 * the rest of the session and every later turn appeared ABOVE it —
 * measured: send a prompt after generating an image and the whole new
 * turn, question and answer, rendered above the older image and its
 * prompt.
 *
 * Each job now renders in the slot its `startedAt` belongs to: callers
 * pass the time window they own (`from`/`to`), so a job lands between
 * the two messages it happened between, in the DOM — not merely moved
 * by CSS, which would have left screen readers and copy-paste reading
 * the old wrong order.
 *
 * They still disappear on reload, when the saved rows take over and
 * render as ordinary turns.
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CopyRequest } from "./copy-request";
import { RequestMedia } from "./request-image";
import { X } from "lucide-react";
import { MediaProgressCard } from "./media-progress-card";
import { useImageReveal } from "./image-reveal";
import { OCTA_BOX } from "./gen-loader-octa";
import { GeneratedVideo } from "./generated-video";
import { MediaResultActions } from "./media-result-actions";
import {
  shareOkAttrs,
  useCanShareFromModel,
} from "@/lib/chat/media-share-gate";
import { ErrorNotice } from "./error-notice";
import { FailedVideoNote } from "./failed-video-note";
import { ModelIcon } from "./model-icon";
import { CHAT_IMAGE_ATTR, openImageViewerFrom } from "@/lib/chat/image-viewer-store";
import {
  MEDIA_JOB_SILENCE_MS,
  canCancelMediaJob,
  cancelMediaJob,
  retryMediaJob,
  retryMediaJobWith,
  useMediaJobsFor,
} from "@/lib/chat/media-jobs";
import { useActiveConversationId } from "@/lib/chat/active-conversation";
import { useModelCatalog } from "@/lib/chat/model-store";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { isModelLocked } from "@/lib/ai/model-access";
import { buildModelLockAlert } from "@/lib/chat/model-lock-message";
import { setModelLockAlert, clearModelLockAlert } from "@/lib/chat/model-lock-store";
import {
  CONTENT_BLOCKED,
  INSUFFICIENT_CREDITS,
  UPSTREAM_UNAVAILABLE,
} from "@/lib/chat/provider-error";
import { fallbacksFor, offersCard } from "@/lib/chat/blocked-fallbacks";
import { GenerationBlockedCard } from "./generation-blocked-card";
import { InsufficientCreditsCard } from "./insufficient-credits-card";
import { useTranslation } from "react-i18next";

const MEDIA_CAP = "max-h-[min(32rem,70vh)]";

/**
 * A finished job's picture, handed over from the image loader
 * (2026-12-16, image-reveal.jsx): the loader covers the download in the
 * generation card's box, then dissolves into the picture if it is fresh.
 * Opening the viewer waits until the picture is really there.
 */
function JobImage({ src, alt, canShare }) {
  const { t } = useTranslation("chat");
  const imgRef = useRef(null);
  const reveal = useImageReveal(src, imgRef);
  const done = reveal.phase === "done";
  return (
    <div className={`relative ${reveal.phase === "wait" ? `${OCTA_BOX} ${MEDIA_CAP}` : "w-fit max-w-full"}`}>
      {done ? null : (
        <div className="absolute inset-0 isolate z-[1] overflow-hidden rounded-xl border border-line bg-sunken">{reveal.overlay}</div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        {...{ [CHAT_IMAGE_ATTR]: "" }}
        {...shareOkAttrs(canShare)}
        role={done ? "button" : undefined}
        tabIndex={done ? 0 : undefined}
        aria-label={done ? t("mediaJobs.viewFullSize", "View full size") : undefined}
        onClick={done ? (e) => openImageViewerFrom(e.currentTarget) : undefined}
        onKeyDown={
          done
            ? (e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                openImageViewerFrom(e.currentTarget);
              }
            : undefined
        }
        onLoad={reveal.onLoad()}
        onError={reveal.onError()}
        className={`max-w-full ${MEDIA_CAP} rounded-xl border border-line object-contain ${done ? "cursor-zoom-in" : reveal.phase === "wait" ? "invisible absolute" : "invisible"}`}
      />
    </div>
  );
}
const ACTION_BUTTON =
  "grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink";

/** The latest progress reading this job has reported, if any. */
function progressOf(message) {
  let latest = null;
  for (const part of message?.parts || []) {
    if (part?.type === "data-media-progress" && part.data) latest = part.data;
  }
  return latest;
}

/**
 * Every piece of generated media on the message, in the order it arrived.
 *
 * ⚠️ IT USED TO RETURN THE FIRST ONE AND STOP, which is the whole
 * "only one image is displayed" bug: a four-image generation drew ONE
 * picture here, and the other three appeared only when the card was
 * replaced by the stored message — which happens when the conversation
 * is re-opened (dropFinishedJobsFor), i.e. minutes later, or never.
 * The thread has always rendered every file part (AssistantFilePart in
 * thread.jsx); this is what makes the live card agree with it.
 */
function mediaListOf(message) {
  const out = [];
  for (const part of message?.parts || []) {
    if (part?.type !== "file") continue;
    const url = part.url || part.data;
    if (!url) continue;
    out.push({
      src: url,
      kind: String(part.mediaType || "").startsWith("video/") ? "video" : "image",
    });
  }
  return out;
}

function textOf(message) {
  return (message?.parts || [])
    .filter((p) => p?.type === "text")
    .map((p) => p.text)
    .join("")
    .trim();
}

/**
 * A clock that ticks while the job runs, null once it stops.
 *
 * ⚠️ STATE, NOT `Date.now()` IN RENDER. Reading the clock during render
 * trips react-hooks/purity, and the value has to advance on its own
 * anyway for the silence check below to ever fire.
 */
function useNow(startedAt, running) {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [running]);
  return running ? Math.max(now, startedAt) : null;
}

function JobRow({ job }) {
  const { t } = useTranslation("chat");
  const running = job.status === "running";
  /* A job carries the model it was started with, so unlike the message
     surfaces this needs no metadata archaeology. */
  const canShare = useCanShareFromModel(job.model?.id);
  const now = useNow(job.startedAt, running);
  const elapsed = now === null ? null : ((now - job.startedAt) / 1000).toFixed(2);
  /**
   * Nothing has come back for a long time. NOT a timeout — the request
   * is still going and is never aborted here; this only stops a wedged
   * generation from looking exactly like a working one, and offers the
   * two things the reader might actually want.
   */
  const quiet =
    now !== null && now - (job.lastUpdateAt || job.startedAt) > MEDIA_JOB_SILENCE_MS;
  const progress = progressOf(job.message);
  const media = mediaListOf(job.message);
  const caption = textOf(job.message);

  /**
   * Was this refused on content grounds?
   *
   * ⚠️ THE CODE, NOT THE SENTENCE. `job.errorCode` is set from the
   * route's `data-error-code` part, which is derived from the backend's
   * own `error.name` — see withErrorCode in app/api/chat/route.js.
   * Reading `job.error` instead would mean matching copy we wrote for a
   * human, and that copy changes.
   *
   * The kind comes from the MODEL, not from the error: a refusal says
   * nothing about what was being made.
   */
  const blockedKind = job.model?.kind === "video" ? "video" : "image";
  const catalog = useModelCatalog();
  const { plan } = useUserPlan();
  const { signedIn } = useSendGate();
  /**
   * ⚠️ THE PICTURE IS STILL HERE, which is what separates this renderer
   * from the two in thread.jsx. `retryMediaJobWith` passes
   * `job.attachments` straight through, so an image-to-image or
   * image-to-video alternative can actually run — those two withhold
   * the button for exactly the opposite reason.
   */
  const hadImage = (job.attachments || []).length > 0;
  /* ⚠️ EITHER CODE DRAWS THE CARD — a refusal and an ordinary provider
     failure both end in "try another model", which is what the card is
     for. The CODE still decides the wording; see COPY in the card. The
     deny-list in providerErrorCode is what keeps failures no model can
     fix (a spent balance, an auth problem, an oversized body) out of
     here entirely. */
  const failedMedia =
    job.status === "error" &&
    (job.model?.kind === "image" || job.model?.kind === "video");
  /* `job.model` is the catalogue entry the generation was started with,
     so it carries `visibility`, `capabilities` and `provider` — the
     three fields the choice is made from. The CODE decides how they are
     read: a refusal wants the other category, a failure wants the same
     one, and a refused credential wants a different provider.

     ⚠️ ASKED FOR EVERY FAILED MEDIA JOB, ANSWERED FOR SOME. This
     function answers "what alternative fits this model?" — whether the
     answer is USED is offersCard's decision, below, and keeping the two
     separate is what lets the upstream case depend on the answer. */
  const fallbacks = useMemo(
    () =>
      failedMedia
        ? fallbacksFor(catalog, {
            failedModel: job.model,
            refusal: job.errorCode === CONTENT_BLOCKED,
            requireDifferentProvider: job.errorCode === UPSTREAM_UNAVAILABLE,
            canSupplyImage: hadImage,
            hadImage,
          })
        : [],
    [failedMedia, catalog, job.model, job.errorCode, hadImage],
  );
  const blocked = failedMedia && offersCard(job.errorCode, fallbacks);
  /* The video job existed and was billed when it was created, so its failure is the one that may need a refund. */
  const failedVideoJob = job.status === "error" && job.model?.kind === "video" && job.videoJobFailed === true;

  /**
   * ⚠️ THE PLAN IS CHECKED ON THE PRESS, NOT ON THE RENDER — the same
   * rule the model picker follows. Every fallback is PRO-tier, so
   * hiding the ones a reader cannot run would leave a Free account
   * staring at a refusal with no way forward and nothing explaining
   * why. The lock notice is that explanation, and it carries the
   * upgrade path.
   */
  const retryWith = (model) => {
    if (isModelLocked(model, plan, { signedIn })) {
      setModelLockAlert(buildModelLockAlert({ model, signedIn, catalog }));
      return;
    }
    clearModelLockAlert();
    retryMediaJobWith(job.id, model);
  };
  /**
   * How many pictures this run asked for, as the route reported it.
   *
   * The count is read from the progress part rather than from the
   * composer: the dropdown may have moved on since, and "generate an
   * image from this answer" asks for exactly one whatever it says.
   */
  const expected = Number.isFinite(progress?.total) ? progress.total : null;

  /**
   * ⚠️ TWO SIBLINGS, NOT ONE WRAPPER. A real turn is two children of the
   * thread container — the user message and the assistant message —
   * separated by its `gap-6`. Nesting both inside one element made them
   * a SINGLE grid item with its own inner margin, so the same turn sat
   * 11px higher while generating than it did after a reload. Emitting a
   * fragment puts each half into the same flow a real turn uses.
   */
  /**
   * Offered in BOTH states now. A run that has delivered two of four
   * pictures and then gone quiet is exactly the case this row exists
   * for, and it used to be reachable only while the card was empty.
   */
  const quietRow = quiet ? (
    <div
      role="status"
      className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"
    >
      <span>{t("mediaJobs.stillWaiting", "Still waiting for the provider. This may take a moment.")}</span>
      <button
        type="button"
        onClick={() => retryMediaJob(job.id)}
        className="font-medium text-ink underline underline-offset-2 transition hover:opacity-70"
      >
        {t("mediaJobs.retry", "Try Again")}
      </button>
      {canCancelMediaJob(job) ? (
        <button
          type="button"
          onClick={() => cancelMediaJob(job.id)}
          className="font-medium text-ink underline underline-offset-2 transition hover:opacity-70"
        >
          {t("common:actions.cancel", "Cancel")}
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <>
      {/*
        ⚠️ THE PROMPT IS RENDERED HERE, BECAUSE NOTHING ELSE WILL. A job
        never enters the runtime, so assistant-ui has no user message to
        draw — the turn showed the model header and the progress panel
        with no sign of what had been asked for, until a reload turned
        the stored row into a real message.

        Same classes as UserMessage (thread.jsx), so a generating turn is
        indistinguishable from a finished one.

        ⚠️ PLAIN TEXT, NOT MarkdownText. That renderer reads assistant-ui
        message context a job does not have. A prompt is normally plain,
        so this is invisible in practice — but markdown in a prompt reads
        literally while generating and formatted after a reload.
      */}
      {!job.prompt && job.attachments?.length ? (
        /* ⚠️ AN ATTACHMENT-ONLY GENERATION STILL HAS A REQUEST. The
           bubble below is gated on `job.prompt`, so a picture sent with
           no words rendered its reference frame and nothing else — and
           would have been the one request type with no way to copy it. */
        <div className="flex flex-col items-end gap-1.5">
          {job.attachments.map((part, i) =>
            part?.url ? (
              <RequestMedia
                key={i}
                src={part.url}
                mediaType={part.mediaType}
                alt={part.filename || t("mediaJobs.referenceImage", "Reference image")}
                className="max-h-40 max-w-[60%] rounded-xl border border-line object-contain"
              />
            ) : null,
          )}
          <CopyRequest attachments={job.attachments} className="pr-1" />
        </div>
      ) : null}

      {job.prompt ? (
        <div className="flex flex-col items-end gap-1.5">
          {/* The reference frame this generation animates, so it is visible that it was sent. */}
          {job.attachments?.map((part, i) =>
            part?.url ? (
              <RequestMedia
                key={i}
                src={part.url}
                mediaType={part.mediaType}
                alt={part.filename || t("mediaJobs.referenceImage", "Reference image")}
                className="max-h-40 max-w-[60%] rounded-xl border border-line object-contain"
              />
            ) : null,
          )}
          <div className="max-w-[80%] break-words rounded-xl rounded-br-md border border-line bg-request px-4 py-2.5 text-[15px] text-ink">
            {/*
              ⚠️ THE SAME INNER STRUCTURE THE REAL BUBBLE HAS, not just
              the same outer classes. MarkdownText renders
              `<div class="ethos-markdown"><p>…</p></div>` inside, and
              that block is 8px taller than a bare line of text — so a
              bubble holding the identical prompt was 8px shorter while
              generating than after a reload. Matching the wrapper and
              the paragraph closes it, and `whitespace-pre-wrap` keeps a
              multi-line prompt's own breaks.
            */}
            <div className="ethos-markdown">
              <p className="whitespace-pre-wrap">{job.prompt}</p>
            </div>
          </div>
          <CopyRequest text={job.prompt} attachments={job.attachments} className="pr-1" />
        </div>
      ) : null}

      <div className="group flex flex-col gap-1.5">
      <div className="flex items-center gap-2 text-sm text-muted">
        {job.model ? (
          <span className="grid h-7 w-7 shrink-0 place-items-center sm:h-8 sm:w-8">
            <ModelIcon model={job.model} size="h-4 w-4 sm:h-5 sm:w-5" />
          </span>
        ) : null}
        <span className="min-w-0 truncate font-semibold text-ink">
          {job.model?.label || job.model?.id}
        </span>
        {/* No spinner or "Crafting your…" label: the panel below says all
            of that, the same rule the in-thread header follows. */}
        {!running && elapsed ? <span aria-hidden>·</span> : null}
        {canCancelMediaJob(job) ? (
          <button
            type="button"
            onClick={() => cancelMediaJob(job.id)}
            aria-label={t("mediaJobs.cancel", "Cancel generation")}
            title={t("mediaJobs.cancel", "Cancel generation")}
            className="ml-1 grid h-6 w-6 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <div className="ml-9 sm:ml-10">
        {blocked ? (
          /* ⚠️ A REFUSAL IS NOT A GENERIC FAILURE, and "please try
             again" — which ErrorNotice says — is advice that cannot
             work: the same model refuses the same prompt every time.
             Branching on job.errorCode, never on job.error: that string
             is copy for a human and has been reworded twice in a day. */
          <GenerationBlockedCard
            kind={blockedKind}
            blockedModelLabel={job.model?.label || job.model?.id}
            reason={job.errorCode}
            fallbacks={fallbacks}
            onRetry={retryWith}
          />
        ) : job.status === "error" && job.errorCode === INSUFFICIENT_CREDITS ? (
          /* ⚠️ NOT THE FALLBACK CARD AND NOT THE ERROR NOTICE. Another
             model cannot fix a spent balance, and "please try again" is
             advice that cannot work either — the only thing that helps
             is buying credits, so that is the only thing offered. */
          <InsufficientCreditsCard kind={blockedKind} />
        ) : job.status === "error" ? (
          <ErrorNotice>{job.error || t("mediaJobs.failed", "That generation could not be completed.")}</ErrorNotice>
        ) : job.status === "cancelled" ? (
          <p className="py-1 text-sm text-muted">{t("mediaJobs.stopped", "Generation stopped.")}</p>
        ) : media.length ? (
          <>
            {caption ? <p className="text-ink">{caption}</p> : null}
            {/*
              ⚠️ STACKED, ONE PER ROW — the same shape the stored turn
              takes, where each file part renders its own picture
              (AssistantFilePart). A grid here would re-flow the moment
              the card handed over to the thread.
            */}
            {media.map((item, i) => (
              /* A video sizes itself (generated-video.jsx: mt-3, the loader's
                 square while loading, w-fit once ready); a w-fit wrapper
                 would give its w-full loader nothing to fill. */
              <div key={`${job.id}-${i}`} className={item.kind === "video" ? undefined : "mt-3 w-fit max-w-full"}>
                {item.kind === "video" ? (
                  /* Our loader while it downloads, not the browser's bare player (see generated-video.jsx). */
                  <GeneratedVideo src={item.src} />
                ) : (
                  <JobImage
                    src={item.src}
                    alt={media.length > 1 ? t("mediaJobs.generatedImageN", "Generated image {{n}}", { n: i + 1 }) : t("mediaJobs.generatedImage", "Generated image")}
                    canShare={canShare}
                  />
                )}
              </div>
            ))}
            {/*
              The set is incomplete and still being worked on. Without
              this the card goes quiet after the first picture and a run
              that is still producing three more looks finished.
            */}
            {running && expected && media.length < expected ? (
              <p role="status" aria-live="polite" className="mt-2 text-sm text-muted tabular-nums">
                {t("mediaJobs.imagesReady", "{{ready}} of {{expected}} images ready…", { ready: media.length, expected })}
              </p>
            ) : null}
            <div className="mt-1 flex items-center gap-0.5">
              <MediaResultActions
                src={media[0].src}
                kind={media[0].kind}
                className={ACTION_BUTTON}
                canShare={canShare}
              />
            </div>
            {quietRow}
          </>
        ) : !running ? (
          /**
           * ⚠️ FINISHED, BUT NOTHING CAME BACK. The branch below draws a
           * progress card, and since "completed" is mapped to
           * "generating" so the card survives until the picture lands,
           * a job that ends WITHOUT media would spin there forever —
           * a turn that looks busy and never will be. Before that
           * mapping it rendered as a blank row instead. Both read as a
           * response that simply went missing.
           *
           * A truncated stream is the realistic way to get here: the
           * caption arrives, the file part never does, and the reader is
           * owed a plain statement rather than an animation.
           */
          <>
            {caption ? <p className="text-ink">{caption}</p> : null}
            <ErrorNotice>
              {t("mediaJobs.noImage", "The generation finished, but no image was returned. Please try again.")}
            </ErrorNotice>
          </>
        ) : (
          <>
            {/* The caption arrives before the picture does; showing it
                here means the turn is never completely empty. */}
            {caption ? <p className="text-ink">{caption}</p> : null}
            <MediaProgressCard
              kind={job.model?.kind === "video" ? "video" : "image"}
              /**
               * ⚠️ "completed" MEANS THE JOB FINISHED, NOT THAT THE
               * PICTURE IS ON SCREEN. The card renders nothing for that
               * status, and the route sends it BEFORE the file part —
               * which for a multi-megabyte image is seconds earlier. The
               * row went blank in between: model name, then nothing.
               * GenerationLoader already maps it for in-thread turns
               * (media-progress-card.jsx); this is the same mapping for
               * job rows, which never got it.
               */
              status={
                progress?.status === "completed"
                  ? "generating"
                  : progress?.status || "generating"
              }
              progress={typeof progress?.progress === "number" ? progress.progress : null}
            />
            {quietRow}
          </>
        )}
        {failedVideoJob ? <FailedVideoNote billedAtCreate className="mt-2 text-xs leading-relaxed text-muted" /> : null}
      </div>
      </div>
    </>
  );
}

/**
 * @param {object} props
 * @param {number} [props.from] render jobs started at or after this time
 * @param {number} [props.to] …and strictly before this one.
 *
 *   The two together are the slot a caller owns. Defaulting to an
 *   unbounded window keeps the old "everything, here" behaviour, which
 *   is what the thread falls back to when it cannot trust the message
 *   timestamps (see JobSlot in thread.jsx).
 */
export function PendingMediaJobs({ from = -Infinity, to = Infinity }) {
  /**
   * ⚠️ SCOPED TO THIS CONVERSATION. Rendering every job showed a
   * generation made in one chat underneath a completely different one —
   * including a brand-new empty chat, which then appeared to contain
   * someone else's picture.
   */
  const conversationId = useActiveConversationId();
  const all = useMediaJobsFor(conversationId);
  /**
   * ⚠️ A JOB WITH NO START TIME STILL HAS TO APPEAR SOMEWHERE. It cannot
   * be placed, so it falls to the trailing slot — the only one whose
   * window reaches Infinity — rather than being silently dropped from
   * the conversation.
   */
  const jobs = all.filter((job) =>
    Number.isFinite(job?.startedAt)
      ? job.startedAt >= from && job.startedAt < to
      : to === Infinity,
  );
  if (jobs.length === 0) return null;
  /**
   * ⚠️ NO WRAPPER OF ITS OWN. These render INSIDE the thread's message
   * container (thread.jsx), so they inherit its max-width, padding and
   * `gap-6` — the same box a restored turn lands in. A second wrapper
   * here is exactly what made a generating turn sit higher than the one
   * that replaced it after a reload.
   */
  return (
    <>
      {jobs.map((job) => (
        <JobRow key={job.id} job={job} />
      ))}
    </>
  );
}
