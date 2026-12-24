/**
 * Video suggestion — ```videosuggestion
 *
 *   { "prompt": "generate car video" }
 *
 * Auto does not generate video (see lib/ai/auto-model.js). It used to
 * resolve a video prompt to the cheapest video model and label the turn
 * with it, which read as the app swapping the reader's choice out from
 * under them; then it refused in a sentence. This is the third shape and
 * the one that answers the actual question — it OFFERS the generation
 * and lets the reader decide, so the model that runs is one they chose.
 *
 * ⚠️ THE MODEL IS FIXED HERE, NOT READ FROM THE PAYLOAD. Any model can
 * emit any fence, so a payload that named the model would let a stray
 * one nominate the most expensive video model in the catalogue and put a
 * button under it. The fence carries a prompt; the model is this
 * constant.
 *
 * ⚠️ AND IT DOES NOT TOUCH THE COMPOSER'S SELECTION. The generation
 * rides as a per-request model on the job, exactly as the action-bar
 * buttons do — see the note in response-media-actions.jsx about the
 * version that moved the reader's picker and why that was the bug. The
 * composer still says Auto afterwards, which is the whole point of the
 * report this came from.
 */

"use client";

import { createContext, useContext, useState } from "react";
import { useAuiState } from "@assistant-ui/react";
import { useTranslation } from "react-i18next";
import { Play, Video as VideoIcon } from "lucide-react";
import { text } from "@/lib/chat/widgets/parse";
import { isModelLocked } from "@/lib/ai/model-access";
import { openLoginModal } from "@/lib/auth/login-modal";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { modelStore, useCatalogStatus, useGenerationOptions, useModelCatalog } from "@/lib/chat/model-store";
import { modeStore, useRequestMode } from "@/lib/chat/mode-store";
import { planStore, useUserPlan } from "@/lib/chat/plan-store";
import { useSendGate } from "@/lib/chat/send-gate";
import { startMediaJob, useMediaJobs } from "@/lib/chat/media-jobs";
import {
  GEN_BUTTON,
  GEN_CENTER,
  GEN_PILL,
  GenerationCard,
  GenerationCardHeader,
} from "@/components/chat/generation-card-shell";
import { getActiveConversationId } from "@/lib/chat/active-conversation";
import { videoGeneratedAfter, videoJobState } from "@/lib/chat/video-suggestion";
import { PricePill, Specs, useMediaPrice, useMediaSendGate } from "@/components/chat/media-cost-card";
import { estimateRequestFor } from "@/lib/chat/media-request-params";

/** The model this card offers. Named in the brief; PRO-tier, $0.16/s. */
export const SUGGESTED_VIDEO_MODEL_ID = "veo-3.1";
/** Shown until the catalogue arrives, and if it never does. */
const FALLBACK_LABEL = "Veo 3.1";

/**
 * Long prompts are the card's heading, so they are bounded — an essay
 * pasted into the composer would otherwise push the button off screen.
 */
const MAX_PROMPT_CHARS = 300;

/**
 * A chat that makes videos its own way hands the prompt over here.
 *
 * ⚠️ AGENTIC CHAT NEVER SHOWS QUICK CHAT'S JOB LIST. Without this, the
 * Generate button there would call startMediaJob: a paid generation
 * registered in a store that Agentic Chat never draws, so the video
 * would never appear. Agentic Chat provides a function that sends the
 * prompt as an ordinary message instead; its own video flow (proposal,
 * price, plan check) takes it from there.
 *
 * null (the default) keeps Quick Chat's own job path, unchanged.
 * The function returns a promise of whether the message went out.
 */
export const VideoSuggestionHandoff = createContext(null);

/**
 * One look for all three buttons — the card must not change shape as
 * the reader signs in and upgrades, only its label.
 *
 * ⚠️ `bg-accent` IS THE INVERTED PAIR, NOT A COLOUR OF ITS OWN: white
 * with black text in dark mode, black with white text in light. That is
 * exactly what InfoNoticeAction uses for the "Sign in / Sign up" pill on
 * the blue notices, so the button on this card and the button on those
 * are the same button. A literal blue fill here looked plausible and was
 * wrong — it matched the frame instead of contrasting with it, and it
 * would have been a third definition to keep in step through a theme
 * change.
 */
