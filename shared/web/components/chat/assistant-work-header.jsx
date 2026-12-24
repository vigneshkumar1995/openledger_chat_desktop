/**
 * The metadata line above an assistant answer: which model wrote it, and
 * how long it took.
 *
 *     [logo]  GLM 4.6 · ⟳ Searching the web · 3.10s     while running
 *     [logo]  GLM 4.6 · 19.53s                          once it answered
 *
 * The middle slot is the live STAGE — what the turn is doing at this
 * instant, derived from the parts that have arrived (see
 * lib/chat/response-stages.js). It replaces a single static "Thinking",
 * which described a nine-second web search and a stalled request in
 * identical words. The same derivation draws the step trail below the
 * line (components/chat/response-steps.jsx).
 *
 * The 60ms clock behind the elapsed figure lives in lib/chat/elapsed.js,
 * moved there so the line and the trail share one interval and one
 * reading rather than two that can differ.
 *
 * ⚠️ WHERE THE TWO FACTS COME FROM, because neither is where you would
 * first look.
 *
 * The MODEL travels with the message, attached server-side (see
 * modelMetadata in app/api/chat/route.js). It is NOT read from the
 * selected-model store, which holds what is selected NOW: the wrong
 * answer for every earlier message in the thread, and under Auto wrong
 * even for the newest one, since the real choice is made on the server
 * after the request lands.
 *
 * The one exception is a run still in flight. Server metadata rides the
 * stream's `start` part, so it does not exist during the wait BEFORE the
 * first byte — precisely the window the "Thinking" line covers. For that
 * window only, the store is right by construction (the run in flight is
 * the newest message, sent with the model selected now), so it stands in
 * until the real name arrives and replaces it.
 *
 * The TIME comes from assistant-ui's `metadata.timing`, whose
 * `totalStreamTime` is MILLISECONDS despite the name reading like
 * seconds.
 *
 * Both are computed per stream, so a conversation restored from history
 * carries neither and the line simply does not render. Persisting them
 * is a backend change.
 */

"use client";

import { useState } from "react";
import { Spinner } from "@heroui/react";
import { useAuiState } from "@assistant-ui/react";
import { useSelectedModelEntry } from "@/lib/chat/model-store";
import { useElapsedSeconds } from "@/lib/chat/elapsed";
// The copy table every mode draws its wording from, so the same wait is
// described in the same words in Classic, Consensus and Agentic.
import { LABEL_MSGS } from "@/lib/chat/response-stages";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { useAgentChat } from "./agent-context";
import { ModelIcon } from "./model-icon";
import { useMediaGenerationInFlight } from "./media-progress-card";
import { useResponseStage } from "./response-steps";

/**
 * What the model is doing, while it is doing it.
 *
 * A picture and a paragraph are not the same wait: "Thinking" over a
 * thirty-second image job describes the wrong activity, and the reader
 * has no other signal that anything is being drawn.
 *
 * ⚠️ A FALLBACK, NOT THE USUAL PATH, AND KEPT FOR THAT REASON. A media
 * turn hides this line entirely for its whole duration — the progress
 * panel below says it all (see `generating`) — so in practice these two
 * strings only reach the screen if a media model somehow runs without
 * ever reporting progress. A text wait, which is every other turn, is
 * described by responseStage instead.
 */
const WORKING_LABEL = {
  image: LABEL_MSGS.image,
  video: LABEL_MSGS.video,
};