/**
 * ⚠️ WAS `bg-accent` / `text-on-accent` — THE INVERTED PAIR, white in
 * dark mode and black in light, specified from a screenshot in
 * November. It is now the shared near-black pill, specified from a
 * later screenshot, so this card and the blocked/failed card carry the
 * same button. The two agree in LIGHT mode either way (both render
 * black); the change is dark mode, where the button is no longer white.
 * Both decisions were the reader's; this one is the current one.
 */
/* The generation-card standard's primary: brand orange, near-black words. */
const BUTTON = GEN_BUTTON.primary;

/**
 * The arguments the Generate button hands to startMediaJob.
 *
 * ⚠️ A SEPARATE, EXPORTED FUNCTION SO THE EFFECT CAN BE TESTED. What
 * this card looks like is the easy half; what it SPENDS is the half
 * worth pinning, and a render test cannot see it.
 */
export function videoJobArgs({ prompt, model, conversationId, planId, mode }) {
  return {
    prompt,
    model,
    /* The composer's own options ride along, as they do for the action
       bar's video button. Video carries no count of its own, so unlike
       the image path nothing is overridden here. */
    options: { ...modelStore.getOptions() },
    conversationId,
    body: { planId, mode: mode || undefined },
  };
}

export function VideoSuggestionWidget({ data }) {
  const { t } = useTranslation("chat");
  const prompt = text(data?.prompt, MAX_PROMPT_CHARS).trim();
  const catalog = useModelCatalog();
  const catalogStatus = useCatalogStatus();
  const { displayPlan, planStatus } = useUserPlan();
  const { signedIn } = useSendGate();
  const handoff = useContext(VideoSuggestionHandoff);
  const askMediaSend = useMediaSendGate();
  /* Handoff mode only: the prompt went out as a message, so a second
     click would only ask the same thing twice. */
  const [handedOff, setHandedOff] = useState(false);

  /* undefined outside a thread (Compare) — the same read SuggestionsWidget
     makes. There is no conversation to start a job in out there. */
  const inThread = useAuiState((s) => s.optional.thread) !== undefined;

  /**
   * ⚠️ HAS THIS CARD ALREADY PRODUCED A VIDEO? Two sources, because
   * neither covers the other's window — see lib/chat/video-suggestion.js
   * and the matching note in thread.jsx. The job store knows about THIS
   * session, including the moment between the click and the first
   * frame; the thread knows about a conversation that has been reloaded
   * since, by which time the job store has been cleared.
   *
   * ⚠️ BOTH SELECTORS RETURN A PRIMITIVE. The store compares snapshots
   * by identity, so one that built an array or an object would either
   * never re-render or re-render forever — the trap already recorded in
   * code-block and assistant-work-header.
   */
  const messageId = useAuiState((s) => s.optional.message?.id ?? null);
  const generatedInThread = useAuiState((s) =>
    videoGeneratedAfter(s.optional.thread?.messages, messageId),
  );
  const jobState = videoJobState(useMediaJobs(), {
    conversationId: getActiveConversationId(),
    prompt,
  });
  const running = jobState === "running";
  const generated = jobState === "done" || generatedInThread;

  const model = (catalog || []).find((m) => m.id === SUGGESTED_VIDEO_MODEL_ID) || null;
  const label = model?.label || FALLBACK_LABEL;

  /**
   * ⚠️ "NOT YET KNOWN" IS NOT "LOCKED", AND GETTING THIS WRONG SHOWS A
   * PAYING READER AN UPGRADE BUTTON. Two things arrive asynchronously —
   * the plan and the catalogue — and both read as "cannot run it" while
   * in flight. Deciding then would flash Upgrade at a Pro reader on
   * every page load. So the unresolved window is its own state: the
   * Generate button, disabled, until there is something true to say.
   */
  /**
   * ⚠️ IN FLIGHT ONLY — "error" IS AN ANSWER, NOT A WAIT. Both stores
   * report idle | loading | ready | error, and `!== "ready"` swept the
   * error in with the waiting: a catalogue fetch that failed (it has no
   * retry) left this button DISABLED FOREVER, with nothing on screen
   * saying why. A failed load falls through to the ordinary decision
   * instead — no model means Upgrade, which is at least honest about
   * not being able to confirm the reader can run it.
   */
  const pending = (s) => s === "idle" || s === "loading";
  const resolving = signedIn && (pending(planStatus) || pending(catalogStatus));

  const locked =
    signedIn &&
    !resolving &&
    (!model || isModelLocked(model, displayPlan, { signedIn }));

  /* `inThread` is no longer part of this: the whole action row is
     withheld outside a thread, just below. */
  const canGenerate = signedIn && !resolving && !locked && Boolean(model);

  /**
   * Which of the three the reader gets. One value rather than three
   * booleans, for the same reason the model picker keeps one `openMenu`:
   * two of these can never be true at once, so make that unrepresentable
   * rather than a rule to remember.
   *
   *   "signin"   — no account yet; the login popup is the next step
   *   "upgrade"  — signed in, but this model is above their plan
   *   "generate" — runnable now (disabled while `resolving`)
   */
  const action = !signedIn ? "signin" : canGenerate || resolving ? "generate" : "upgrade";

  const [requestMode] = useRequestMode();
  const options = useGenerationOptions();
  const offering = Boolean(prompt) && !handoff && inThread && canGenerate && !running && !generated;
  const request = offering ? estimateRequestFor(model, options, requestMode || undefined) : null;
  const price = useMediaPrice({ request, model });

  if (!prompt) return null;

  const modelPill = (
    <span className={GEN_PILL}>
      <VideoIcon className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
      <span data-video-suggestion-model>{label}</span>
    </span>
  );

  const run = () => {
    /* No local "started" flag: startMediaJob registers the job
       synchronously, so `running` is true on the very next render and
       the store is the single source of truth — one that survives this
       component unmounting and coming back. */
    if (!canGenerate || running || generated) return;
    // Read at click time: plan and mode may have changed since the card was drawn.
    const args = videoJobArgs({
      prompt,
      model,
      conversationId: getActiveConversationId(),
      planId: planStore.get(),
      mode: modeStore.get(),
    });
    const send = () => {
      try {
        startMediaJob(args);
      } catch (err) {
        console.error("[chat] Could not start video generation:", err);
      }
    };
    if (!askMediaSend) {
      send();
      return;
    }
    const priced = JSON.stringify(estimateRequestFor(model, args.options, args.body.mode)) === JSON.stringify(request);
    askMediaSend({
      prompt,
      model,
      options: args.options,
      mode: args.body.mode,
      conversationId: args.conversationId,
      send,
      shownPrice: priced ? price : null,
    });
  };

  return (
    /**
     * ⚠️ THE GENERATION-CARD STANDARD (user, 2026-12-12): the brand
     * artwork, an icon-tile header, the prompt centred with the model as a
     * frosted pill, and a brand-orange button. It REPLACES the November
     * look (big monochrome video icon, near-black pill) — and before that
     * a blue info frame; do not restore either.
     *
     * ⚠️ NO `role="alert"`, UNLIKE THE BLOCKED CARD. Nothing has gone
     * wrong here — this is an offer — and announcing it as an alert
     * would interrupt a screen reader to report a success.
     */
    <div data-video-suggestion className="ethos-widget my-3">
      <GenerationCard className="max-w-xl">
        <GenerationCardHeader
          icon={VideoIcon}
          title={t("chat:generationCard.video", "Video")}
          badge={request && price ? <PricePill quote={price} t={t} /> : null}
        />
        <div className={GEN_CENTER}>
          {/* ⚠️ CLAMPED TO TWO LINES. The prompt is whatever the reader
              typed, so without this the card's height is unbounded — a
              paragraph-long prompt pushed the model line and the button
              off the bottom of a short thread. Nothing is lost by hiding
              it: the prompt is the reader's OWN message, directly above. */}
          <p className="line-clamp-2 max-w-xl break-words text-[15px] leading-relaxed text-ink sm:text-base">
            {prompt}
          </p>
          {/* Not in handoff mode: there the receiving chat picks the model
              (and shows it, with the price, before anything is spent). */}
          {handoff ? null : request ? (
            <Specs quote={{ request, model }} t={t} modelPill={modelPill} />
          ) : (
            modelPill
          )}
        </div>

        {/**
         * ⚠️ NO ACTION ROW AT ALL OUTSIDE A THREAD, AND NOT AN UPGRADE.
         * There is no conversation out here to start a job in (Compare),
         * so the button cannot work — but "Upgrade to generate" would be a
         * LIE to a reader who is already on Pro, blaming their plan for a
         * surface limitation. The card still says what was asked for and
         * which model would do it; it simply offers nothing to press.
         */}
        {typeof handoff === "function" ? (
          <div className="w-full">
            <button
              type="button"
              onClick={() => {
                if (handedOff) return;
                Promise.resolve(handoff(prompt))
                  .then((sent) => sent && setHandedOff(true))
                  .catch(() => {});
              }}
              disabled={handedOff}
              data-video-suggestion-action="handoff"
              className={BUTTON}
            >
              <Play className="fill-current" aria-hidden />
              {t("chat:widgets.videoSuggestion.generate", "Generate Video")}
            </button>
          </div>
        ) : !inThread ? null : (
          <div className="w-full">
            {action === "generate" ? (
              <button
                type="button"
                onClick={run}
                /* `resolving` disables rather than hides: the reader sees
                   the button they are about to get, not a different one
                   that swaps under them a beat later. */
                disabled={running || generated || resolving}
                data-video-suggestion-state={generated ? "generated" : running ? "running" : "idle"}
                data-video-suggestion-action="generate"
                className={BUTTON}
              >
                {/* ⚠️ THE LABEL CHANGES WITH THE STATE. A disabled button
                    still reading "Generate Video" looks broken; saying
                    what already happened is the difference between a dead
                    control and a finished one. */}
                {generated ? (
                  t("chat:widgets.videoSuggestion.generated", "Video generated")
                ) : running ? (
                  t("chat:widgets.videoSuggestion.generating", "Generating…")
                ) : (
                  <>
                    <Play className="fill-current" aria-hidden />
                    {t("chat:widgets.videoSuggestion.generate", "Generate Video")}
                  </>
                )}
              </button>
            ) : action === "upgrade" ? (
              <button
                type="button"
                onClick={() => openSubscriptionPage()}
                data-video-suggestion-action="upgrade"
                className={BUTTON}
              >
                {t("common:actions.upgrade", "Upgrade")}
              </button>
            ) : (
              /**
               * ⚠️ openLoginModal(), NOT requireSignIn(prompt). The latter
               * parks a PENDING SEND that re-fires the text as a chat
               * message once the reader is back — so signing in from this
               * card would silently re-ask the very question the card was
               * answering. The prompt needs no parking: the card is a
               * stored assistant turn, so it is still on screen after
               * login and only its button changes.
               */
              <button
                type="button"
                onClick={() => openLoginModal()}
                data-video-suggestion-action="signin"
                className={BUTTON}
              >
                {t("chat:widgets.videoSuggestion.signIn", "Sign In")}
              </button>
            )}
          </div>
        )}
      </GenerationCard>

      {/**
       * ⚠️ UPGRADING RETURNS THROUGH A FULL PAGE LOAD, which is the only
       * reason this card flips to Generate afterwards: checkout leaves
       * for Stripe (window.location.assign in checkout-gate.jsx) and
       * comes back on its success_url, so the plan is re-fetched from
       * scratch and the stored card re-renders. NOTHING CALLS
       * planStore.reload() IN-PAGE. If checkout ever becomes an in-page
       * callback, this button will keep saying Upgrade to someone who
       * has just paid, and nothing here will fail to say so.
       */}
    </div>
  );
}