/** ms → "19.53s" / "1m 04s". Two decimals under a minute, as designed. */
function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)}s`;
  const mins = Math.floor(ms / 60_000);
  return `${mins}m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`;
}

/**
 * An agent conversation keeps the agent's own face: the reader picked an
 * agent, not a model, and the model behind it is an implementation
 * detail there.
 */
function AgentAvatar({ agent }) {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-raised sm:h-8 sm:w-8">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={agent.imageUrl || "/heyopen_icon_mark.svg"}
        alt=""
        className="h-4 w-4 object-contain sm:h-5 sm:w-5"
      />
    </span>
  );
}

export function AssistantWorkHeader() {
  const { t } = useTranslation("chat");
  const message = useAuiState((s) => s.message);
  const agent = useAgentChat();
  const selected = useSelectedModelEntry();

  /**
   * While the answer is being written there is no `timing` yet — that is
   * finalised when the stream ends — so the elapsed time is counted
   * here instead.
   */
  const running = message?.status?.type === "running";
  const { elapsed, runId } = useElapsedSeconds(running);

  // `custom` is where app data survives assistant-ui's metadata
  // allow-list — see modelMetadata in app/api/chat/route.js. Falling back
  // to the picker is safe ONLY while running; see the note up top.
  const model = message?.metadata?.custom?.model || (running ? selected : null);
  const duration = formatDuration(message?.metadata?.timing?.totalStreamTime);

  /**
   * "Thinking" is the wait for the first token, not the whole run — the
   * word over an answer already scrolling past would read as a stall.
   * Once text starts arriving it steps aside and the timer carries on
   * alone, so the line never blinks between two different shapes on its
   * way to the final duration.
   */
  /**
   * ⚠️ A GENERATION SAYS NOTHING HERE — THE PANEL BELOW SAYS IT ALL.
   * While an image or video is being made, the loader shows a dial, a
   * percentage and an estimate. A spinner, "Crafting your video" and a
   * timer on top of that is four separate descriptions of one wait, and
   * the timer is the worst of them: a media turn never emits a text
   * part, so nothing freezes it and it counts up for the whole job,
   * drawing the eye to elapsed time rather than to progress.
   *
   * The same hook hides the action row (thread.jsx), so the header, the
   * row and the loader cannot disagree about whether a job is running.
   */
  const generating = useMediaGenerationInFlight();

  const thinking = running && !(message?.content ?? []).some(
    (part) => part.type === "text" && Boolean(part.text?.trim()),
  );

  /**
   * ⚠️ THE TIMER STOPS AT THE FIRST TOKEN, NOT AT THE END OF THE RUN.
   *
   * It measures the WAIT — the time with nothing on screen — and once
   * the answer is arriving the reader is no longer waiting, they are
   * reading. Left running it counted how long the text took to stream,
   * which is a number about the network, not about the model, and it
   * made a fast answer to a long question look slow.
   *
   * `thinking` already marks that instant precisely: it is false from
   * the first non-empty text part. So the value is captured on that
   * render and shown unchanged from then on — through the rest of the
   * stream and after it finishes, so the number never moves once the
   * reader has seen it.
   *
   * Cleared when a run starts, so a retry times its own wait rather than
   * showing the previous turn's.
   *
   * State adjusted during render, which is React's documented way to
   * derive state from a changed input, and the pattern already used by
   * the clock above and the progress high-water mark in
   * media-progress-card.jsx.
   */
  /**
   * Which MESSAGE the frozen wait belongs to.
   *
   * ⚠️ A RUN IS NOT THE ONLY WAY THE SUBJECT CHANGES. Stepping between
   * branches swaps the message under a component that is not
   * re-created, and no run starts — so a value frozen on one branch was
   * displayed on the other. Measured: two answers at 4.14s and 2.52s,
   * stepping back to the first showed 2.52s. Keying on the message as
   * well as the run means the number always belongs to the answer it is
   * printed under.
   */
  const messageId = useAuiState((s) => s.message.id);
  const [waited, setWaited] = useState(null);
  const [waitedRun, setWaitedRun] = useState(0);
  const [waitedFor, setWaitedFor] = useState(null);
  /**
   * ⚠️ RESET ON THE RUN BOUNDARY, NOT ON "THERE IS NO TEXT YET".
   *
   * This used to clear when `thinking` was true, i.e. when the message
   * had no text — which happens to coincide with a new run only while
   * the runtime blanks the old content first. When a run begins with
   * text already on screen the clear never fired, and because `waited`
   * outranks the live clock in the value below, the PREVIOUS run's
   * number was displayed for the whole of the new one. Keying on the
   * run means a restart always starts from nothing, whatever is on
   * screen when it starts.
   */
  if (runId !== waitedRun || messageId !== waitedFor) {
    setWaitedRun(runId);
    setWaitedFor(messageId);
    if (waited !== null) setWaited(null);
  }
  if (running && !thinking && waited === null && elapsed !== null) setWaited(elapsed);

  /**
   * `model.kind` rides with the message (see modelMetadata in
   * app/api/chat/route.js). The picker stands in only for the window
   * BEFORE that metadata arrives — the same running-only fallback used
   * for the name above — so the wording is right from the first frame
   * instead of starting as "Thinking" and changing under the reader.
   */
  const kind = model?.kind || (running ? selected?.kind : undefined);

  /**
   * ⚠️ THE WAIT IS NO LONGER ONE WORD. "Thinking" described every text
   * wait identically, so a turn searching the web for nine seconds
   * looked exactly like one that had stalled. The stage is derived from
   * the parts that have actually arrived — a tool call in flight, the
   * citations behind it — and the SAME derivation feeds the step trail
   * below the line (ResponseSteps), so the two cannot disagree.
   *
   * Media keeps its own wording ahead of the stage, unchanged.
   */
  const stage = useResponseStage();
  const workingLabel = WORKING_LABEL[kind] ? tm(t, WORKING_LABEL[kind]) : stage.label;

  // Nothing known about this turn — a restored message with neither a
  // model nor a time. Rendering an empty row would only push the answer
  // down.
  if (!model && !duration && !running) return null;

  const name = model?.label || model?.name || model?.id;

  return (
    <div
      className="flex items-center gap-2 text-sm text-muted"
      // A stable handle for the browser probes. The live-region
      // attributes below come and go with the run, so they cannot be
      // used to find this row once it has finished.
      data-work-header
      role={running ? "status" : undefined}
      aria-live={running ? "polite" : undefined}
    >
      {agent ? (
        <AgentAvatar agent={agent} />
      ) : model ? (
        <span className="grid h-7 w-7 shrink-0 place-items-center sm:h-8 sm:w-8">
          {/* Same component the picker uses, so one model looks the same
              in both places. */}
          <ModelIcon model={model} size="h-4 w-4 sm:h-5 sm:w-5" />
        </span>
      ) : null}

      {/* min-w-0 + truncate: a long model name must shorten rather than
          push the duration off a narrow screen. */}
      {name ? (
        <span className="min-w-0 truncate font-semibold text-ink">{name}</span>
      ) : null}

      {/*
        One line: model · Thinking · elapsed, collapsing to model ·
        duration once the answer lands. The separators only appear
        between things that exist, so a message missing either half never
        renders a stray dot.
      */}
      {thinking && !generating ? (
        <>
          {name ? <span aria-hidden>·</span> : null}
          <span className="flex shrink-0 items-center gap-2">
            {/* The spinner is OUTSIDE the keyed span deliberately: keying
                it too would remount it on every stage change and restart
                its rotation, so the one thing on the line that is meant
                to be continuous would stutter each time the words move. */}
            <Spinner size="sm" color="current" className="text-accent" />
            {/* Keyed on the WORDS, not the stage id — a changed key
                remounts the element, which is what restarts the fade, and
                keying on the id would fade identical text. Reuses the
                picker's keyframe, and `motion-safe:` is what honours a
                reduced-motion preference. */}
            <span
              key={workingLabel}
              className="motion-safe:animate-[picker-fade_.18s_ease-out]"
            >
              {workingLabel}
            </span>
          </span>
        </>
      ) : null}

      {/*
        One number, chosen in this order:

          waited    the wait, frozen at the first token — a text answer
          elapsed   the wait so far, still counting — nothing yet
          duration  the whole run, from metadata

        `duration` is NOT dead code, and it is what leaves image and
        video generation untouched: neither ever produces a text part, so
        `thinking` stays true for the whole job, nothing freezes, and the
        full generation time still shows — which is the honest number
        there, because the whole job WAS the wait.
      */}
      {(() => {
        if (generating) return null;
        const value =
          waited !== null
            ? `${waited.toFixed(2)}s`
            : running
              ? elapsed !== null
                ? `${elapsed.toFixed(2)}s`
                : null
              : duration;
        if (!value) return null;
        return (
          <>
            {name || (thinking && !generating) ? <span aria-hidden>·</span> : null}
            {/*
              tabular-nums, or the text jiggles as the number climbs.

              ⚠️ HIDDEN FROM ASSISTIVE TECH WHILE IT IS MOVING, AND ONLY
              THEN. This row is a live region during a run, and a number
              that changes every 60ms inside one is announced every
              60ms — which buried the stage label this feature exists to
              read out. Once the run ends the live region is gone and the
              final duration is a useful, stable fact, so it is exposed
              again rather than hidden for good.
            */}
            <span className="shrink-0 tabular-nums" aria-hidden={running || undefined}>
              {value}
            </span>
          </>
        );
      })()}
    </div>
  );
}
