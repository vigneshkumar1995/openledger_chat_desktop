/**
 * Thread — chat conversation UI, styled to match the reference design.
 *
 * Layout:
 *  - Empty state: centered "How can I help you today?" + composer + suggestion pills
 *  - Active state: scrolling messages + composer docked at the bottom
 *
 * assistant-ui provides token streaming, optimistic user messages,
 * auto-scroll (respects manual scroll-up) and an aria-live region.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActionBarPrimitive,
  AttachmentPrimitive,
  AuiIf,
  BranchPickerPrimitive,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  useMessagePartFile,
  useThreadViewportStore,
} from "@assistant-ui/react";
import {
  Bot,
  ChevronDown,
  Check,
  Copy,
  Mic,
  Paperclip,
  Pencil,
  RotateCcw,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { MarkdownText } from "./markdown-text";
import { ErrorNotice } from "./error-notice";
import { FailedVideoNote } from "./failed-video-note";
import { InfoNotice, InfoNoticeAction } from "./info-notice";
import { GuestCreditsNotice } from "./guest-credits-notice";
import { useGuestCreditsSync } from "@/lib/guest/credits";
import { PlanNotice } from "./plan-notice";
import { SlowResponseNotice } from "./slow-response-notice";
import {
  clearGuestLimit,
  guestLimitMessage,
  readGuestLimit,
  useGuestLimit,
  setGuestInsufficient,
} from "@/lib/chat/guest-limit-store";
import { isGuestLimitText } from "@/lib/chat/guest-limit-marker";
import { TextBlockedCard, isTextContentBlock } from "./text-blocked-card";
import { useIsQuickChat } from "./quick-chat-context";
import { EDITOR_CANCEL, EDITOR_FRAME, EDITOR_INPUT, EDITOR_SEND, EditRequestIcon, isLatestUserMessage } from "./edit-request";
import { codeForFailure } from "@/lib/chat/error-code-part";
import { readCreditCheck, readGuestCreditCheck } from "@/lib/billing/credit-gate";
import { clearCreditBlock, setCreditBlock } from "@/lib/billing/credit-block-store";
import { ContextLimitNotice } from "./context-limit-notice";
import { isContextLimited, useContextLimit } from "@/lib/chat/context-limit-store";
import {
  E2EE_REDACTION_NOTICE_MSG,
  dismissE2eeRedactionNotice,
  useE2eeRedactionNotice,
} from "@/lib/chat/e2ee-redaction-notice-store";
import { ModelLockNotice } from "./model-lock-notice";
import { useModelLockAlert } from "@/lib/chat/model-lock-store";
import { openLoginModal } from "@/lib/auth/login-modal";
import { AssistantWorkHeader } from "./assistant-work-header";
import { SourceCitations } from "./source-citations";
import { ResponseMediaActions } from "./response-media-actions";
import { isVideoSuggestionMessage } from "@/lib/chat/video-suggestion";
import { WorkTrace } from "./work-trace";
import { RESTORED_ERROR_PART } from "@/lib/chat/restored-error";
import { VIDEO_JOB_PART_NAME, videoPlaybackUrl } from "@/lib/chat/video-job";
import { useVideoJob } from "@/lib/chat/use-video-job";
/* The blocked-generation card, rebuilt from a stored row — see
   RestoredBlockedCard below. */
import { GenerationBlockedCard } from "./generation-blocked-card";
import { InsufficientCreditsCard } from "./insufficient-credits-card";
import { MediaSendGateProvider, useMediaCostGate, usePublishMediaSendGate } from "./media-cost-card";
import { estimateRequestFor } from "@/lib/chat/media-request-params";
import { CreditBlockNotice } from "./credit-block-notice";
import {
  CONTENT_BLOCKED,
  INSUFFICIENT_CREDITS,
  UPSTREAM_UNAVAILABLE,
} from "@/lib/chat/provider-error";
import { fallbacksFor, offersCard } from "@/lib/chat/blocked-fallbacks";
import { clampOptions } from "@/lib/ai/generation-options";
import { isModelLocked } from "@/lib/ai/model-access";
import { buildModelLockAlert } from "@/lib/chat/model-lock-message";
import { setModelLockAlert, clearModelLockAlert } from "@/lib/chat/model-lock-store";
import { markMediaUnavailable } from "@/lib/chat/media-availability";
import {
  canStartMediaJob,
  latestFinishedJobMedia,
  recordRefusedMediaJob,
  startMediaJob,
  useMediaJobs,
  useMediaJobsFor,
} from "@/lib/chat/media-jobs";
import {
  getActiveConversationId,
  useActiveConversationId,
} from "@/lib/chat/active-conversation";
import { isAnswerPending, subscribe as subscribeChatRuns } from "@/lib/chat/chat-run-registry";
import { PendingMediaJobs } from "./pending-media-jobs";
import { ACTION_BUTTON, FEEDBACK_MS } from "./answer-actions";
import { peekStamp } from "@/lib/chat/turn-stamps";
import { indexOfMessage, jobWindowKey, parseJobWindow } from "@/lib/chat/message-window";
import { CHAT_IMAGE_ATTR, openImageViewerFrom } from "@/lib/chat/image-viewer-store";
import { ChatImageViewer } from "./chat-image-viewer";
import { mediaPartsOfMessage } from "@/lib/chat/media-parts";
import { OCTA_BOX } from "./gen-loader-octa";
import { GeneratedVideo } from "./generated-video";
import { useImageReveal } from "./image-reveal";
import { ConfirmDialog } from "./confirm-dialog";
import { ModelPill } from "./model-selector";
import { ModePill } from "./mode-pill";
import { GenerationOptions } from "./generation-options";
import { useAgentChat } from "./agent-context";
import {
  clearPendingSend,
  pendingSendLock,
  readPendingSend,
  useSendGate,
} from "@/lib/chat/send-gate";
import {
  PromptImproveButton,
  PromptImproveOverlay,
  usePromptImprove,
} from "./prompt-improve";
import {
  MEDIA_PROGRESS_PART,
  MediaProgressCard,
  MediaProgressDataPart,
  GenerationLoader,
  useMediaGenerationInFlight,
  useMediaPlaceholderKind,
  useMediaPlaceholderCount,
} from "./media-progress-card";
import { ResponseSteps } from "./response-steps";
import { ComposerPrimaryAction } from "./voice-chat-button";
import { DictationTracker } from "./dictation-tracker";
import { useFollowBottom } from "@/lib/ui/use-follow-bottom";
import { composerSpeechActivity } from "@/lib/chat/speech-activity";
import { VoiceChatProvider, useVoiceChat } from "./voice-chat-context";
import { ComposerShell, ComposerExpandButton } from "./composer-shell";
import {
  modelStore,
  reloadCatalog,
  selectedModeConflict,
  selectedPrivacyConflict,
  useCatalogMode,
  useCatalogStatus,
  useModeConflict,
  useCatalogPrivacy,
  usePrivacyConflict,
  useModelCatalog,
  useSelectedModel,
  useSelectedModelEntry,
} from "@/lib/chat/model-store";
import { modeStore } from "@/lib/chat/mode-store";
import { isMatureOn, requestMatureConsent } from "@/lib/chat/mature-store";
import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import { PRIVACY_LABEL_MSGS } from "@/lib/ai/privacy";
import { MODE_LABEL_MSGS } from "@/lib/ai/modes";
import { planStore, useUserPlan } from "@/lib/chat/plan-store";
import { getPlan } from "@/lib/billing/plans";
import { useRouter } from "next/navigation";
/* Ranks the tiers, so "is there anything above this plan to sell?" does
   not become a string compare against "enterprise" — see the note in
   GuestLimitNotice. */
import { rankForPlan } from "@/lib/ai/model-access";
import { MediaResultActions } from "./media-result-actions";
import {
  shareOkAttrs,
  useCanShareFromModel,
} from "@/lib/chat/media-share-gate";
import { acceptsImageInput, acceptsVideoInput } from "@/lib/ai/capabilities";
import { getComposerAttachmentAdapter } from "@/lib/chat/attachment-adapter-ref";
import { requiredInputProblem } from "@/lib/chat/required-input";
import { CopyRequest } from "./copy-request";
import { RequestImage, RequestVideo } from "./request-image";
import { requestText } from "@/lib/chat/copyable-request";
import {
  laterResponseMedia,
  latestResponseMedia,
  reusableMediaPart,
} from "@/lib/chat/latest-response-media";
import { audioInputsFor } from "@/lib/ai/audio-inputs";
import { ComposerAudioPanel } from "./composer-audio-panel";
import { attachmentsToImageParts } from "@/lib/chat/media-attachments";
import { APP_NAME } from "@/lib/brand";
import { Trans, useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { msg, tm } from "@/lib/i18n/msg";
import { SUGGESTIONS, SUGGESTION_PILL_CLASS } from "@/lib/chat/suggestions";
import { enterInsertsNewline, useEnterInsertsNewline } from "@/lib/ui/enter-sends";

export function Thread() {
  return (
    // Voice chat state is shared between the composer's action button and
    // the call overlay, so it is owned above both.
    <VoiceChatProvider>
      <MediaSendGateProvider>
        <ThreadRoot />
      </MediaSendGateProvider>
    </VoiceChatProvider>
  );
}

function ThreadRoot() {
  // During a call the composer must be docked at the bottom: the empty
  // state centres it, which would put it right on top of the orb.
  const { isActive: inVoiceChat } = useVoiceChat();

  /**
   * ⚠️ A GENERATION MAKES THE SCREEN NON-EMPTY, EVEN THOUGH THE THREAD
   * DISAGREES. The layout below is driven by ThreadPrimitive's `empty`,
   * which asks the RUNTIME how many messages it holds — and a media job
   * deliberately never enters the runtime. So starting a generation from
   * a New Chat left the welcome hero and its CENTRED composer on screen,
   * withheld the docked composer, and rendered the progress panel
   * underneath all of it: input at the top, generation at the bottom.
   *
   * Scoped to this conversation, so a job running in another one cannot
   * change the layout here.
   */
  const conversationId = useActiveConversationId();
  const hasJobs = useMediaJobsFor(conversationId).length > 0;
  // Read directly rather than through ThreadPrimitive.If: the container
  // below has to cover "messages OR jobs", which the primitive cannot
  // express on its own.
  const hasMessages = useAuiState((s) => (s?.thread?.messages?.length ?? 0) > 0);

  return (
    <ThreadPrimitive.Root className="flex h-full flex-col bg-canvas">
      {/*
        ⚠️ MARKED SO THE COMPOSER CAN FIND IT. Sending animates the view
        down to the newest message, which needs the scrolling element
        itself — and the viewport store's `element.viewport` is never
        populated here (measured null), so the store's own
        scrollToBottom was the only thing left and it lands in one
        frame. An explicit attribute is a contract this file owns;
        matching on the Tailwind classes would break the moment they
        are edited.
      */}
      <ThreadPrimitive.Viewport data-thread-viewport="" className="flex-1 overflow-y-auto">
        {/* Welcome / empty state — vertically centered */}
        {!inVoiceChat && !hasJobs && <WelcomeState />}

        {/*
          ⚠️ ONE CONTAINER FOR BOTH, AND THAT IS THE ALIGNMENT FIX.
          Generations used to sit in a second box of their own — same
          max-width, but WITHOUT the `py-8` and `gap-6` this one carries.
          So the identical turn sat higher while generating than it did
          after a reload, when it became an ordinary message in here.
          Sharing the container means there is no second set of spacing
          rules that can disagree.

          `ThreadPrimitive.Messages` renders nothing while the thread is
          empty, so a conversation that holds only a generation is safe.
        */}
        {(hasMessages || hasJobs) && (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
            <ThreadPrimitive.Messages
              components={{ UserMessage, AssistantMessage }}
            />
            <TrailingJobs />
          </div>
        )}
      </ThreadPrimitive.Viewport>

      {/* ONE viewer for the conversation, holding whichever image is
          open — not a hidden dialog per picture. Inside Root so it has
          the thread context it reads its image list from. */}
      <ChatImageViewer />

      {/* Bottom composer — once the conversation has started, and always
          during a call so the cancel button has somewhere to live. */}
      {/* ⚠️ EXCLUSIVE BRANCHES, OR THE COMPOSER RENDERS TWICE. Once a
          conversation has BOTH messages and a running generation, an
          additional unconditional <ComposerDock /> would stack a second
          one under the first. */}
      {inVoiceChat || hasJobs ? (
        <ComposerDock />
      ) : (
        <AuiIf condition={(s) => !s.thread.isEmpty}>
          <ComposerDock />
        </AuiIf>
      )}
    </ThreadPrimitive.Root>
  );
}

/** Hero + centred composer, shown until the conversation starts. */
function WelcomeState() {
  const { t } = useTranslation("chat");
  return (
    <AuiIf condition={(s) => s.thread.isEmpty}>
      <div className="mx-auto flex min-h-full w-full min-w-0 max-w-3xl flex-col items-center justify-center gap-8 px-4 py-10">
        <div className="w-full text-center">
          <h1 className="font-display text-4xl font-medium leading-[1.08] tracking-tight text-ink sm:text-5xl">
            {/* Ask anything.
            <br /> */}
            <span className="italic">{t("welcome.title", "HeyOpen.")}</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-balance text-[15px] leading-relaxed text-muted">
            {t("welcome.subtitle", "A private, multi-model AI experience with no account required to start.")}
          </p>
        </div>
        <div className="w-full">
          <Composer />
          <Suggestions />
        </div>
      </div>
    </AuiIf>
  );
}

/**
 * The docked composer at the bottom of the thread.
 *
 * z-40 puts it ABOVE the voice chat overlay (z-30) — that layering is
 * what keeps the composer visible and clickable during a call, whatever
 * height it grows to.
 */
function ComposerDock() {
  const { t } = useTranslation("chat");
  return (
    <ThreadPrimitive.ViewportFooter className="relative z-40 bg-canvas">
      <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2">
        <div className="relative">
          <ScrollToBottom />
          <Composer />
        </div>
        <p className="mt-2 text-center text-[11px] text-faint">
          {t("composer.disclaimer", "{{appName}} can make mistakes. Please verify important information.", { appName: APP_NAME })}
        </p>
      </div>
    </ThreadPrimitive.ViewportFooter>
  );
}

/* ---------------- composer (shared by empty + bottom) ------------- */

/** How long the send-scroll stays animated before streaming resumes instant follow. */
const SMOOTH_SCROLL_WINDOW_MS = 500;

/**
 * Start an image/video generation from what is in the composer.
 * ------------------------------------------------------------------
 * ⚠️ THE ATTACHMENTS GO TOO. Media sends skip the chat runtime, which is
 * what normally turns attachments into message parts — so a picture
 * attached for image-to-video or image-to-image used to be dropped: the
 * job went out as text only, the model generated from the prompt alone,
 * and the image stayed in the composer. The route now uses the image
 * (/images/edits, first video frame) or refuses clearly when the model
 * cannot take one (lib/ai/reference-image.js).
 *
 * The composer is cleared before the (async) resize, so a second Enter
 * cannot dispatch the same send twice.
 */
async function startMediaJobFromComposer(
  composer,
  { prompt, model, conversationId, reuseMedia = null, options = modelStore.getOptions(), mode = modeStore.get() || undefined },
) {
  const pending = composer.getState().attachments;
  composer.setText("");
  if (pending.length) {
    composer.clearAttachments().catch(() => {});
  }
  let attachments = [];
  try {
    attachments = await attachmentsToImageParts(pending);
  } catch (err) {
    console.error("[media] could not read the attached image", err);
  }

  /**
   * Nothing attached, but the assistant's last turn produced something
   * this model can edit — see lib/chat/latest-response-media.js.
   *
   * ⚠️ ONLY WHEN THE COMPOSER IS EMPTY. An upload is an explicit
   * choice and outranks an inference, which is why this is a fallback
   * rather than a merge.
   */
  if (attachments.length === 0 && reuseMedia) {
    const part = await reusableMediaPart(reuseMedia);
    /**
     * ⚠️ IT CAN FAIL, AND THE SEND MUST NOT CONTINUE WHEN IT DOES.
     * The composer was allowed past the required-input check on the
     * strength of this media EXISTING — `reuseRef.current` is a
     * descriptor, not bytes. Building the part is what actually
     * fetches them, and for a video that is a real network call: a
     * generated clip is a URL behind our own proxy, not a data: URL
     * like an image, so an expired or unreachable one returns null.
     *
     * The old code just carried on with an empty `attachments`. The
     * job then went to a video-to-video model with NO source — which
     * the gateway answers with a 500, and the card showed a failed
     * turn whose request appeared to have no video in it, because it
     * genuinely did not. Validated on a promise, sent without it:
     * exactly the hole the image path was closed against.
     */
    if (!part) {
      return {
        ok: false,
        problem:
          String(reuseMedia.mediaType || "").startsWith("video/")
            ? tx("chat:composer.reuse.videoGone", "That video is no longer available to reuse. Please upload a video to continue.")
            : tx("chat:composer.reuse.imageGone", "That image is no longer available to reuse. Please upload an image to continue."),
      };
    }
    attachments = [part];
  }
  startMediaJob({
    prompt,
    model,
    options,
    conversationId,
    // Read at send time by default: the user may change mode between generations.
    body: { planId: planStore.get(), mode },
    attachments,
  });
  return { ok: true };
}

/**
 * The catalogue failed, so there is no model to send with.
 *
 * ⚠️ THE COMPOSER HAS TO SAY THIS, NOT JUST THE PICKER. The picker owns
 * the retry, but it is a panel the user has to open — and the symptom
 * they actually meet is a send that does nothing. Stating it beside the
 * input is what connects the dead Send button to its cause.
 *
 * Shown when the load failed OR when nothing is selected: those are the
 * same condition from two directions, and a guest whose allowlist
 * matches nothing in the catalogue reaches the second without the first.
 */
function CatalogFailureNotice() {
  const { t } = useTranslation("chat");
  const status = useCatalogStatus();
  const [selected] = useSelectedModel();
  if (status !== "error" && selected) return null;

  return (
    /**
     * ⚠️ AN INFORMATIONAL CARD ABOVE THE COMPOSER, NOT A RED STRIP
     * INSIDE IT (2026-11-23). Nothing the reader did failed — the
     * catalogue simply has not arrived — which is the distinction
     * info-notice.jsx draws in its own header, so this was filed under
     * the wrong frame from the start. It now matches the guest-cap
     * panel exactly, including in the light theme.
     *
     * ⚠️ "Try again" IS THE ACTION PILL NOW. Inline underlined text
     * inside a sentence was the only retry in the app that did not look
     * like the others; as an InfoNoticeAction it reads as the same kind
     * of control as Top Up and Sign in / Sign up.
     */
    <InfoNotice
      data-catalog-failure="true"
      action={
        <InfoNoticeAction data-catalog-failure-action="retry" onClick={() => reloadCatalog()}>
          {t("notices.catalogFailure.retry", "Try again")}
        </InfoNoticeAction>
      }
    >
      {t("notices.catalogFailure.body", "The model list could not be loaded, so there is no model to send with.")}
    </InfoNotice>
  );
}

/**
 * The selected model cannot serve the chosen speed mode.
 *
 * ⚠️ THE MODEL IS NOT MOVED, AND THAT IS WHY THIS EXISTS. Choosing a
 * mode used to drop incompatible models out of the catalogue, and the
 * store quietly reselected something else — so the user's model changed
 * under them with nothing said. The selection now stands and this says
 * why it cannot be sent, naming BOTH ways out: the model, or the mode.
 *
 * Sits in the same slot as CatalogFailureNotice. They cannot both be
 * live: that one needs no selection, this one needs a selected model.
 */
/**
 * The same, for the PRIVACY FILTER.
 *
 * ⚠️ A SECOND NOTICE, NOT A SHARED ONE. Both say "you cannot send
 * this", but they are undone by two different controls, and a reader
 * facing one message with two sliders on screen cannot tell which to
 * move. Each names its own way out.
 */
function PrivacyConflictNotice() {
  const { t } = useTranslation("chat");
  const blocked = usePrivacyConflict();
  const privacy = useCatalogPrivacy();
  if (!blocked) return null;

  return (
    /* Same frame and slot as the catalogue card — see its note. No
       action pill: the way out is the header's own filter, and a button
       here would be a third control for it. */
    <InfoNotice data-privacy-conflict="true">
      {t(
        "notices.privacyConflict",
        "{{model}} isn’t allowed by the {{filter}} privacy filter. Pick another model, or lower the filter in the header.",
        { model: blocked.label, filter: tm(t, PRIVACY_LABEL_MSGS[privacy]) },
      )}
    </InfoNotice>
  );
}

function ModeConflictNotice() {
  const { t } = useTranslation("chat");
  const blocked = useModeConflict();
  const mode = useCatalogMode();
  if (!blocked || !mode) return null;

  return (
    /* Same frame and slot as the other two. No action pill, for the
       reason the privacy card gives: the two ways out are the model
       picker and the mode control, both already on screen. */
    <InfoNotice data-mode-conflict="true">
      {t(
        "notices.modeConflict",
        "{{model}} isn’t available in {{mode}}. Pick another model, or switch the speed mode back to Default.",
        { model: blocked.label, mode: tm(t, MODE_LABEL_MSGS[mode]) },
      )}
    </InfoNotice>
  );
}

/**
 * The guest's daily message allowance is spent.
 *
 * ⚠️ IT BELONGS BESIDE THE INPUT, NOT IN THE THREAD. This used to arrive
 * as a streamed assistant turn: the apology sat in the conversation,
 * was saved to IndexedDB, and came back on every reload as something
 * the model appeared to have said. The cap is a property of the
 * session, so it is stated where the session is — the same slot as the
 * three notices above, which are also "you cannot send, and here is
 * why".
 *
 * ⚠️ THE WORDING IS THE BACKEND'S. It sends the sentence with the 429
 * and we print it verbatim, so a change of copy there needs no release
 * here. GUEST_LIMIT_FALLBACK covers a 429 that carries no message.
 *
 * ⚠️ ONE BUTTON, THOUGH THE REFERENCE SHOWS TWO. "Sign up for free" and
 * "Sign in" would open the SAME modal: openLoginModal() takes no
 * arguments and that surface already offers both (the account menu
 * calls its single action "Sign in / Sign up"). Two buttons leading to
 * one identical place is a worse answer than one honest button.
 */
/**
 * A turn that failed while the page was open.
 *
 * ⚠️ THE GUEST CAP IS THE ONE FAILURE THIS DRAWS NOTHING FOR, and
 * finding that out cost a round of verification: suppressing it in
 * MediaAwareText covered only turns RESTORED from storage. A live
 * refusal takes this path instead, so the cap rendered in the thread
 * anyway — marker and all — while the notice above the composer said
 * the same thing. Both renderers have to know.
 *
 * ⚠️ GATED ON THE STORE, NOT ON THE ERROR TEXT. ErrorPrimitive.Message
 * renders the text itself and does not hand it to us, so there is
 * nothing here to match a marker against. The store is safe to key on
 * because a capped guest cannot send: no other live failure can be on
 * screen while it is set. The restored path, which DOES see the text,
 * still matches the marker exactly.
 */
function LiveFailure() {
  const { limited } = useGuestLimit();
  const quickChat = useIsQuickChat();

  /**
   * The route's code for THIS failure, read off the live message.
   *
   * ⚠️ THE REGENERATE PATH NEVER LOOKED, AND THAT WAS THE BUG. Reported
   * 2026-11-21 with two screenshots: the first attempt drew a card and
   * pressing Regenerate drew the plain red strip. The first attempt is
   * a MEDIA JOB (PendingMediaJobs reads the code); a regenerate is an
   * ordinary turn through the chat runtime, and this renderer read
   * nothing but the error text.
   *
   * ⚠️ THE PART ARRIVES UNDER A DIFFERENT TYPE HERE than it does in
   * media-jobs — see lib/chat/error-code-part.js, which is why that
   * lookup is shared rather than copied.
   */
  const parts = useAuiState((s) => s.message?.parts);
  /**
   * ⚠️ THE SENTENCE AS WELL AS THE PART, BECAUSE MOST FAILURES CARRY NO
   * PART. withErrorCode wraps only the image and video streams; a
   * pre-stream 400 has no parts at all. The runtime does expose the
   * text here — `ErrorPrimitive.Message` renders it, and this is where
   * it reads it from — so codeForFailure can fall back to recognising
   * the one sentence this app writes for a spent balance.
   */
  const errorText = useAuiState((s) => s.message?.status?.error?.message);
  const errorCode = codeForFailure({ parts, text: errorText });
  const modelId = useAuiState((s) => s.message.metadata?.custom?.model?.id);
  const modelLabel = useAuiState((s) => s.message.metadata?.custom?.model?.label);
  const modelKind = useAuiState((s) => s.message.metadata?.custom?.model?.kind);
  /* The prompt lives on the QUESTION, which is the message before this
     one — the same walk JobSlot makes. One selector per value: an
     object-building selector is a new identity every call. */
  const messages = useAuiState((s) => s.thread?.messages);
  const selfId = useAuiState((s) => s.message.id);

  const catalog = useModelCatalog();
  const { plan } = useUserPlan();
  const { signedIn } = useSendGate();
  const conversationId = useActiveConversationId();

  const kind = modelKind === "video" ? "video" : "image";
  const isMedia = modelKind === "image" || modelKind === "video";
  const model = catalog.find((m) => m.id === modelId);

  /**
   * Did the question carry a picture?
   *
   * ⚠️ IT DECIDES THE DIRECTION, NOT WHETHER WE CAN REPLAY IT. Most
   * video models publish both `text-to-video` and `image-to-video`, so
   * without this an image-to-video failure would resolve as
   * text-to-video and offer a model that ignores the picture — the same
   * request silently turned into a different one.
   */
  const hadImage = useMemo(
    () => questionHasReferenceImage(messages, selfId),
    [messages, selfId],
  );

  const fallbacks = useMemo(
    () =>
      isMedia
        ? fallbacksFor(catalog, {
            failedModel: model,
            refusal: errorCode === CONTENT_BLOCKED,
            requireDifferentProvider: errorCode === UPSTREAM_UNAVAILABLE,
            /**
             * ⚠️ FALSE, UNCONDITIONALLY — retryWith below calls
             * startMediaJob with no attachments, so an alternative that
             * needs the picture cannot be given one however much the
             * thread still holds. The live media-job card is the one
             * path that can, and it passes true.
             */
            canSupplyImage: false,
            hadImage,
          })
        : [],
    [isMedia, catalog, model, errorCode, hadImage],
  );
  const offersFallback = isMedia && offersCard(errorCode, fallbacks);

  /** The text of the user message immediately before this one. */
  const prompt = useMemo(() => {
    const list = Array.isArray(messages) ? messages : [];
    const index = list.findIndex((m) => m?.id === selfId);
    if (index <= 0) return "";
    const asked = list[index - 1];
    if (asked?.role !== "user") return "";
    return (asked.content || [])
      .filter((c) => c?.type === "text")
      .map((c) => c.text)
      .join(" ")
      .trim();
  }, [messages, selfId]);

  if (limited) return null;

  const retryWith = (target) => {
    if (isModelLocked(target, plan, { signedIn })) {
      setModelLockAlert(buildModelLockAlert({ model: target, signedIn, catalog }));
      return;
    }
    clearModelLockAlert();
    /* A NEW JOB, for the reason RestoredBlockedCard gives: the failed
       turn is not a job that can be restarted, so the only thing left
       is to ask again from the prompt. */
    startMediaJob({
      prompt,
      model: target,
      options: clampOptions(target, modelStore.getOptions()),
      conversationId,
      body: { planId: planStore.get(), mode: modeStore.get() || undefined },
    });
  };

  /**
   * ⚠️ WRAPPED IN MessagePrimitive.Error EITHER WAY. That wrapper is
   * what makes any of this render only on a failed turn; swapping the
   * card in OUTSIDE it would draw a card on every message.
   */
  const card =
    errorCode === INSUFFICIENT_CREDITS ? (
      /* No prompt needed: it offers a top-up, not a replay. */
      <InsufficientCreditsCard kind={isMedia ? kind : "text"} />
    ) : offersFallback && prompt ? (
      <GenerationBlockedCard
        kind={kind}
        blockedModelLabel={modelLabel || modelId}
        reason={errorCode}
        fallbacks={fallbacks}
        onRetry={retryWith}
      />
    ) : isTextContentBlock({ quickChat, mediaKind: modelKind, errorCode, text: errorText }) ? (
      <TextBlockedCard label={modelLabel} text={errorText} />
    ) : null;

  if (card) {
    return <MessagePrimitive.Error>{<div className="ml-9 sm:ml-10">{card}</div>}</MessagePrimitive.Error>;
  }

  /**
   * ⚠️ NO `tone` HERE ANY MORE, AND IT MUST NOT COME BACK AS A TIDY-UP.
   * This used to read the error out of the store and pass
   * tone="warning" for a refusal or an unnamed failure, because
   * ErrorPrimitive.Message renders the text itself and ErrorNotice's
   * own text-matching sees a React ELEMENT here, never a sentence —
   * so a live turn went red while the very same turn, restored from
   * storage, came back amber.
   *
   * Classic Chat now draws ONE treatment for every failure, so there is
   * no second severity for the two paths to disagree about and the
   * selector that kept them in step has nothing left to decide. The
   * warning/error split lives in Compare, where the cards sit side by
   * side. Re-introducing a tone here would reopen exactly the live-vs-
   * restored gap that comment was written about.
   */
  return (
    <MessagePrimitive.Error>
      <ErrorPrimitive.Root className="ml-9 sm:ml-10">
        <ErrorNotice>
          <ErrorPrimitive.Message className="block whitespace-pre-wrap" />
        </ErrorNotice>
      </ErrorPrimitive.Root>
    </MessagePrimitive.Error>
  );
}

/** Exported for its test (components/chat/__tests__/chat-quota-status.test.jsx). */
export function ChatQuotaStatus() {
  const { t } = useTranslation("chat");
  const { limited, credits } = useGuestLimit();
  const { signedIn } = useSendGate();
  if (limited) return null;
  /**
   * ⚠️ A GUEST SEES CREDITS AND NOTHING ELSE (2026-12-15). No daily count,
   * not even while the balance loads: that gap used to fall through to the
   * daily line below and show "5 of 5" before "100 of 100". Until the
   * balance arrives an empty line of the same height holds the place, so
   * the composer does not jump when it appears.
   */
  if (!signedIn) {
    if (!credits || !Number.isFinite(credits.remaining) || !Number.isFinite(credits.allowance)) {
      return <p className="mb-2 px-1 text-[13px]" aria-hidden="true" data-chat-quota="loading">{"\u00a0"}</p>;
    }
  }
  if (credits && Number.isFinite(credits.remaining)) {
    return Number.isFinite(credits.allowance) ? (
      <p className="mb-2 px-1 text-[13px] tabular-nums text-muted" data-chat-quota="credits">
        {t("composer.credits", {
          /* Whole credits, floored like every credit figure (it read "49.713 of 50"; user, 2026-12-15).
             Rounded to 1e-6 first so float noise cannot floor away a real credit (formatCreditsCompact). */
          count: Math.floor(Math.round(Math.max(0, credits.remaining) * 1e6) / 1e6),
          allowance: Math.floor(Math.round(Math.max(0, credits.allowance) * 1e6) / 1e6),
          defaultValue_one: "{{count}} of {{allowance}} free credit remaining",
          defaultValue_other: "{{count}} of {{allowance}} free credits remaining",
        })}
      </p>
    ) : null;
  }
  /* No "N of M free chats remaining today" for a signed-in reader any more (user, 2026-12-15):
     the daily allowance still applies and its limit card still shows; only the count line is gone. */
  return null;
}

/** Where "Upgrade" goes — the same page the premium-model card uses. */
const LIMIT_UPGRADE_HREF = "/subscription";

function GuestLimitNotice() {
  const { t } = useTranslation("chat");
  const { limited, message, fromBackend, remaining, perDay } = useGuestLimit();
  /**
   * ⚠️ THE SAME CARD NOW SERVES A SIGNED-IN READER, so the ACTION has
   * to follow who is looking at it. "Sign in" is useless advice to
   * someone already signed in, and it was the only button this had.
   *
   * ⚠️ THE MESSAGE IS STILL THE BACKEND'S. Studio already distinguishes
   * "for guest access" from the plan wording, so nothing here invents
   * copy to tell the two cases apart — only the button changes.
   *
   * ⚠️ AND THE TOP TIER IS OFFERED NOTHING. An Enterprise reader who
   * hits a cap has no higher tier to buy, so they get the sentence and
   * no button rather than a control that leads to a page with nothing
   * for them. Ranked rather than compared to the literal "enterprise"
   * so a renamed or newly added tier does not silently fall through to
   * "Upgrade".
   */
  const { signedIn } = useSendGate();
  const { displayPlan } = useUserPlan();
  const router = useRouter();
  const atTopTier = rankForPlan(displayPlan) >= rankForPlan("enterprise");
  const action = !signedIn ? "signin" : atTopTier ? "none" : "upgrade";
  /**
   * ⚠️ THE SENTENCE FOLLOWS THE READER TOO, NOT JUST THE BUTTON. When
   * the backend sends nothing we compose it, and the old template said
   * "for guest access … Sign in" to everyone — so a Free account saw
   * guest wording beside an Upgrade button. The backend's own sentence
   * still wins whenever there is one.
   */
  const body = fromBackend
    ? message
    : guestLimitMessage({
      remaining,
      perDay,
      audience: {
        kind: !signedIn ? "guest" : atTopTier ? "top" : "upgradable",
        planName: getPlan(displayPlan)?.name,
      },
    });
  /**
   * ⚠️ TWO REFUSALS WERE STACKING, AND THEY LOOKED LIKE TWO FAULTS.
   * This notice and ModelLockNotice read different stores and neither
   * knew about the other, so a guest who was BOTH over the daily cap
   * and had just tried a premium model saw both cards at once — two
   * panels, two buttons, both leading to the same sign-up.
   *
   * The lock wins. It is the newer, more specific refusal: it was
   * raised by the reader's last action, while the cap is a standing
   * condition of the session.
   *
   * ⚠️ HIDDEN, NOT CLEARED. The cap is still true while this is
   * suppressed, and nothing would put it back — clearing the store
   * here would lose it for good. Picking a selectable model calls
   * clearModelLockAlert() (see model-selector's choose()), which lets
   * this one return on its own.
   */
  const lock = useModelLockAlert();
  if (!limited || lock) return null;
  /* A guest blocked for any reason — credits spent, the balance unreadable,
     or the gateway's own daily cap — gets the one Sign in card (2026-12-15,
     "show the card for both"). Signed-in readers keep the plan card below. */
  if (!signedIn) {
    return <GuestCreditsNotice onSignIn={openLoginModal} />;
  }

  return (
    /* ⚠️ NOT AN ErrorNotice, AND THE FRAME IS WHERE THAT IS SAID. The
       day's allowance being spent is not a failure to recover from:
       nothing went wrong. InfoNotice carries the info mark and tint;
       the three in-composer notices keep the red alert badge, because
       each of those reports something that actually broke.

       Named for the suite: the composer's other notices share this one
       frame and are otherwise distinguishable only by their prose — and
       this one's prose is the backend's, which we deliberately do not
       pin. Same convention as data-first-login. */
    <InfoNotice
      data-guest-limit="true"
      data-limit-variant={action}
      /* ⚠️ WHICH VARIANT RENDERED IS AN ATTRIBUTE, NOT PROSE. The
         sentence belongs to the backend and is deliberately not
         pinned, so the suite would have nothing else to assert on.
         Mirrors data-model-lock-action on the premium card.

         ⚠️ AND THE TOP TIER GETS NO BUTTON AT ALL — null, not a
         disabled control: there is no higher tier to send them to. */
      action={
        action === "none" ? null : (
          <InfoNoticeAction
            data-limit-action={action}
            onClick={() =>
              action === "signin" ? openLoginModal() : router.push(LIMIT_UPGRADE_HREF)
            }
          >
            {/* CONNECT_WALLET_LABEL, not a local "Sign in": this button
                opens the same dialog as the sidebar and header, and three
                controls for one action must not read as three. */}
            {action === "signin" ? t("app:auth.connectLabel", "Sign in / Sign up") : t("common:actions.upgrade", "Upgrade")}
          </InfoNoticeAction>
        )
      }
    >
      {body}
    </InfoNotice>
  );
}

/**
 * The chat memory limit, for THIS conversation.
 *
 * ⚠️ THE ID IS READ HERE, NOT INSIDE THE NOTICE. Classic Chat and
 * Compare keep their conversation in different places — this one
 * publishes it through active-conversation.js, Compare holds it in its
 * own screen state — so the shared card takes a boolean and neither
 * surface has to teach it about the other.
 *
 * ⚠️ AND IT DOES NOT STAND DOWN FOR THE MODEL LOCK, unlike the guest
 * cap. Those two are rival answers to "why can I not send?" and the
 * newer one wins; this is not a rival. A locked conversation refuses
 * every model, so picking a different one — the lock's way out —
 * changes nothing here, and hiding this would leave the reader
 * repeatedly fixing the wrong problem.
 */
function ChatContextLimitNotice() {
  const conversationId = useActiveConversationId();
  const limited = useContextLimit(conversationId);
  return <ContextLimitNotice limited={limited} />;
}

/**
 * "Earlier encrypted messages aren't shared with this model." — once per
 * conversation, the first time a send to a normal model left its earlier
 * E2EE turns out (lib/e2ee/redact-history.js). Informational: nothing
 * failed, so it can be dismissed.
 */
function E2eeRedactionNotice() {
  const { t } = useTranslation("chat");
  const conversationId = useActiveConversationId();
  const showing = useE2eeRedactionNotice(conversationId);
  if (!showing) return null;
  return (
    <InfoNotice data-e2ee-redaction="true" onDismiss={() => dismissE2eeRedactionNotice(conversationId)}>
      {tm(t, E2EE_REDACTION_NOTICE_MSG)}
    </InfoNotice>
  );
}

/**
 * "Your answer is still being written" — this conversation was opened
 * while its answer was still arriving from a visit the reader cut short
 * (lib/chat/chat-run-registry.js carries the request on; chat-screen
 * reopens the chat once the answer is saved). Without it the question
 * sat alone with no sign anything was coming.
 *
 * Only while THIS runtime is idle: a runtime that is streaming its own
 * answer already shows the usual working header.
 */
export const BACKGROUND_ANSWER_MSG = msg("chat:backgroundAnswer.pending", "Your answer is still being written. It will appear here when it's ready.");

function BackgroundAnswerNotice() {
  const { t } = useTranslation("chat");
  const conversationId = useActiveConversationId();
  const pending = useSyncExternalStore(
    subscribeChatRuns,
    () => isAnswerPending(conversationId),
    () => false,
  );
  const ownRun = useAuiState((s) => Boolean(s?.thread?.isRunning));
  if (!pending || ownRun) return null;
  return (
    <InfoNotice data-background-answer="true">
      {tm(t, BACKGROUND_ANSWER_MSG)}
    </InfoNotice>
  );
}

function Composer() {
  const { t } = useTranslation("chat");
  // Dictating: the message line fills in live (read-only); the recording overlay covers the toolbar row.
  const isDictating = useAuiState((s) => s.composer.dictation != null);
  const inputRef = useRef(null);
  const wasDictating = useRef(false);
  useEffect(() => {
    const ended = wasDictating.current && !isDictating;
    wasDictating.current = isDictating;
    if (!ended) return undefined;
    // Stop only stops: hand the box back with the caret after the last
    // word, which can land a beat after the session ends.
    const timer = setTimeout(() => {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange?.(el.value.length, el.value.length);
    }, 100);
    return () => clearTimeout(timer);
  }, [isDictating]);
  // Shows the input's scrollbar only while it is being scrolled.
  const onComposerScroll = useQuietScrollbar();
  /*
   * Dictated words are written into the box, which the browser does not
   * follow once it is full: keep the newest words in view while
   * dictating, unless the user scrolls up (lib/ui/use-follow-bottom.js).
   * The text is read only while dictating, so typing re-renders nothing here.
   */
  const dictatedText = useAuiState((s) => (s.composer.dictation != null ? s.composer.text : ""));
  useFollowBottom(inputRef, { running: isDictating, text: dictatedText });
  /**
   * The conversation is past the chat memory limit, so the input below
   * is dead.
   *
   * ⚠️ THE INPUT IS DISABLED, WHICH NO OTHER REFUSAL HERE DOES. A
   * spent cap and a model lock leave the box typable on purpose: the
   * text is still wanted, it just has to wait for tomorrow or for a
   * different model. There is nothing to wait for here — this
   * conversation cannot carry another message at all — and the brief
   * asks for the input to be disabled, so what the reader types would
   * have nowhere to go.
   */
  const contextLimited = useContextLimit(useActiveConversationId());
  /**
   * The guest's daily allowance is spent.
   *
   * ⚠️ THE INPUT, BECAUSE THE SEND BUTTON ALONE WAS NOT ENOUGH.
   * voice-chat-button already greys Send at the cap, but Enter never
   * consults a disabled button — the send-path guard below is what
   * actually refuses, and with the box still live and lit the refusal
   * looked like the app had simply swallowed the message. Disabling it
   * is the same statement the chat-memory limit makes one line up, for
   * the same reason: a box that cannot send should not invite typing.
   *
   * ⚠️ A STATEMENT, NOT AN ENFORCEMENT, exactly as the memory limit's
   * note says. The guards in onSubmit and the dictation path stay.
   */
  const { limited: guestLimited, reason: guestLimitReason } = useGuestLimit();
  // Only models that can actually read images get an attach button —
  // otherwise the gateway rejects the message with an opaque 400.
  //
  // Two different signals, because the gateway publishes only one of
  // them: chat models advertise `vision`, while generation models carry
  // a capability resolved locally (lib/ai/capabilities.js). Both an
  // image-to-image editor and an image-to-video animator take a
  // reference image despite reporting no `vision`.
  const model = useSelectedModelEntry();
  const acceptsImage = Boolean(model?.vision) || acceptsImageInput(model);
  /**
   * A video-to-video model takes a CLIP, and nothing above asked about
   * that — which is the whole of the "no paperclip on Aleph 2" report.
   * Kept separate from acceptsImage so the label and the file types can
   * differ: offering "Attach reference image" for a model that edits
   * video would be the same silent mismatch in the other direction.
   */
  const acceptsVideo = acceptsVideoInput(model);
  const acceptsAttachment = acceptsImage || acceptsVideo;
  const needsImage = Boolean(model?.requiresImage);
  /**
   * The "attach a file first" sentence, shown only after a send was
   * actually attempted.
   *
   * ⚠️ NOT DERIVED FROM "missing + required". That version is on screen
   * from the moment the model is picked, nagging about a file the
   * reader is on their way to attaching. The brief asks for it when
   * Send or Enter is pressed, which is the moment it is news.
   */
  const [requiredInputNotice, setRequiredInputNotice] = useState(null);
  /**
   * What an AUDIO model takes, or null for every other kind.
   *
   * ⚠️ NULL IS THE WHOLE SAFETY STORY HERE. Chat, image and video
   * models get `null` and every branch below falls through to the code
   * that was already there, so the composer they render is the one
   * they have always rendered. Only an audio model reads anything new.
   */
  const audio = audioInputsFor(model);

  const improve = usePromptImprove();
  const gate = useSendGate();
  const composerRuntime = useAui().composer;

  /**
   * Signing in ends the guest session, so the cap stops applying.
   *
   * ⚠️ WITHOUT THIS THE NOTICE OUTLIVES THE GUEST. The store is a module
   * singleton and nothing else clears it, so a reader who hit the cap
   * and then signed in would keep being told they were out of guest
   * messages — on an account that has its own allowance — until they
   * reloaded the page.
   */
  useEffect(() => {
    if (gate.signedIn) clearGuestLimit();
  }, [gate.signedIn]);

  /* A guest's credit balance: server-rendered with the page, and
     re-rendered after every request (the transport calls
     refreshGuestCredits → router.refresh()). Off once signed in. */
  useGuestCreditsSync(!gate.signedIn);

  /**
   * An audio clip must not outlive the model that could read it.
   *
   * ⚠️ OTHERWISE THE RECORDING FOLLOWS YOU TO A CHAT MODEL. Attach a
   * clip to whisper, change your mind, pick a chat model, press send —
   * and a base64 WAV went to /chat/completions, which is exactly the
   * mismatch the audio kinds exist to prevent. Dropping it when the
   * selection moves is also the honest signal: the control that
   * accepted it is no longer on screen, so neither should it be.
   *
   * Scoped to AUDIO attachments only: an image attached to a vision
   * model while the reader browses other vision models must survive,
   * which is the behaviour Classic Chat has always had.
   */
  const takesAudio = Boolean(audio?.audioFile);

  /**
   * Is a clip attached right now?
   *
   * Reactive, because the panel swaps between its drop zone and the
   * attached-clip row on this, and Send is gated on it. Reading
   * composerRuntime.getState() here instead would not re-render when an
   * attachment lands.
   */
  const hasAudioClip = useAuiState((s) =>
    (s.composer.attachments || []).some((a) =>
      String(a?.file?.type || a?.contentType || "").startsWith("audio/"),
    ),
  );

  /**
   * The same reactive read for the two source kinds.
   *
   * ⚠️ TWO BOOLEAN SELECTORS, NOT ONE OBJECT. useAuiState compares
   * snapshots by identity, so a selector building `{image, video}`
   * returns a fresh object on every call and re-renders forever — the
   * failure this codebase has already recorded for
   * useSyncExternalStore. Primitives have no such problem.
   */
  const hasImageAttached = useAuiState((s) =>
    (s.composer.attachments || []).some((a) =>
      String(a?.file?.type || a?.contentType || "").startsWith("image/"),
    ),
  );
  const hasVideoAttached = useAuiState((s) =>
    (s.composer.attachments || []).some((a) =>
      String(a?.file?.type || a?.contentType || "").startsWith("video/"),
    ),
  );

  /**
   * Media on the assistant's last turn that THIS model could edit.
   *
   * ⚠️ ONLY FOR THE TWO DIRECTIONS THAT EDIT THEIR OWN MEDIUM. An
   * image-to-VIDEO model also "needs an image", but reusing the last
   * picture there would quietly animate something the reader did not
   * point at — the brief scopes this to Image-to-Image and
   * Video-to-Video, and so does this.
   *
   * ⚠️ A STRING SNAPSHOT, NOT THE OBJECT. useAuiState compares by
   * identity; returning `{url, mediaType}` would be a fresh object on
   * every call and re-render forever.
   */
  const reuseKind = model?.capabilities?.includes("image-to-image")
    ? "image"
    : model?.capabilities?.includes("video-to-video")
      ? "video"
      : null;
  const threadReuse = useAuiState((s) => {
    if (!reuseKind) return "";
    const found = latestResponseMedia(s.thread?.messages, reuseKind);
    return found ? `${found.mediaType}\u0000${found.url}` : "";
  });
  /**
   * When the newest thread reply happened, so a generation can be
   * placed before or after it. Assistant turns only — the reader's own
   * prompt is not a response — and a plain number, because useAuiState
   * compares by identity.
   */
  const threadReuseAt = useAuiState((s) => {
    if (!reuseKind) return 0;
    const list = s.thread?.messages;
    if (!Array.isArray(list)) return 0;
    let at = 0;
    for (const m of list) {
      if (m?.role !== "assistant") continue;
      const ms = peekStamp(m.id);
      if (Number.isFinite(ms) && ms > at) at = ms;
    }
    return at;
  });
  /**
   * ⚠️ AND THE MEDIA JOBS, WHICH IS WHERE A FRESH GENERATION ACTUALLY
   * LIVES. A generation runs outside the runtime and renders its own
   * card, so `thread.messages` does not contain it until the
   * conversation is reloaded — reading only the thread found nothing
   * with the picture plainly on screen. Jobs win when both have
   * something: a job is in THIS session, a thread message may be
   * restored history.
   */
  const jobs = useMediaJobs();
  const reuseMedia = useMemo(() => {
    if (!reuseKind) return null;
    const [mediaType, url] = threadReuse ? threadReuse.split("\u0000") : [];
    const fromThread = url ? { mediaType, url } : null;
    const fromJob = latestFinishedJobMedia(jobs, getActiveConversationId(), reuseKind);
    return laterResponseMedia(fromThread, threadReuseAt, fromJob);
  }, [reuseKind, threadReuse, threadReuseAt, jobs]);

  /* Attaching the missing file answers the notice; so does changing
     model, since the sentence names the old one. */
  useEffect(() => {
    /* Clearing a transient notice when the thing it describes changes
       is what this effect is FOR — the sentence names a model and a
       missing file, and both have just moved. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRequiredInputNotice(null);
  }, [model?.id, hasImageAttached, hasVideoAttached]);

  /**
   * ⚠️ REFS, BECAUSE THE SUBMIT HANDLERS ARE REGISTERED IN AN EFFECT.
   * They close over whatever these values were when that effect last
   * ran, and its deps do not include the model or the attachments — so
   * reading them directly would enforce the rule against a selection
   * the reader has since changed.
   */
  const modelEntryRef = useRef(model);
  const attachedRef = useRef({ image: false, video: false });
  useEffect(() => {
    modelEntryRef.current = model;
  }, [model]);
  useEffect(() => {
    attachedRef.current = { image: hasImageAttached, video: hasVideoAttached };
  }, [hasImageAttached, hasVideoAttached]);
  const reuseRef = useRef(null);
  useEffect(() => {
    reuseRef.current = reuseMedia;
  }, [reuseMedia]);

  /**
   * The two ends of a media send, shared by the composer's own send and a
   * price card restored after a refresh, so the two cannot drift.
   *
   * ⚠️ THE RESULT IS READ, NOT DISCARDED. The reuse part is built
   * asynchronously and can fail; without this the refusal was invisible
   * and the turn went out sourceless.
   */
  const mediaSendFor = useCallback(
    ({ prompt, model: sendModel, options, mode, conversationId, reuseMedia: reuse }) =>
      () =>
        void startMediaJobFromComposer(composerRuntime, {
          prompt,
          model: sendModel,
          conversationId,
          reuseMedia: reuse,
          options,
          mode,
        }).then((result) => {
          if (result?.ok === false && result.problem) {
            setRequiredInputNotice(result.problem);
            /* The prompt was cleared on the way in; give it back so the
               reader is not retyping something that never went. */
            composerRuntime.setText(prompt);
          }
        }),
    [composerRuntime],
  );
  /**
   * The balance cannot pay for this generation: recorded as a finished,
   * refused job, so the card that reports it is the SAME card the backend
   * route produces for the models we cannot price — see
   * recordRefusedMediaJob. `clearComposer` is off for a restored card:
   * the composer then holds whatever the reader has typed since.
   */
  const mediaRefusalFor = useCallback(
    ({ prompt, model: refusedModel, options, conversationId, clearComposer = true }) =>
      () => {
        recordRefusedMediaJob({
          prompt,
          model: refusedModel,
          options,
          conversationId,
          error: tx("chat:errors.creditsNeededGenerate", "More credits are needed to generate this."),
          errorCode: INSUFFICIENT_CREDITS,
        });
        if (clearComposer) composerRuntime.setText("");
      },
    [composerRuntime],
  );
  /**
   * A price card saved before a refresh, made sendable again: the same
   * prompt, model, settings and mode it priced, into the chat now on
   * screen. `null` drops it (the model left the list).
   *
   * ⚠️ THE SOURCE IS CHECKED AT GENERATE, NOT ASSUMED. A saved card never
   * carries an upload, and reusing the last answer's picture is re-read
   * from the thread — so a model that needs a source and finds none says
   * so, exactly as Send does, instead of going out without one.
   */
  const rebuildMediaSend = useCallback(
    (saved) => {
      const entry = modelStore.getCatalog().find((m) => m.id === saved?.model?.id);
      if (!entry || (entry.kind !== "image" && entry.kind !== "video")) return null;
      const base = { prompt: saved.prompt || "", model: entry, options: saved.options || {}, mode: saved.mode || undefined };
      return {
        model: entry,
        send: () => {
          const reuse = reuseRef.current;
          const problem = requiredInputProblem({
            model: entry,
            hasImage: attachedRef.current.image || Boolean(reuse?.mediaType?.startsWith("image/")),
            hasVideo: attachedRef.current.video || Boolean(reuse?.mediaType?.startsWith("video/")),
          });
          if (problem) {
            setRequiredInputNotice(problem);
            return;
          }
          mediaSendFor({ ...base, conversationId: getActiveConversationId(), reuseMedia: reuse })();
        },
        refuse: mediaRefusalFor({ ...base, conversationId: getActiveConversationId(), clearComposer: false }),
      };
    },
    [mediaSendFor, mediaRefusalFor],
  );
  const activeConversationId = useActiveConversationId();
  const catalogStatus = useCatalogStatus();
  const mediaCost = useMediaCostGate({
    signedIn: gate.signedIn,
    selectedModelId: model?.id,
    placeKey: activeConversationId,
    restoreReady: gate.signedIn && catalogStatus === "ready",
    rebuild: rebuildMediaSend,
  });
  const { gate: gateMediaSend } = mediaCost;
  const askMediaSend = useCallback(
    ({ prompt, model: askedModel, options, mode, conversationId, send, shownPrice = null }) => {
      const refuse = mediaRefusalFor({ prompt, model: askedModel, options, conversationId, clearComposer: false });
      if (readCreditCheck({ model: askedModel, options, promptText: prompt }).verdict === "short") {
        refuse();
        return;
      }
      gateMediaSend({ request: estimateRequestFor(askedModel, options, mode), send, refuse, prompt, model: askedModel, shownPrice });
    },
    [gateMediaSend, mediaRefusalFor],
  );
  usePublishMediaSendGate(askMediaSend);

  useEffect(() => {
    if (takesAudio) return;
    const stale = (composerRuntime.getState?.().attachments || []).some(
      (a) => String(a?.file?.type || a?.contentType || "").startsWith("audio/"),
    );
    if (stale) void composerRuntime.clearAttachments();
  }, [takesAudio, composerRuntime]);
  const formRef = useRef(null);
  /**
   * Sending jumps to the newest message.
   * ------------------------------------------------------------------
   * The viewport follows new content only while the reader is ALREADY at
   * the bottom, which is what keeps it from yanking someone out of an
   * older message mid-read. The cost is that sending from up there left
   * the question — and the answer streaming in under it — off screen
   * entirely.
   *
   * ⚠️ THE STORE, NOT THE STATE HOOK. `useThreadViewport()` subscribes
   * this component to every viewport change (isAtBottom flips on each
   * scroll); reading the store in the handler re-renders nothing.
   * Optional so the composer cannot crash if it is ever mounted outside
   * a thread.
   */
  const viewportStore = useThreadViewportStore({ optional: true });

  /**
   * Drop repeats when ONE paste carries the same file more than once.
   *
   * ⚠️ WHY A PASTE WOULD EVER DO THAT. Copying a generated image through
   * the OS share sheet ("Copy" in the macOS sheet that navigator.share
   * opens) puts it on the pasteboard in several flavours — a file
   * promise and image data — and the browser can surface more than one
   * of them in `clipboardData.files`. assistant-ui adds one attachment
   * per entry, so one copied picture arrived as two attachments.
   *
   * The sheet's own menu cannot be changed: navigator.share takes only
   * { files, text, title, url } and the OS owns the target list. So the
   * duplicate is removed here, where we do have a say.
   *
   * ⚠️ INERT UNLESS IT ACTUALLY FINDS A DUPLICATE. Radix's
   * composeEventHandlers runs this first and skips assistant-ui's own
   * paste handler ONLY if preventDefault() was called — so every paste
   * this does not touch behaves exactly as before, capability checks
   * included. A throw does the same by leaving preventDefault uncalled.
   *
   * Identity is type + size + name: the flavours of one copied file
   * share all three. Two genuinely different images would have to match
   * on every one of them to be collapsed.
   */
  const dedupePastedFiles = useCallback(
    (event) => {
      try {
        const files = Array.from(event.clipboardData?.files || []);
        if (files.length < 2) return;

        const seen = new Set();
        const unique = files.filter((file) => {
          const key = `${file.type}|${file.size}|${file.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (unique.length === files.length) return; // nothing repeated

        event.preventDefault();
        for (const file of unique) {
          Promise.resolve(composerRuntime.addAttachment(file)).catch((err) => {
            console.error("[chat] Could not attach a pasted file:", err);
          });
        }
      } catch {
        /* Leave the paste to assistant-ui rather than losing it. */
      }
    },
    [composerRuntime],
  );

  /**
   * Enter submits the composer form, so a capture-phase listener stops it
   * before assistant-ui hands the message to the runtime. Capture matters:
   * on the bubble phase the send has already happened.
   */
  useEffect(() => {
    const form = formRef.current;
    if (!form) return undefined;
    /* A restored chat can still have an uncensored model selected with Mature content off: ask, keep the draft, send it once allowed. */
    const askForMature = () => {
      const model = modelStore.getCatalog().find((m) => m.id === modelStore.get()) || null;
      if (!isUnfilteredModel(model) || isMatureOn()) return false;
      requestMatureConsent({ model, onAllowed: () => form.requestSubmit() });
      return true;
    };

    /**
     * The one place a media generation is dispatched from. Both the
     * submit button and the Enter key route here, so there is no second
     * send path to drift.
     *
     * @returns {boolean} whether it handled the send
     */
    const dispatchMediaJob = () => {
      const selectedId = modelStore.get();
      const model =
        modelStore.getCatalog().find((m) => m.id === selectedId) || null;
      const kind = model?.kind;
      if (kind !== "image" && kind !== "video") return false;

      const text = composerRuntime.getState().text.trim();
      // Send is disabled at the cap, but Enter does not consult a
      // disabled button — so the limit is enforced here too. Scoped to
      // this conversation, like the count the button shows.
      const activeId = getActiveConversationId();
      if (!text || !canStartMediaJob(activeId)) return true;

      /**
       * The balance cannot pay for this generation.
       *
       * ⚠️ BEFORE startMediaJobFromComposer, SO NOTHING IS SENT. That
       * is the brief in one line: the 400 the backend would answer is
       * never asked for. The refusal is recorded as a finished job so
       * the card that reports it is the SAME card the backend route
       * produces for the models we cannot price — see
       * recordRefusedMediaJob.
       *
       * ⚠️ ONLY "short" STOPS IT. `unknown` — no published price, no
       * rate yet, no balance read yet — proceeds exactly as before.
       * 8 video and 14 image models publish no price at all, so this
       * check is silent for them by design, not by accident.
       */
      const options = modelStore.getOptions();
      const mode = modeStore.get() || undefined;
      const refuseShort = mediaRefusalFor({ prompt: text, model, options, conversationId: activeId });
      const credit = readCreditCheck({ model, options, promptText: text });
      if (credit.verdict === "short") {
        refuseShort();
        return true;
      }

      const send = mediaSendFor({ prompt: text, model, options, mode, conversationId: activeId, reuseMedia: reuseRef.current });
      /* The price card: the same options and mode it priced are the ones
         sent. Saved for this tab unless an upload is attached — the
         browser drops the file on refresh, and a replay without it would
         generate from the text alone. */
      const uploads = composerRuntime.getState().attachments?.length > 0;
      gateMediaSend({
        request: estimateRequestFor(model, options, mode),
        send,
        refuse: refuseShort,
        prompt: text,
        model,
        persist: uploads ? null : { options, mode },
      });
      return true;
    };

    /**
     * ⚠️ A FRAME LATER. At submit time the user's message is not in the
     * DOM yet, so scrolling now would stop at the OLD bottom and leave
     * the new bubble below the fold. After the frame it has landed, and
     * arriving at the bottom is also what lets the viewport's own
     * follow take over for the streaming reply — so nothing here has to
     * chase it token by token.
     */
    /**
     * ⚠️ CSS, NOT A SMOOTH scrollTo. A native smooth scroll is cancelled
     * by any direct `scrollTop` assignment, and the viewport makes one
     * the moment the message is appended — so `scrollTo({behavior:
     * "smooth"})` measured 3 sampled positions between top and bottom,
     * which is a teleport. `scroll-behavior` on the element animates
     * whatever scrolls it, the viewport's own assignment included: the
     * same journey measured 25 positions.
     *
     * ⚠️ AND ONLY FOR A MOMENT. Left on, every follow-scroll of the
     * streaming reply would animate too, and a fresh animation per token
     * stutters. The window covers the jump and then gets out of the way.
     *
     * A frame first, because the message is not in the DOM at submit
     * time and the scroll would otherwise stop at the old bottom.
     */
    const jumpToLatest = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      requestAnimationFrame(() => {
        const el =
          viewportStore?.getState().element?.viewport ||
          document.querySelector("[data-thread-viewport]");
        if (!el) return;
        const previous = el.style.scrollBehavior;
        el.style.scrollBehavior = "smooth";
        el.scrollTo({ top: el.scrollHeight });
        setTimeout(() => {
          el.style.scrollBehavior = previous;
        }, SMOOTH_SCROLL_WINDOW_MS);
      });
    };

    const onSubmit = (e) => {
      if (gate.blockIfSignedOut(composerRuntime.getState().text)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * The guest's daily allowance is spent.
       *
       * ⚠️ STOPPED HERE, BEFORE THE RUNTIME SEES IT, AND THAT IS THE
       * WHOLE DESIGN. Letting the send through produces a user message
       * in the thread and a refusal to render under it — which is the
       * "limit as a chat response" this replaced. Blocking on the send
       * path instead means no message is created at either end and the
       * typed text simply stays in the input, ready for after sign-in.
       * GuestLimitNotice above the input says why nothing happened.
       */
      if (readGuestLimit().limited) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * A guest with some free credits left, but fewer than this send is
       * estimated to need (2026-12-15): the "not enough credits" card, and
       * nothing is sent — the text stays in the box. Guests only; an
       * unpriced model or an unread balance is "unknown" and sends (the
       * server runs the same check and refuses with the same card).
       */
      if (!gate.signedIn) {
        const guestCredit = readGuestCreditCheck({
          model: modelStore.getCatalog().find((m) => m.id === modelStore.get()) || null,
          catalog: modelStore.getCatalog(),
          promptText: composerRuntime.getState().text,
          options: modelStore.getOptions(),
        });
        if (guestCredit.verdict === "short" || guestCredit.verdict === "empty") {
          if (guestCredit.verdict === "short") setGuestInsufficient({ remaining: guestCredit.available });
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      /**
       * The balance cannot cover this message.
       *
       * ⚠️ AFTER THE MEDIA DISPATCH HAS HAD ITS SAY — image and video
       * are refused in dispatchMediaJob, which reports with a CARD.
       * This branch is the text one, and it reports beside the input.
       *
       * ⚠️ ONLY "short" STOPS IT, as everywhere: an unpriced model, a
       * rate that has not loaded or a balance that has not been read
       * all answer `unknown`, and unknown sends.
       */
      const credit = readCreditCheck({
        model: modelStore.getCatalog().find((m) => m.id === modelStore.get()) || null,
        options: modelStore.getOptions(),
        promptText: composerRuntime.getState().text,
      });
      if (credit.verdict === "short") {
        setCreditBlock({ required: credit.required, available: credit.available });
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      /* Got through, so any earlier refusal is stale. */
      clearCreditBlock();

      /**
       * This conversation is past the chat memory limit.
       *
       * ⚠️ STOPPED ON THE SEND PATH, NOT ONLY ON THE BUTTON, for the
       * reason the guest cap above documents: Enter does not consult a
       * disabled button, and a media send does not use the button at
       * all. The input is disabled as well — the brief asks for that —
       * but a disabled input is a statement, not an enforcement.
       */
      if (isContextLimited(getActiveConversationId())) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * Nothing to send WITH. reconcileSelection now leaves no model
       * rather than one the user cannot call, so this is the degraded
       * catalogue arriving at the composer. Sending would hand the route
       * an empty model, which it would read as DEFAULT_MODEL_ID and
       * refuse — the notice above the input says so instead.
       */
      if (!modelStore.get()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * The model cannot serve the chosen speed mode. The button is
       * already disabled for this, but Enter does not consult a
       * disabled button — and a media send does not use the button at
       * all — so the rule is enforced on the send path itself.
       * ModeConflictNotice above the input says why.
       */
      if (selectedModeConflict() || selectedPrivacyConflict() || askForMature()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * A model that cannot run without a source file.
       *
       * ⚠️ ON THE SEND PATH, NOT ON THE BUTTON, for the same reason the
       * mode rule above is: Enter never consults a disabled button, and
       * a media send does not use the button at all. Both paths carry
       * this check because they are genuinely two paths — the button
       * bypasses the form.
       */
      {
        /* The assistant's last turn already produced something this
           model can edit, so the requirement is met without an upload
           — see latestResponseMedia. Counted as the matching medium
           because that is what it will be sent as. */
        const reusable = reuseRef.current;
        const reusedImage = Boolean(reusable?.mediaType?.startsWith("image/"));
        const reusedVideo = Boolean(reusable?.mediaType?.startsWith("video/"));
        const problem = requiredInputProblem({
          model: modelEntryRef.current,
          hasImage: attachedRef.current.image || reusedImage,
          hasVideo: attachedRef.current.video || reusedVideo,
        });
        if (problem) {
          setRequiredInputNotice(problem);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      // Before the media/text branch below: both are sends, and a
      // blocked one (above) is not.
      jumpToLatest();

      /**
       * ⚠️ A MEDIA SEND NEVER REACHES THE RUNTIME. The AI SDK's Chat is
       * single-run, so handing it a second generation while one is in
       * flight appended the message and issued no request at all —
       * measured: two user bubbles, one /api/chat call, one answer that
       * never came.
       *
       * Text is untouched: it falls through to the runtime exactly as
       * before.
       */
      if (!dispatchMediaJob()) return;
      e.preventDefault();
      e.stopPropagation();
    };

    /**
     * ⚠️ ENTER NEEDS ITS OWN HANDLER, BECAUSE assistant-ui SWALLOWS IT
     * WHILE THE THREAD IS RUNNING. With a text turn still streaming — or
     * one that hung and never closed — Enter inserted a NEWLINE instead
     * of sending, so a generation could not be started from the keyboard
     * at all. A media send does not use the thread, so it must not be
     * blocked by the thread's state.
     *
     * Capture phase, and it stops the event: the form submit below would
     * otherwise dispatch the same job a second time.
     */
    const onKeyDown = (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.nativeEvent?.isComposing || e.isComposing) return;
      /* Mobile (lib/ui/enter-sends.js, user 2026-12-18): Enter is a new
         line there and only the Send button sends, so this path — which
         would start a media generation — must let the key through too. */
      if (enterInsertsNewline()) return;
      if (gate.blockIfSignedOut(composerRuntime.getState().text)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      /**
       * Nothing to send WITH. reconcileSelection now leaves no model
       * rather than one the user cannot call, so this is the degraded
       * catalogue arriving at the composer. Sending would hand the route
       * an empty model, which it would read as DEFAULT_MODEL_ID and
       * refuse — the notice above the input says so instead.
       */
      if (!modelStore.get()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * The model cannot serve the chosen speed mode. The button is
       * already disabled for this, but Enter does not consult a
       * disabled button — and a media send does not use the button at
       * all — so the rule is enforced on the send path itself.
       * ModeConflictNotice above the input says why.
       */
      if (selectedModeConflict() || selectedPrivacyConflict() || askForMature()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      /**
       * A model that cannot run without a source file.
       *
       * ⚠️ ON THE SEND PATH, NOT ON THE BUTTON, for the same reason the
       * mode rule above is: Enter never consults a disabled button, and
       * a media send does not use the button at all. Both paths carry
       * this check because they are genuinely two paths — the button
       * bypasses the form.
       */
      {
        /* The assistant's last turn already produced something this
           model can edit, so the requirement is met without an upload
           — see latestResponseMedia. Counted as the matching medium
           because that is what it will be sent as. */
        const reusable = reuseRef.current;
        const reusedImage = Boolean(reusable?.mediaType?.startsWith("image/"));
        const reusedVideo = Boolean(reusable?.mediaType?.startsWith("video/"));
        const problem = requiredInputProblem({
          model: modelEntryRef.current,
          hasImage: attachedRef.current.image || reusedImage,
          hasVideo: attachedRef.current.video || reusedVideo,
        });
        if (problem) {
          setRequiredInputNotice(problem);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      if (!dispatchMediaJob()) return;
      // Text returns above and reaches onSubmit, which scrolls there;
      // this path stops the submit, so it scrolls for itself.
      jumpToLatest();
      e.preventDefault();
      e.stopPropagation();
    };

    form.addEventListener("keydown", onKeyDown, true);
    form.addEventListener("submit", onSubmit, true);
    return () => {
      form.removeEventListener("submit", onSubmit, true);
      form.removeEventListener("keydown", onKeyDown, true);
    };
  }, [gate, composerRuntime, viewportStore, gateMediaSend, mediaSendFor, mediaRefusalFor]);

  /**
   * Send the message the user typed before signing in.
   *
   * Runs on MOUNT as well as on the signed-in transition: logging in
   * swaps the conversation backend, which remounts this component, so a
   * transition-only effect would never fire in the case that matters.
   * The pending message is cleared ONLY after the send actually happens —
   * clearing it first is how the previous version silently swallowed it.
   */
  useEffect(() => {
    if (!gate.signedIn) return undefined;
    const pending = readPendingSend();
    if (!pending) return undefined;
    if (!pendingSendLock.take()) return undefined; // another composer has it

    composerRuntime.setText(pending);
    // A tick, so the runtime registers the text before `canSend` is read.
    const timer = setTimeout(() => {
      if (composerRuntime.getState().canSend) {
        composerRuntime.send();
        clearPendingSend();
      }
      pendingSendLock.release();
    }, 0);

    return () => {
      clearTimeout(timer);
      pendingSendLock.release();
    };
  }, [gate.signedIn, composerRuntime]);
  // When expanded, the same composer content renders inside a bottom-center
  // popup instead of inline — so every control (voice, attach, model, send)
  // stays identical and functional (one runtime, one Root, mounted once).
  const [expanded, setExpanded] = useState(false);
  const enterNewline = useEnterInsertsNewline();

  return (
    /* ⚠️ THE CAP NOTICE SITS OUTSIDE THE COMPOSER BOX, not inside it with
       the other three. It is not about what is in the input — it is
       about the session, and nothing the reader types or selects will
       clear it. Placing it above the shell also keeps it out of the
       expanded (maximised) composer, which becomes a fixed overlay. */
    <>
      {/* ⚠️ AT MOST ONE OF THESE TWO EVER RENDERS. Both are mounted —
          ModelLockNotice owns an effect that clears its alert when the
          plan or sign-in state changes, and un-mounting it would strand
          a stale alert — but GuestLimitNotice stands down while a lock
          alert is live. See its own note. */}
      <ChatQuotaStatus />
      <GuestLimitNotice />
      {/* The text half of the insufficient-credits refusal; image and
          video report with a card in the thread instead. */}
      <CreditBlockNotice />
      {/* ⚠️ ABOVE THE OTHERS, BECAUSE IT IS THE ONLY ONE NOTHING CAN
          UNDO. A guest cap ends tomorrow, a model lock ends on the next
          pick and the credit warning ends on a top-up; this
          conversation can never accept another message, whatever the
          reader changes. It also does not compete with them — it is
          scoped to one conversation, while the other three are
          properties of the session. */}
      {/* This chat's answer is still arriving from a visit the reader left. */}
      <BackgroundAnswerNotice />
      <ChatContextLimitNotice />
      {/* Earlier E2EE turns were left out of a send to a normal model. */}
      <E2eeRedactionNotice />
      {/* …and when a premium model was picked without the plan for it. */}
      <ModelLockNotice />
      {/* ⚠️ THESE THREE MOVED OUT OF THE COMPOSER ON 2026-11-23 and are
          now the same informational card as everything else in this
          slot. They were red ErrorNotices inside the input, which read
          as a request that had failed — none of them is: the catalogue
          has not loaded, or the selection disagrees with a control the
          reader can move.

          ⚠️ PLACED AFTER ModelLockNotice, WITH THE OTHER "YOUR
          SELECTION CANNOT SEND" CARDS, and below ChatContextLimitNotice
          for the reason that one gives — it is the only refusal nothing
          can undo, while all three of these end the moment the reader
          changes a model, a mode or the filter. */}
      <CatalogFailureNotice />
      <ModeConflictNotice />
      <PrivacyConflictNotice />
      {/* …and when the balance that pays for all of it is nearly gone.
          Last of the three: it stands down while a lock is live (its
          own note says why), and a guest has no balance to warn about,
          so at most one of these is ever on screen.

          ⚠️ NO requiresPlan HERE, UNLIKE COUNCIL AND STUDIO. Classic
          Chat is included in every plan and in none — a Free reader is
          not refused, so there is nothing to upgrade for and the credit
          line is the only thing this can say. */}
      <PlanNotice />
      {/*
        The "attach a file first" alert.

        ⚠️ SAME FRAME, SAME SLOT AS THE CREDIT ALERT — it used to be an
        ErrorNotice inside the composer, which read as a failed request
        and sat in a different place from every other card. InfoNotice
        at size="sm" is exactly what PlanNotice draws, so the two cannot
        drift in spacing or type, and onDismiss gives it the same X.

        ⚠️ IT FOLLOWS THE CREDIT CARD, AND THAT IS THE WHOLE RULE HERE.
        It was given tone="warning" size="sm" for one reason only — to
        match that card — so when the 2026-11-23 brief turned the credit
        card into the blue informational panel, this moved with it.
        Confirmed with the user before changing: leaving it amber would
        split a pair that was deliberately joined, and the two render in
        the same slot at the same moment in the reader's day.

        Incidentally this also puts it back where info-notice.jsx's own
        TONES note would have filed it: a missing attachment is a fact
        about the send, not something about to stop working.
      */}
      {requiredInputNotice && (
        <InfoNotice
          tone="info"
          data-required-input="true"
          onDismiss={() => setRequiredInputNotice(null)}
        >
          {requiredInputNotice}
        </InfoNotice>
      )}
      {mediaCost.card}
      {/* Informational only — the request is still running. */}
      <SlowResponseNotice />
      <ComposerShell expanded={expanded} onExpandedChange={setExpanded}>
        <ComposerPrimitive.Root ref={formRef} className="relative flex w-full flex-col">
          {/* Improved-prompt suggestions, above the input */}
          <PromptImproveOverlay state={improve} />

          {/* Top-right actions: improve prompt + maximize/minimize */}
          <div
            className={`absolute z-10 flex items-center gap-1 ${expanded ? "right-3 top-3" : "right-2.5 top-2.5"
              }`}
          >
            <PromptImproveButton state={improve} />
            {/* Nothing to expand into: the hint field is one short line
                and the panel does not grow. */}
            {!audio?.audioFile && (
              <ComposerExpandButton expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
            )}
          </div>

          {/* Input area */}
          <div className={expanded ? "px-4 pt-3.5" : "px-3 pt-3"}>
            {/*
              ⚠️ ON AN AUDIO MODEL THE PANEL IS THE INPUT, and the
              textarea below it is an optional hint. Re-labelling the
              textarea was the first attempt and it still read as "type
              here", because a big empty text box means exactly that.

              The attachment strip is inside the panel in that case, so
              the clip appears where the controls that accepted it are
              rather than floating above an empty message box.
            */}
            {audio?.audioFile ? (
              <ComposerAudioPanel composer={composerRuntime} hasClip={hasAudioClip} />
            ) : (
              /* Attachment previews (renders only when files are attached) */
              <ComposerPrimitive.Attachments
                components={{ Attachment: ComposerAttachment }}
              />
            )}

            <ComposerPrimitive.Input
              ref={inputRef}
              rows={1}
              autoFocus
              disabled={contextLimited || guestLimited}
              onPaste={dedupePastedFiles}
              onScroll={onComposerScroll}
              // Expanded editor is for long, multi-line prompts: Enter inserts a
              // newline and ⌘/Ctrl+Enter sends. Collapsed keeps Enter-to-send —
              // except on mobile, where Enter is a new line and Send sends
              // (lib/ui/enter-sends.js).
              submitMode={expanded ? "ctrlEnter" : enterNewline ? "none" : "enter"}
              placeholder={
                /* On an audio model this is the HINT field, not the
                   input — the panel above is. It says so, because a
                   box that looks like the message box and is not one
                   is worse than no box. */
                /* A disabled box with "Send a message…" still in it is
                   an invitation it cannot honour. The notice above
                   carries the reason and the way out; this only stops
                   contradicting it. */
                contextLimited
                  ? t("composer.placeholder.contextLimited", "Start a new conversation to continue")
                  : /* Same rule as the line above: a disabled box must
                       not still say "Send a message…". The notice above
                       carries the reason and the way out. */
                  guestLimited
                    ? /* Guests are on credits (2026-12-15): their own words. The
                         signed-in daily cap keeps the daily sentence. */
                      !gate.signedIn && guestLimitReason === "insufficient"
                      ? t("composer.placeholder.guestInsufficient", "Not enough free credits for this request")
                      : !gate.signedIn
                        ? t("composer.placeholder.guestCredits", "You\u2019ve used your free credits")
                        : t("composer.placeholder.guestLimited", "You\u2019ve used your chats for today")
                    : audio?.audioFile
                    ? audio.hintPlaceholder
                    : expanded
                      ? t("composer.placeholder.expanded", "Write a longer prompt…  (Press Enter for a new line. Press Ctrl+Enter, or ⌘+Enter on Mac, to send.)")
                      : audio?.placeholder || t("composer.placeholder.default", "Send a message…")
              }
              className={`ethos-quiet-scroll w-full resize-none bg-transparent py-1 pl-1 pr-20 text-[15px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed ${audio?.audioFile
                  ? "mt-2 max-h-24 min-h-[24px] text-sm"
                  : expanded
                    ? "max-h-[70vh] min-h-[55vh]"
                    : "max-h-40 min-h-[24px]"
                }`}
            />
          </div>

          {/* Divider separating the input from the controls */}
          <div className="mt-2 border-t border-line" />

          {/* Controls row: selectors (left) · attach/voice/send (right).
              flex-wrap keeps it from overflowing on narrow screens. */}
          {/* While dictating, the frosted recording overlay covers this whole row (shared with Agentic Chat and Compare). */}
          <div className="relative">
          <div
            inert={isDictating}
            className={`flex flex-wrap items-center gap-2 py-2 ${expanded ? "px-4" : "px-3"}`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              <AgentChip />
              <ModelPill />
              {/* Renders null unless NEXT_PUBLIC_MODES_ENABLED — see
                  lib/ai/modes.js for why it ships switched off. */}
              <ModePill />
              <GenerationOptions />
            </div>

            <div className="ml-auto flex items-center gap-1">
              {/* Attach image/file — shown for vision models and for
                  image-to-video models that need a reference frame.
                  An audio model's own controls live in the panel above,
                  not here: its mic records a clip for the model to
                  transcribe, where the dictate mic would transcribe
                  with the browser and send text to an endpoint that
                  takes none. */}
              {!audio && acceptsAttachment && (
                <AddAttachmentButton
                  aria-label={
                    acceptsVideo
                      ? t("composer.attach.video.aria", "Attach source video")
                      : needsImage
                        ? t("composer.attach.image.aria", "Attach reference image")
                        : t("composer.attach.file.aria", "Attach file")
                  }
                  title={
                    acceptsVideo
                      ? t("composer.attach.video.title", "Attach the video to edit, then send your prompt")
                      : needsImage
                        ? t("composer.attach.image.title", "Attach a reference image to animate (required)")
                        : t("composer.attach.file.title", "Attach a file or image")
                  }
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg transition hover:bg-selected hover:text-ink ${needsImage ? "text-accent" : "text-muted"
                    }`}
                >
                  <Paperclip className="h-[18px] w-[18px]" />
                </AddAttachmentButton>
              )}

              {/* Voice input — Mic to start, red Stop button while
                  recording. Withheld on audio models, which have their
                  own mic above. */}
              {!audio && <DictateButton />}

              {/* One slot: stop · cancel voice · send · start voice chat.
                  `pricing`: a media Send is being priced (the gateway's
                  estimate) — the price card opens when it is back. */}
              <ComposerPrimaryAction pricing={mediaCost.checking} />
            </div>
          </div>
          {isDictating ? (
            <DictationTracker
              stopLabel={t("composer.dictate.stop", "Stop recording")}
              onStop={() => composerRuntime.stopDictation()}
              activity={composerSpeechActivity}
              className={expanded ? "rounded-b-2xl px-4" : "rounded-b-xl px-3"}
            />
          ) : null}
          </div>
        </ComposerPrimitive.Root>
      </ComposerShell>
    </>
  );
}

/**
 * Voice input (dictation).
 * - Idle: the Mic button (ComposerPrimitive.Dictate) starts dictation.
 * - Recording: the words fill the message box as they are spoken (the
 *   adapter writes interim text; the box is read-only meanwhile); the
 *   frosted recording overlay (rendered by Composer) covers the toolbar
 *   row and its Stop button ends it.
 *
 * ⚠️ STOP NEVER SENDS. The words stay in the box for the user to review,
 * edit and send with the Send button, as in Agentic Chat. (Stop used to
 * send, through a third send path with its own copies of every guard.)
 */
function DictateButton() {
  const { t } = useTranslation("chat");
  const aui = useAui();
  const composer = aui.composer;
  const isRecording = useAuiState((s) => s.composer.dictation != null);

  /**
   * `/chat?dictate=1` from the home mic: start recording on arrival so the
   * user can speak straight away instead of pressing the mic again.
   *
   * The flag is consumed from the URL, not just guarded by a ref: this
   * component remounts during chat startup, and a ref resets with it —
   * which started a SECOND recogniser, i.e. two live microphone streams.
   * Stripping the param means a remount (or a refresh) finds nothing to
   * do, while a fresh trip from home sets it again.
   *
   * Read from window.location rather than useSearchParams for the same
   * reason: it must reflect the strip immediately.
   *
   * startDictation can throw if the recogniser is unavailable or
   * permission is refused; that must not take the composer down with it.
   */
  const autoDictated = useRef(false);
  useEffect(() => {
    if (autoDictated.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("dictate") !== "1") return;
    autoDictated.current = true;

    params.delete("dictate");
    const rest = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (rest ? `?${rest}` : ""),
    );

    try {
      composer.startDictation();
    } catch {
      /* recogniser unavailable or permission denied — stay silent */
    }
  }, [composer]);

  /* While recording the mic keeps its place under the overlay (whose Stop
     ends it; the row is inert), so nothing in the toolbar shifts. The
     Dictate primitive hides itself during dictation, so a plain icon
     stands in. */
  if (isRecording) {
    return (
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted">
        <Mic className="h-4 w-4" />
      </span>
    );
  }

  return (
    <ComposerPrimitive.Dictate
      aria-label={t("composer.dictate.start", "Voice input")}
      title={t("composer.dictate.start", "Voice input")}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected disabled:opacity-40"
    >
      <Mic className="h-4 w-4" />
    </ComposerPrimitive.Dictate>
  );
}

/**
 * Whose agent chat this is, shown next to the model picker.
 *
 * Renders nothing in a regular chat, which is what keeps /chat's
 * composer identical to before.
 */
function AgentChip() {
  const { t } = useTranslation("chat");
  const agent = useAgentChat();
  if (!agent) return null;

  return (
    <span
      className="inline-flex min-w-0 shrink items-center gap-1.5 rounded-lg bg-accent/10 px-2 py-1 text-sm text-accent"
      title={agent.description || t("composer.agentChip.title", "Chatting with {{name}}", { name: agent.name })}
    >
      <Bot className="h-4 w-4 shrink-0" />
      <span className="max-w-[9rem] truncate font-medium">{agent.name}</span>
    </span>
  );
}

/** A single attachment chip in the composer (thumbnail + name + remove). */
/**
 * An attachment chip in the composer.
 *
 * ⚠️ `AttachmentPrimitive.unstable_Thumb` IS NOT A THUMBNAIL. Despite
 * the name it renders `"." + extension` as TEXT — the ".png" that used
 * to sit where a picture belonged. There is no image in it at all, which
 * is why an attached photo showed as ".png web search.png".
 *
 * A pending composer attachment always carries the `File` itself, so the
 * preview is drawn straight from that: no upload, no network, nothing to
 * wait for.
 */
/**
 * The paperclip, with a file filter read at CLICK TIME.
 *
 * ⚠️ ComposerPrimitive.AddAttachment READS A CACHED FILTER, AND THAT IS
 * THE BUG THIS REPLACES. It builds its hidden <input> from
 * `composer.getState().attachmentAccept`, and composer state is a
 * LazyMemoizeSubject: it recomputes only when the COMPOSER notifies
 * (text typed, attachment added…). Selecting a different MODEL never
 * touches the composer, so the filter stayed frozen at whatever it was
 * when the page loaded — a chat model, i.e. `image/*` — and a
 * video-to-video model was offered pictures while its own .mp4 sat
 * greyed out. Every adapter below it had the right answer; nothing ever
 * asked them again.
 *
 * Reading `adapter.accept` when the button is pressed cannot go stale:
 * there is no snapshot between the adapters and the dialog.
 *
 * Everything else is the primitive's behaviour, kept deliberately: a
 * hidden input appended to the body, multiple files, and
 * `addAttachment` per file so each one runs the adapter's own
 * validation (type, size) and surfaces its message.
 */
function AddAttachmentButton({ children, className, ...rest }) {
  const composer = useAui().composer;

  const open = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.hidden = true;

    /* Live, straight off the adapter the runtime holds — never from
       composer.getState(), whose snapshot is what froze this filter in
       the first place. "*" means "no filter" to the browser, and an
       empty string would do the same by accident, so both are treated
       as "offer everything". */
    const accept = getComposerAttachmentAdapter()?.accept;
    if (accept && accept !== "*") input.accept = accept;

    input.onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      input.remove();
      for (const file of files) {
        try {
          await composer.addAttachment(file);
        } catch (err) {
          /* The adapters refuse an unsupported type or an oversized
             clip by throwing a sentence meant for the reader — see
             video-attachment-adapter.js. Swallowing it silently is the
             failure this whole area keeps producing. */
          window.alert(err?.message || tx("chat:composer.attach.failed", "That file could not be attached."));
        }
      }
    };

    document.body.appendChild(input);
    input.click();
  }, [composer]);

  return (
    <button type="button" onClick={open} className={className} {...rest}>
      {children}
    </button>
  );
}

function ComposerAttachment() {
  const { t } = useTranslation("chat");
  const attachment = useAuiState((s) => s.attachment);
  const file = attachment?.file;
  // The file's own type, not its extension — a name can lie.
  const isImage = Boolean(file && file.type?.startsWith("image/"));
  /**
   * A source clip gets the SAME treatment as a picture.
   *
   * ⚠️ WITHOUT THIS IT FELL TO THE GENERIC BRANCH, which is a ".mp4"
   * type badge beside the full filename — and a generated name like
   * `video_6a68e911….mp4` is 40-odd characters of hex, so the chip was
   * mostly machine identifier. A frame of the video says what it is at
   * a glance, the way the image preview does.
   */
  const isVideo = Boolean(file && file.type?.startsWith("video/"));
  const hasPreview = isImage || isVideo;

  const [previewUrl, setPreviewUrl] = useState(null);

  /**
   * Created AND revoked in the SAME effect — this pairing is the whole
   * point.
   *
   * ⚠️ A useMemo HERE IS BROKEN, however tempting. React StrictMode (on
   * by default in `next dev`) runs effects mount → cleanup → mount. The
   * cleanup revoked the URL, but a memo whose deps had not changed did
   * not produce a new one, so the component stayed mounted holding a
   * DEAD blob: URL — a broken image showing its alt text. Production
   * does not double-invoke, which is exactly why that version tested
   * clean and failed in dev.
   *
   * Tying both halves to one effect run makes it correct either way: the
   * URL on screen is always one this run created, never one a previous
   * cleanup killed. Revoking also matters on its own — without it every
   * attachment pins its full bytes for the lifetime of the tab.
   */
  useEffect(() => {
    if (!hasPreview || !file) return undefined;
    const url = URL.createObjectURL(file);
    // The URL cannot exist before mount, and its lifetime has to match
    // this effect's run — see the note above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [hasPreview, file]);

  return (
    <AttachmentPrimitive.Root className="relative inline-flex items-center gap-2 rounded-lg border border-line bg-sunken px-2 py-1.5 text-xs text-ink">
      {previewUrl && isVideo ? (
        /*
          The same box the picture gets, so the two previews sit at one
          height in the strip. The name survives on `title`, as it does
          for an image.

          ⚠️ `#t=0.1`, muted, preload="metadata" — that combination is
          what makes a FRAME appear rather than a black rectangle.
          Browsers only paint a poster once they have decoded one, and
          a bare blob: URL with no fragment leaves most of them showing
          nothing until play. No controls: this is a thumbnail of what
          is about to be sent, not a player.
        */
        <video
          src={`${previewUrl}#t=0.1`}
          title={attachment?.name || undefined}
          aria-label={attachment?.name || t("composer.attachment.video", "Attached video")}
          muted
          playsInline
          preload="metadata"
          className="h-20 w-auto max-w-[14rem] shrink-0 rounded object-contain"
        />
      ) : previewUrl ? (
        // The picture replaces the name, which survives as alt/title so
        // it is still there on hover and for screen readers.
        /* eslint-disable-next-line @next/next/no-img-element -- a local blob: preview, not a sized asset */
        <img
          src={previewUrl}
          alt={attachment?.name || t("composer.attachment.image", "Attached image")}
          title={attachment?.name || undefined}
          /*
           * ⚠️ `w-auto` + `object-contain`, NEVER a square + `object-cover`.
           * This was `h-10 w-10 object-cover`, which cropped every photo
           * to a square thumbnail AND left the row's box — which is as
           * wide as the composer — almost entirely empty: 40px of image
           * in a 710px border. Sizing by HEIGHT lets the picture keep its
           * own ratio, and the max-width stops a panorama from pushing
           * the row wide.
           */
          className="h-20 w-auto max-w-[14rem] shrink-0 rounded object-contain"
        />
      ) : (
        <>
          <AttachmentPrimitive.unstable_Thumb className="h-8 w-8 shrink-0 rounded object-cover" />
          <AttachmentPrimitive.Name className="max-w-[10rem] truncate" />
        </>
      )}
      <AttachmentPrimitive.Remove
        aria-label={t("composer.attachment.remove", "Remove attachment")}
        className="ml-1 rounded p-0.5 text-muted transition hover:text-danger"
      >
        <X className="h-3.5 w-3.5" />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

/**
 * A scrollbar that shows only while the element is being scrolled.
 *
 * Pairs with `.ethos-quiet-scroll` in globals.css, which hides the THUMB
 * and leaves the track's width alone — see the note there for why
 * toggling `scrollbar-width` instead would reflow the text on every
 * scroll.
 *
 * ⚠️ THE CLASS IS TOGGLED ON THE NODE, NOT THROUGH STATE. A scroll fires
 * per frame; routing that through React would re-render the composer —
 * and the composer holds the input the user is typing into — dozens of
 * times a second for a purely decorative change.
 */
const SCROLL_IDLE_MS = 700;

function useQuietScrollbar() {
  const idle = useRef(null);
  // A pending timeout must not fire into an unmounted input.
  useEffect(() => () => clearTimeout(idle.current), []);

  return useCallback((event) => {
    const el = event.currentTarget;
    if (!el) return;
    el.classList.add("is-scrolling");
    clearTimeout(idle.current);
    idle.current = setTimeout(() => el.classList.remove("is-scrolling"), SCROLL_IDLE_MS);
  }, []);
}

/* ---------------- suggestion pills -------------------------------- */

function Suggestions() {
  const { t } = useTranslation("chat");
  // An agent chat arrives with its own purpose, so the generic starters
  // (Weather / Code / Write / …) are noise there. Keyed off the same
  // context that drives the agent chip and the text-only model list, so
  // the three cannot disagree about whether an agent is in play.
  const agent = useAgentChat();
  if (agent) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
      {SUGGESTIONS.map(({ label, icon: Icon, prompt }) => (
        <ThreadPrimitive.Suggestion
          key={label.key}
          prompt={tm(t, prompt)}
          // send=false: populate the composer so the user can edit before sending.
          send={false}
          className={SUGGESTION_PILL_CLASS}
        >
          <Icon className="h-4 w-4 text-muted" />
          {tm(t, label)}
        </ThreadPrimitive.Suggestion>
      ))}
    </div>
  );
}

/* ---------------- scroll-to-bottom badge -------------------------- */

function ScrollToBottom() {
  return (
    <ThreadPrimitive.ScrollToBottom className="absolute -top-12 left-1/2 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-line bg-surface text-muted shadow-sm transition hover:bg-selected disabled:invisible">
      <ChevronDown className="h-4 w-4" />
    </ThreadPrimitive.ScrollToBottom>
  );
}

/* ---------------- user message ------------------------------------ */

/**
 * The media generations that happened immediately before THIS message.
 * ------------------------------------------------------------------
 * A generation never enters the chat runtime, so assistant-ui cannot
 * place it among the messages. Rendering the whole lot after the thread
 * put every finished one at the bottom for good, and each later turn
 * appeared above it — the reported ordering bug.
 *
 * Each message instead claims the window between the message before it
 * and itself, and draws any job that started in that window just above
 * itself. Because a message component may return a fragment, the job
 * lands in the DOM at the right point — the flex column's children are
 * the turn blocks themselves — rather than being nudged there by CSS
 * `order`, which would have fixed the picture while leaving screen
 * readers and copy-paste reading the old, wrong sequence.
 *
 * ⚠️ IT DEGRADES TO THE OLD BEHAVIOUR RATHER THAN GUESSING. The runtime
 * is not contractually obliged to stamp a message (see stampOf in
 * chat-runtime-provider.jsx), and a window needs both edges. If this
 * message or its predecessor has no usable time, this renders nothing
 * and the job stays in the trailing slot, exactly where it used to be.
 */
function JobSlot() {
  /**
   * ⚠️ ONE STRING, COMPUTED IN THE SELECTOR — NOT THE MESSAGES ARRAY.
   * The array is a new identity on every streamed token, so selecting it
   * re-rendered every message's JobSlot per token (O(N²) on a long
   * chat). The window only changes when a stamp does. See
   * lib/chat/message-window.js.
   *
   * ⚠️ THE SHARED FIRST-SEEN STAMP, NOT `createdAt`. The runtime
   * rewrites createdAt on every update, so every message in the thread
   * reports the same instant and a generation cannot be placed between
   * any two of them — which left the picture grouped outside its turn.
   * peekStamp is the same value the saved rows are ordered by, so the
   * screen and the stored conversation cannot disagree.
   */
  const windowKey = useAuiState((s) =>
    jobWindowKey(s.thread?.messages, s.message.id, s.message.index, peekStamp),
  );
  if (windowKey === null) return null;
  const { from, to } = parseJobWindow(windowKey);

  return <PendingMediaJobs from={from} to={to} />;
}

/**
 * Anything that started after the last message — including every job in
 * a conversation whose messages carry no usable times, since JobSlot
 * stands down in that case and this window is the only one left open.
 */
function TrailingJobs() {
  const messages = useAuiState((s) => s.thread?.messages);
  const list = Array.isArray(messages) ? messages : [];
  let from = -Infinity;
  for (const m of list) {
    const ms = peekStamp(m?.id);
    if (Number.isFinite(ms)) from = Math.max(from === -Infinity ? ms : from, ms);
  }
  return <PendingMediaJobs from={from} />;
}

function UserMessage() {
  return (
    <>
      <JobSlot />
      <MessagePrimitive.Root className="flex flex-col items-end gap-1.5">
        {/* Attachments sent with the message (image previews / file chips).
            For a user message assistant-ui keeps files on `attachments`, not
            in `parts`, so they must be rendered separately from the text. */}
        <AuiIf condition={(s) => s.message.role === "user" && !!s.message.attachments?.length}>
          <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
            <MessagePrimitive.Attachments>
              {({ attachment }) => <SentAttachment attachment={attachment} />}
            </MessagePrimitive.Attachments>
          </div>
        </AuiIf>

        {/* Text bubble — only when the message actually has text content, so an
            image-only message doesn't render an empty pill. */}
        {/* Editing swaps the text bubble and its action row for the editor (Edit, latest request only). */}
        <AuiIf condition={(s) => s.composer.isEditing}>
          <UserEditComposer />
        </AuiIf>

        <AuiIf condition={(s) => s.message.parts.length > 0 && !s.composer.isEditing}>
          {/*
            ⚠️ THE SAME RENDERER AS THE ANSWER, NOT STYLES THAT RESEMBLE IT.

            `MarkdownText` is exactly what AssistantMessage draws its answer
            with, so headings, bold, lists and block rhythm are identical by
            construction — there is no second set of rules to drift.

            An earlier attempt matched the metrics by hand and still looked
            wrong, because the request had been stripped of its formatting
            before it ever reached the bubble: same size, same leading, and
            one flat weight against the answer's hierarchy. Matching type
            metrics is not matching a design.

            text-[15px] mirrors the wrapper AssistantMessage sets, which is
            where .ethos-markdown takes its size from. `break-words` catches
            what wrapping cannot: a pasted URL is one unbreakable token that
            would run out of the bubble and past the edge of the thread.
          */}
          <div className="max-w-[80%] break-words rounded-xl rounded-br-md border border-line bg-request px-4 py-2.5 text-[15px] text-ink">
            <MessagePrimitive.Parts components={{ Text: MarkdownText }} />
          </div>
        </AuiIf>

        {/*
          ⚠️ OUTSIDE THE TEXT `AuiIf`, DELIBERATELY. That condition is
          `parts.length > 0`, which is false for an attachment-only
          request — and those are ordinary: with an image-to-image model
          selected, Send is disabled on an empty composer and becomes
          enabled the moment a picture is attached. Nesting this inside
          would have removed the button from exactly the Image and Video
          requests it is for.
        */}
        <AuiIf condition={(s) => !s.composer.isEditing}>
          <div className="flex items-center justify-end gap-0.5 pr-1">
            <UserMessageEdit />
            <UserMessageCopy />
          </div>
        </AuiIf>
      </MessagePrimitive.Root>
    </>
  );
}

/**
 * The copy control for a sent request.
 *
 * ⚠️ TWO SELECTORS RETURNING PRIMITIVES, NOT ONE RETURNING THE MESSAGE.
 * useAuiState compares snapshots by identity, so a selector that builds
 * an object — or returns `s.message`, which the runtime replaces on
 * every update — re-renders forever. The text is a string and the
 * attachments are read through a JSON snapshot for the same reason.
 */
function UserMessageCopy() {
  const text = useAuiState((s) => requestText(s.message));
  const attachmentsJson = useAuiState((s) =>
    JSON.stringify(
      (s.message.attachments || []).map((a) => ({
        name: a?.name,
        contentType: a?.contentType,
        content: (a?.content || []).filter((c) => c?.type === "image"),
      })),
    ),
  );
  const attachments = useMemo(() => {
    try {
      return JSON.parse(attachmentsJson);
    } catch {
      return [];
    }
  }, [attachmentsJson]);

  return <CopyRequest text={text} attachments={attachments} />;
}

/**
 * Edit on the LATEST request only (user, 2026-12-17) — see
 * components/chat/edit-request.jsx for why not earlier ones.
 *
 * Hidden while anything runs, on a request with no words (a picture
 * alone has nothing to edit), and when a media generation started after
 * it: the edited turn is re-stamped now, so its new answer would land
 * below that generation instead of above it.
 *
 * ActionBarPrimitive.Edit → the runtime's edit composer (UserEditComposer);
 * its Send makes a new branch from this message and runs it, and only the
 * active branch is ever saved (ThreadSideEffects), so the replaced answer
 * does not come back after a reload. No branch picker is drawn on a
 * request, so there is no "1 / 2" either.
 */
function UserMessageEdit() {
  const { t } = useTranslation("chat");
  const latest = useAuiState(
    (s) =>
      !s.thread?.isRunning &&
      isLatestUserMessage(s.thread?.messages, s.message.id) &&
      (s.message.parts || []).some((part) => part?.type === "text" && String(part.text || "").trim()),
  );
  const messageId = useAuiState((s) => s.message.id);
  const conversationId = useActiveConversationId();
  const jobs = useMediaJobsFor(conversationId);
  if (!latest) return null;
  const at = peekStamp(messageId);
  if (Number.isFinite(at) && jobs.some((job) => Number.isFinite(job?.startedAt) && job.startedAt > at)) return null;
  const label = t("chat:request.editRequest", "Edit message");
  return (
    <ActionBarPrimitive.Edit className={ACTION_BUTTON} aria-label={label} title={label} data-edit-request="true">
      <EditRequestIcon />
    </ActionBarPrimitive.Edit>
  );
}

/** The request being edited, in assistant-ui's edit composer — the same look as RequestEditor. */
function UserEditComposer() {
  const { t } = useTranslation("chat");
  const enterNewline = useEnterInsertsNewline();
  return (
    <ComposerPrimitive.Root className={EDITOR_FRAME} data-request-editor="true">
      <ComposerPrimitive.Input autoFocus aria-label={t("chat:request.editInput", "Edit your message")} className={EDITOR_INPUT} submitMode={enterNewline ? "none" : "enter"} />
      <div className="flex items-center justify-end gap-2">
        <ComposerPrimitive.Cancel className={EDITOR_CANCEL} data-request-editor-cancel="true">
          {t("common:actions.cancel", "Cancel")}
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send className={EDITOR_SEND} data-request-editor-send="true">
          {t("chat:request.editSend", "Send")}
        </ComposerPrimitive.Send>
      </div>
    </ComposerPrimitive.Root>
  );
}

/** A single attachment as shown inside a sent user message. */
function SentAttachment({ attachment }) {
  const part = attachment?.content?.[0];
  const imageSrc = part?.type === "image" ? part.image : undefined;

  /**
   * ⚠️ A RESTORED CLIP ARRIVES AS A `file` PART, NOT AN `image` ONE.
   * This read `part.type === "image"` and nothing else, so a
   * video-to-video upload fell through to the paperclip chip below —
   * a filename where the reader had attached a video. Reading the
   * part's own media type covers both, and the data URL is checked
   * first because it cannot be wrong about itself.
   */
  const fileSrc =
    part?.type === "file" ? part.url || part.data || part.file : undefined;
  const fileType = String(
    /^data:([^;,]+)[;,]/.exec(String(fileSrc || ""))?.[1] ||
      part?.mediaType ||
      part?.mimeType ||
      attachment?.contentType ||
      "",
  );

  if (fileSrc && fileType.startsWith("video/")) {
    return (
      <RequestVideo
        src={fileSrc}
        className="max-h-60 max-w-full rounded-xl border border-line"
      />
    );
  }

  if (imageSrc || (fileSrc && fileType.startsWith("image/"))) {
    return (
      <RequestImage
        src={imageSrc || fileSrc}
        alt={attachment.name || "attachment"}
        className="max-h-60 max-w-full cursor-zoom-in rounded-xl border border-line object-contain"
      />
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-sunken px-2.5 py-2 text-xs text-ink">
      <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted" />
      <span className="max-w-[12rem] truncate">{attachment.name || "attachment"}</span>
    </div>
  );
}

/* ---------------- assistant message ------------------------------- */

function AssistantMessage() {
  return (
    <>
      <JobSlot />
      <MessagePrimitive.Root className="group flex flex-col gap-1.5">
        {/* Who answered, and what it cost in time. */}
        <AssistantWorkHeader />

        {/*
          EDITING SWAPS THE BODY, it does not sit beside it.
          ActionBarPrimitive.Edit only calls beginEdit(); without a
          composer bound to the message's edit state the answer would go
          into editing mode with nothing to type in, which is what made
          the Edit button unusable before this existed.
        */}
        <AuiIf condition={(state) => state.composer.isEditing}>
          <AssistantEditComposer />
        </AuiIf>

        {/* Indented to clear the avatar column so the answer, the header
            text and the action row all share one left edge. */}
        <AuiIf condition={(state) => !state.composer.isEditing}>
          {/* ml-9 == the header's logo (h-7 = 28px) + its gap-2 (8px), so the
            answer starts under the MODEL NAME rather than under the logo. */}
          <div className="ml-9 sm:ml-10 text-[15px] text-ink">
            {/* What the turn DID, above what it said — the order the reader
              experienced it in. Renders nothing when there was no tool call
              and no visible reasoning, which is most turns. */}
            <WorkTrace />
            <MessagePrimitive.Parts
              components={{
                Text: MediaAwareText,
                File: AssistantFilePart,
                data: {
                  by_name: {
                    [MEDIA_PROGRESS_PART]: MediaProgressDataPart,
                    // Legacy in-memory / old restores only — new saves fold
                    // failures into text (see toStored / toUIMessages).
                    [RESTORED_ERROR_PART]: RestoredErrorPart,
                    [VIDEO_JOB_PART_NAME]: VideoJobDataPart,
                  },
                },
              }}
            />
            {/* ONE loader per message, rendered here rather than per progress
              event — see GenerationLoader. Placed after the parts so it
              occupies the slot the media will appear in. */}
            <GenerationLoader />
            <AssistantWorking />
            {/* Sources last, between the answer and the action row, and
              inside this indent so it shares their left edge. Renders
              nothing when the response carried no citations. */}
            <SourceCitations />
          </div>
        </AuiIf>

        {/* Live failure. Same notice the RESTORED one gets (see
            MediaAwareText) so a turn does not change appearance simply
            because the page was reloaded. Retry lives on the action row. */}
        <LiveFailure />

        {/*
          ALWAYS VISIBLE. These used to be hover-only
          (`opacity-0 group-hover:opacity-100`), which hides them entirely
          on touch, where there is no hover to reveal them with.
        */}
        <div className="ml-9 sm:ml-10 flex items-center gap-1 text-muted">
          <BranchPickerPrimitive.Root
            hideWhenSingleBranch
            className="mr-1 inline-flex items-center gap-1 text-xs"
          >
            <BranchPickerPrimitive.Previous className="rounded p-1 hover:bg-selected">
              ‹
            </BranchPickerPrimitive.Previous>
            <BranchPickerPrimitive.Number /> / <BranchPickerPrimitive.Count />
            <BranchPickerPrimitive.Next className="rounded p-1 hover:bg-selected">
              ›
            </BranchPickerPrimitive.Next>
          </BranchPickerPrimitive.Root>

          <AssistantActions />
        </div>
      </MessagePrimitive.Root>
    </>
  );
}

/**
 * A video the route started and the browser follows (lib/chat/video-job.js):
 * the progress card while it renders, then the video. Only a turn the chat
 * runtime streamed carries this part (Classic sends from the composer run
 * as media jobs instead), and a saved one keeps it until its job is seen
 * to finish, so a reload mid-render picks the job up again.
 */
export function VideoJobDataPart({ data }) {
  const job = useVideoJob(data?.videoId, data?.model);
  if (job.status === "completed") return <GeneratedVideo src={videoPlaybackUrl(data.videoId)} />;
  if (job.status === "failed") {
    return (
      <>
        <p role="status" className="mt-1 leading-relaxed whitespace-pre-wrap text-ink">
          {job.error}
        </p>
        {job.reason === "failed" ? <FailedVideoNote billedAtCreate className="mt-2 text-xs leading-relaxed text-muted" /> : null}
      </>
    );
  }
  return <MediaProgressCard kind="video" status={job.status} progress={job.progress} />;
}

/**
 * Legacy restored failure (data part). New history folds the error into
 * message text; this keeps old in-session data parts readable as a
 * normal reply rather than a red card.
 */
function RestoredErrorPart({ data }) {
  const text = typeof data?.error === "string" ? data.error : null;
  if (!text) return null;
  return (
    <p role="status" className="mt-1 leading-relaxed whitespace-pre-wrap text-ink">
      {text}
    </p>
  );
}

/**
 * The caption on a media generation, held back until the media is there.
 *
 * ⚠️ WHY THE TEXT WAITS. A generated image is inlined in the response as
 * a base64 data: URL — a 900x900 PNG is 2.3 MB of bytes and 3.1 MB once
 * base64 has added its third — and the route writes the caption BEFORE
 * it. Measured on a 4 Mbps connection: caption at 3.8s, picture at 10.0s.
 * Six seconds of "Here's your generated image:" with no image under it.
 *
 * ⚠️ IT LOOKS FINE ON LOCALHOST, which is the trap. With no bandwidth
 * limit the picture actually lands FIRST (3636ms vs 3802ms), so the bug
 * is invisible exactly where it would be noticed.
 *
 * Holding the caption puts them on screen in the same frame. The loader
 * already occupies the slot in the meantime, so nothing moves.
 *
 * ⚠️ THE `running` TEST IS A SAFETY CATCH, not an optimisation. A run
 * that ends without media — a generation that failed after its caption
 * was written — must show that caption rather than hiding it forever.
 */
/**
 * The blocked card, rebuilt from history.
 * ------------------------------------------------------------------
 * ⚠️ THE LIVE CARD CANNOT SURVIVE A RELOAD, AND THAT IS NOT A BUG TO
 * FIX IN media-jobs. `jobs` is memory-only by design; what persists is
 * the ROW. So the card has two renderers: PendingMediaJobs draws it
 * from the live job, this draws the same card from the stored row, and
 * `GenerationBlockedCard` is shared so the two cannot drift apart.
 *
 * ⚠️ IT RENDERS ONLY WHEN THE ROW SAID WHY. Rows written before the
 * code was persisted — and every failure that is not a refusal — carry
 * no `errorCode`, fall through, and keep the ordinary error notice.
 */
function RestoredBlockedCard({ text }) {
  /**
   * ⚠️ THE STORED CODE FIRST, THEN THE SENTENCE. Only media-job rows
   * persist `errorCode` (storedMessagesFromJobs); an ordinary chat turn
   * — including every REGENERATED one — stores the sentence and
   * nothing else, so after a reload it had no code to read and reverted
   * to a plain strip. Reading both is what makes the card survive a
   * refresh on either kind of turn.
   */
  const storedCode = useAuiState((s) => s.message.metadata?.custom?.errorCode);
  const errorCode = storedCode || codeForFailure({ text });
  const modelId = useAuiState((s) => s.message.metadata?.custom?.model?.id);
  const modelLabel = useAuiState((s) => s.message.metadata?.custom?.model?.label);
  const storedKind = useAuiState((s) => s.message.metadata?.custom?.model?.kind);
  const quickChat = useIsQuickChat();
  const prompt = useAuiState((s) => s.message.metadata?.custom?.prompt);
  /* ⚠️ A SELECTOR MUST RETURN A PRIMITIVE OR A STABLE REFERENCE. The
     options object is stored once and handed back by reference, so this
     is safe; building one here would re-render forever. */
  const options = useAuiState((s) => s.message.metadata?.custom?.options);
  /* The thread list and this message's own id — the same pair
     LiveFailure selects, each a stable reference or a string. */
  const messages = useAuiState((s) => s.thread?.messages);
  const selfId = useAuiState((s) => s.message.id);

  const catalog = useModelCatalog();
  const { plan } = useUserPlan();
  const { signedIn } = useSendGate();
  const conversationId = useActiveConversationId();

  const model = catalog.find((m) => m.id === modelId);
  const kind = model?.kind === "video" ? "video" : "image";
  /**
   * ⚠️ THE SAME WALK THE LIVE CARD MAKES, and for the direction only.
   * Reading the question's row to RECOVER the picture is the fragility
   * this component was written to avoid (see retryWith below); reading
   * it for a boolean is not, and without it a restored image-to-video
   * failure resolves as text-to-video and offers a model that would
   * ignore the picture. When the walk finds nothing the answer is
   * false, which is the same as it was before this existed.
   */
  const hadImage = useMemo(
    () => questionHasReferenceImage(messages, selfId),
    [messages, selfId],
  );
  /* `model` is the catalogue entry looked up from the stored id, so it
     carries `visibility`, `capabilities` and `provider`; when the model
     has since been withdrawn it is undefined, no direction can be
     resolved, and fallbacksFor declines to guess. */
  const fallbacks = useMemo(
    () =>
      fallbacksFor(catalog, {
        failedModel: model,
        refusal: errorCode === CONTENT_BLOCKED,
        requireDifferentProvider: errorCode === UPSTREAM_UNAVAILABLE,
        /* ⚠️ FALSE: retryWith below is prompt-only, by design. */
        canSupplyImage: false,
        hadImage,
      }),
    [catalog, model, errorCode, hadImage],
  );
  /* Either code draws the card — a refusal and an ordinary provider
     failure both end in "try another model". A refused credential draws
     it only when there is a model to name; see offersCard. The code
     still chooses the wording; see COPY in generation-blocked-card.jsx. */
  const offersFallback = offersCard(errorCode, fallbacks);

  /**
   * A spent balance, restored from the row.
   *
   * ⚠️ BEFORE THE PROMPT CHECK, BECAUSE THIS CARD NEEDS NO PROMPT. It
   * offers a top-up rather than a replay, so there is nothing to
   * re-send and a row written without one still renders correctly.
   */
  if (errorCode === INSUFFICIENT_CREDITS) {
    /* ⚠️ `kind` DEFAULTS TO "image" FOR THE FALLBACK CARD'S SAKE, which
       is wrong wording for a TEXT turn — and a text turn now reaches
       this branch, because an ordinary chat failure is recognised by
       its sentence. Asked of the model rather than taken from the
       default. */
    const mediaKind =
      model?.kind === "video" ? "video" : model?.kind === "image" ? "image" : "text";
    return <InsufficientCreditsCard kind={mediaKind} />;
  }

  /* Without a prompt there is nothing to replay, so the card would be
     two buttons that cannot work — the notice is the honest answer.
     Rows written before the code was persisted land here too. */
  if (!offersFallback || !prompt) {
    /* A refused text answer in Quick Chat, after a reload — the same card the live turn drew. */
    if (isTextContentBlock({ quickChat, mediaKind: storedKind || model?.kind, errorCode, text })) {
      return <TextBlockedCard label={modelLabel} text={text} />;
    }
    return <ErrorNotice>{text}</ErrorNotice>;
  }

  const retryWith = (target) => {
    if (isModelLocked(target, plan, { signedIn })) {
      setModelLockAlert(buildModelLockAlert({ model: target, signedIn, catalog }));
      return;
    }
    clearModelLockAlert();
    /**
     * ⚠️ A NEW JOB, NOT retryMediaJobWith. That one restarts a job that
     * still exists in memory; after a reload there is none, so the only
     * thing left is to ask again from what was written down.
     *
     * ⚠️ NO ATTACHMENTS. The reference frame of an image-to-video turn
     * lives on the QUESTION's row, not this one, and is restored as a
     * blob on that message — reaching it from here would mean pairing
     * the two rows, which is exactly the fragility `prompt` was
     * duplicated to avoid. A restored retry is therefore prompt-only;
     * the live card, which still has the job, carries them.
     */
    startMediaJob({
      prompt,
      model: target,
      options: clampOptions(target, options),
      conversationId,
      body: { planId: planStore.get(), mode: modeStore.get() || undefined },
    });
  };

  return (
    <GenerationBlockedCard
      kind={kind}
      blockedModelLabel={modelLabel || modelId}
      reason={errorCode}
      fallbacks={fallbacks}
      onRetry={retryWith}
    />
  );
}

function MediaAwareText(props) {
  // One selector returning a BOOLEAN. A selector that builds an object
  // returns a new identity every call and the store compares by
  // identity — that is an infinite render loop, not a nicety.
  const waitingForMedia = useAuiState((s) => {
    const m = s.message;
    if (m.status?.type !== "running") return false;
    const parts = m.content || [];
    // Only a media generation has this part; ordinary chat never does.
    const isMediaRun = parts.some(
      (part) => part?.type === "data" && part.name === MEDIA_PROGRESS_PART,
    );
    if (!isMediaRun) return false;
    return !parts.some(
      (part) =>
        part?.type === "file" &&
        /^(image|video)\//i.test(part.mimeType || part.mediaType || ""),
    );
  });

  /**
   * A RESTORED failure. Its text is the error, stored like any other
   * message, so without this it renders as prose and reads as something
   * the assistant said. Keyed on the same flag the action row uses
   * (metadata.custom.failed), which covers both turns saved with the
   * flag and older ones recognised by their wording.
   */
  const failed = useAuiState((s) => s.message.metadata?.custom?.failed === true);

  if (waitingForMedia) return null;
  /**
   * ⚠️ THE GUEST CAP IS THE ONE FAILURE THAT DRAWS NOTHING HERE. It is
   * already stated beside the composer, where it belongs — putting it
   * in the thread as well is what this change set set out to stop, and
   * a reader would see the same sentence twice. Every other failure
   * keeps its inline notice.
   */
  if (failed && isGuestLimitText(props.text)) return null;
  /**
   * Plain text, not markdown: the body is one sentence this app wrote,
   * and running it through the markdown pipeline would let stray
   * punctuation in a provider message render as formatting.
   */
  /* A refusal is its own card — see RestoredBlockedCard, which falls
     back to this notice for every failure the row did not name. */
  if (failed) return <RestoredBlockedCard text={props.text} />;
  return <MarkdownText {...props} />;
}

/**
 * Editing an assistant answer in place.
 *
 * The runtime supports this without re-running the model: the AI SDK
 * adapter's onEdit only starts a new run for a USER message, so editing
 * an assistant turn replaces its text and stops there.
 */
function AssistantEditComposer() {
  const { t } = useTranslation("chat");
  const enterNewline = useEnterInsertsNewline();
  const onScroll = useQuietScrollbar();
  return (
    <ComposerPrimitive.Root className="ml-9 sm:ml-10 flex flex-col gap-2 rounded-xl border border-line bg-sunken p-3">
      <ComposerPrimitive.Input
        autoFocus
        onScroll={onScroll}
        submitMode={enterNewline ? "none" : "enter"}
        className="ethos-quiet-scroll w-full resize-none bg-transparent text-[15px] text-ink outline-none"
      />
      <div className="flex items-center justify-end gap-2">
        <ComposerPrimitive.Cancel className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-selected">
          {t("common:actions.cancel", "Cancel")}
        </ComposerPrimitive.Cancel>
        <ComposerPrimitive.Send className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover">
          {t("common:actions.save", "Save")}
        </ComposerPrimitive.Send>
      </div>
    </ComposerPrimitive.Root>
  );
}

/**
 * Master switch for Edit and Delete on an assistant answer, off while
 * the backend work behind them is unfinished.
 *
 * ⚠️ HIDE, DO NOT DELETE. Everything behind this is intact and comes
 * back by flipping this one boolean: the two buttons, the edit composer
 * (AssistantEditComposer), the delete confirmation (ConfirmDialog) and
 * the runtime calls they make. Follows the same convention as
 * VOICE_CHAT_ENABLED, SEARCH_ENABLED and ONCHAIN_BTC_ENABLED.
 *
 * Copy and Regenerate are deliberately unaffected — they need nothing
 * from the backend.
 */
const MESSAGE_EDIT_DELETE_ENABLED = false;

/** One shape for every button in the row, so the row reads as a unit. */
/*
 * ⚠️ BOTH MOVED TO components/chat/answer-actions.jsx, NOT COPIED.
 * Agentic Chat cannot use the action-bar primitives this row is built
 * from (they need a message runtime it does not have), so it has its
 * own buttons — and two hand-maintained copies of a button's shape is
 * how one gesture ends up with two designs. The look is shared; only
 * the mechanism differs.
 */

/**
 * Copy, with the tick every other copy button in the app already shows.
 *
 * ⚠️ THE STATE WAS ALREADY THERE. ActionBarPrimitive.Copy tracks the copy
 * itself and publishes `isCopied` on the message, clearing it after
 * `copiedDuration`; what was missing was anything rendering it. The
 * button held a fixed <Copy/>, so a successful copy looked identical to
 * no copy at all — the one case where silence reads as failure, since
 * the clipboard gives no other sign.
 *
 * ⚠️ THE SELECTOR MUST RETURN A PRIMITIVE. The store compares snapshots
 * by identity, so a selector that builds an object returns a new one
 * every call and re-renders forever. A boolean compares by value.
 */
function CopyAction() {
  const { t } = useTranslation("chat");
  const copied = useAuiState((state) => state.message.isCopied);
  return (
    <ActionBarPrimitive.Copy
      className={ACTION_BUTTON}
      copiedDuration={FEEDBACK_MS}
      // The label carries the confirmation too: an icon-only button whose
      // name never changes tells a screen-reader user nothing happened.
      aria-label={copied ? t("common:actions.copied", "Copied") : t("common:actions.copy", "Copy")}
    >
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </ActionBarPrimitive.Copy>
  );
}

/**
 * Regenerate a picture or a video, ON THE MODEL THAT MADE IT.
 *
 * ⚠️ A PLAIN RELOAD WOULD USE WHATEVER IS SELECTED NOW. The transport
 * resolves `model: modelStore.get()` per request, so re-running an image
 * turn while a chat model happens to be picked returns PROSE where the
 * picture was. The turn itself knows better: the server stamps
 * `metadata.custom.model` (modelMetadata in app/api/chat/route.js) and
 * the restore path preserves it, which is the same source the header
 * uses precisely because the picker is the wrong answer for any message
 * but the newest.
 *
 * So the model is pinned first and the reload follows.
 * ActionBarPrimitive.Reload composes handlers — createActionButton runs
 * `composeEventHandlers(props.onClick, callback)` — so this onClick lands
 * before the reload it triggers, synchronously, in time for the body
 * resolver to read it.
 *
 * ⚠️ THE PICKER IS LEFT SWITCHED, deliberately. Restoring it afterwards
 * would race the send for the reason response-media-actions.jsx
 * documents: the transport reads the store AFTER the call returns. The
 * generate buttons already leave it switched for the same reason.
 *
 * Renders nothing when the pin cannot be trusted — a message from before
 * this metadata existed, or a model the catalogue no longer serves (a
 * plan change, a gateway change). A button that reliably fails is worse
 * than no button.
 */
/**
 * Does the question this answer came from still carry its reference image?
 *
 * ⚠️ FOR HISTORY WRITTEN BEFORE THE REFERENCE WAS STORED. Media jobs
 * used to persist the prompt alone (see storedMessagesFromJobs), so an
 * image-to-image turn saved before that fix has no picture left to send.
 * Re-running one on a model that REQUIRES an image cannot work: the
 * route refuses it by design (sourceImageProblem in
 * lib/ai/reference-image.js), so the button would fail every time it
 * was pressed.
 *
 * Searched BACKWARDS from the answer rather than taking the last user
 * message in the thread: the reader may well have asked something else
 * since, and the question that produced THIS picture is the one that
 * decides whether it can be produced again.
 *
 * Both places a picture can sit are checked — `attachments`, where
 * assistant-ui keeps a user's own files, and `content`, for any shape
 * that arrives as an ordinary part.
 */
function questionHasReferenceImage(messages, answerId, indexHint) {
  if (!Array.isArray(messages)) return false;
  const at = indexOfMessage(messages, answerId, indexHint);
  const start = (at === -1 ? messages.length : at) - 1;

  const isImage = (value) => typeof value === "string" && value.startsWith("data:image/");

  for (let i = start; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    const attached = (m.attachments || []).some((a) =>
      (a?.content || []).some((part) => isImage(part?.image) || isImage(part?.data)),
    );
    const inContent = (m.content || []).some(
      (part) => isImage(part?.image) || isImage(part?.data) || isImage(part?.url),
    );
    /* The first user message above the answer IS its question — stop
       here either way rather than looking further back at a different
       exchange's picture. */
    return attached || inContent;
  }
  return false;
}

function RegenerateMediaAction({ className }) {
  const { t } = useTranslation("chat");
  const message = useAuiState((s) => s.message);
  /* A boolean from the selector, not the messages array: the array is a
     new identity per streamed token and re-rendered every answer's
     action bar on each one (see lib/chat/message-window.js). */
  const hasReferenceImage = useAuiState((s) =>
    questionHasReferenceImage(s.thread?.messages, s.message.id, s.message.index),
  );
  // Subscribed, not read once: the catalogue arrives asynchronously, so a
  // plain read would decide "not servable" on first paint and never
  // revisit it.
  const catalog = useModelCatalog();

  const produced = message?.metadata?.custom?.model;
  /* The entry, not just its presence: `requiresImage` is read from it
     below, and looking it up twice would let the two reads disagree. */
  const entry = produced?.id ? catalog.find((m) => m.id === produced.id) : null;
  if (!entry) return null;

  /**
   * ⚠️ HIDDEN RATHER THAN LEFT TO FAIL, on the same reasoning as the
   * servability check above: an image-to-image model with nothing to
   * edit returns a 400 telling the reader to attach an image — advice
   * they cannot act on from a finished turn in their history.
   */
  if (entry.requiresImage && !hasReferenceImage) {
    return null;
  }

  const label = produced.label || produced.id;
  return (
    <ActionBarPrimitive.Reload
      className={className}
      aria-label={t("thread.regenerateWith", "Regenerate with {{model}}", { model: label })}
      title={t("thread.regenerateWith", "Regenerate with {{model}}", { model: label })}
      onClick={() => {
        if (modelStore.get() !== produced.id) modelStore.set(produced.id);
      }}
    >
      <RotateCcw className="h-4 w-4" />
    </ActionBarPrimitive.Reload>
  );
}

/**
 * Actions on an assistant answer, chosen by what it actually produced.
 *
 *   text            Copy + Regenerate + Image + Video (+ Edit/Delete,
 *                   behind MESSAGE_EDIT_DELETE_ENABLED)
 *   image / video   Share to community — published from the media itself
 *
 * Copy, Regenerate and Edit are deliberately absent on generated media:
 * there is no text to copy or edit, and regenerating a picture from the
 * action bar silently spends credits on a second generation.
 *
 * Copy is also absent on a FAILED turn — see below.
 */
function AssistantActions() {
  const { t } = useTranslation("chat");
  const media = useGeneratedMedia();
  const mediaCount = useGeneratedMediaCount();
  const message = useAuiState((s) => s.message);
  /* The model that produced THIS turn's media, which is what decides
     whether it may reach the public feed — see media-share-gate. */
  const canShareThisTurn = useCanShareFromModel(
    message?.metadata?.custom?.model?.id,
    message?.metadata?.custom?.contentPolicy ?? null,
  );
  /**
   * ⚠️ NO ROW AT ALL WHILE A GENERATION IS IN FLIGHT. The turn has no
   * media yet, so `media` is null and this used to fall through to the
   * TEXT branch — offering Copy (an empty clipboard) and Regenerate (a
   * second paid job) over a panel that says the answer does not exist
   * yet. The same hook drives the header's spinner and the loader, so
   * all three stand down together.
   */
  const generating = useMediaGenerationInFlight();
  /**
   * A turn that produced nothing has nothing to copy, regenerate or turn
   * into a picture. Restored failures land here — before this, a failed
   * turn came back from history as a bare header with a full action row
   * under an empty bubble, which read as a broken message rather than as
   * a generation that did not happen.
   */
  const producedNothing = !(message?.content ?? []).some(
    (part) =>
      (part?.type === "text" && Boolean(part.text?.trim())) ||
      part?.type === "file" ||
      part?.type === "image",
  );
  const status = message?.status;
  const thread = useAui().thread;
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /**
   * Optional-chained on purpose: a wrong guess at the state shape must
   * degrade to "not running" (buttons simply stay enabled) rather than
   * throw inside every message's action bar.
   */
  const running = useAuiState((s) => Boolean(s?.thread?.isRunning));

  /**
   * A turn that ended in an error has no assistant content — only the
   * error card. Offering Copy there puts an empty string on the
   * clipboard, which reads as a broken button.
   *
   * `reason === "error"` specifically, not any `incomplete`: a CANCELLED
   * message (the user pressed Stop) usually has real text worth copying,
   * and it is handled separately in media-progress-card.jsx.
   */
  /**
   * Did this turn FAIL — live or restored.
   *
   * ⚠️ TWO SOURCES, BECAUSE A FAILURE CHANGES SHAPE WHEN IT IS SAVED.
   * Live, it is a status: `incomplete` with reason `error`. Saved, the
   * message is written as ordinary text and the status is gone, so a
   * reloaded failure looked exactly like an answer — and the row offered
   * Image and Video, which propose generating a picture FROM the error
   * sentence. The stored flag (chat-runtime-provider.jsx) is what makes
   * the two agree, so the buttons follow the RESPONSE STATE rather than
   * how the message happened to be persisted.
   */
  const failedWhenSaved = message?.metadata?.custom?.failed === true;
  const errored =
    (status?.type === "incomplete" && status.reason === "error") || failedWhenSaved;

  /**
   * ⚠️ MEDIA NO LONGER OPTS OUT OF THE ACTION ROW. It used to return null
   * here because the controls lived on the media itself; they are in the
   * row now, so a generation gets the same bar in the same place as any
   * other answer. `media` is still read (AFTER the hooks — an early
   * return above them would make hook order depend on the message) to
   * choose WHICH actions belong: there is nothing to copy as text and
   * nothing to regenerate from on a picture.
   */
  if (generating) return null;
  /**
   * ⚠️ NO ROW WHILE THE ANSWER IS STILL ARRIVING. This used to do the
   * opposite — `producedNothing && status?.type !== "running"`, which
   * EXEMPTED a streaming turn so the row stood through the whole run.
   * What that put on screen was Copy over an empty clipboard and
   * Regenerate over an answer that had not happened yet, under a header
   * reading "Still thinking". ResponseMediaActions was already standing
   * down on its own (`if (!answer) return null`), so the row rendered as
   * two orphaned buttons rather than four.
   *
   * ⚠️ THE MESSAGE'S STATUS, NOT THE THREAD'S. assistant-ui offers
   * `hideWhenRunning` on ActionBarPrimitive.Root and it is the wrong
   * tool here: it reads THREAD state, so one running turn would strip
   * the row from every answer in the conversation. Copying something
   * read a minute ago has nothing to do with what is streaming now.
   *
   * Hydration-safe for the same reason `errored` is, below: `running`
   * is only ever true for a live turn, created long after hydration, so
   * both passes agree.
   *
   * Council and Agentic Chat have always behaved this way — `!live &&
   * member.text?.trim()` in council-turn.jsx, and CopyAnswer returning
   * null without text. This is Classic catching up, not a new rule.
   */
  if (status?.type === "running") return null;
  /**
   * ⚠️ THE VIDEO-SUGGESTION CARD IS A TURN, BUT IT IS NOT AN ANSWER.
   * The route writes it as an ordinary assistant message so that it
   * PERSISTS, and the cost of being ordinary was the ordinary row:
   * Copy putting a fenced JSON payload on the clipboard, Regenerate
   * re-running the prompt this card is the answer to, and Video
   * offering to generate a video FROM a card whose own button
   * generates a video.
   *
   * See lib/chat/video-suggestion.js — only a turn that is NOTHING BUT
   * the card qualifies, so a model that mentions the fence inside a
   * real answer keeps its row.
   */
  if (isVideoSuggestionMessage(message?.content)) return null;
  // Errored turns show the provider message as the reply, so keep Reload
  // even when content parts are empty.
  if (producedNothing && !errored) return null;

  return (
    <>
      <ActionBarPrimitive.Root className="flex items-center gap-0.5">
        {/*
          A generation's actions ARE the row for that turn: copying the
          picture, sharing it out, publishing it. The text actions below
          have nothing to act on — Copy would put an empty string on the
          clipboard and Reload would re-run the prompt that produced it,
          which is what the composer is for.
        */}
        {media ? (
          <>
            <RegenerateMediaAction className={ACTION_BUTTON} />
            {/**
              * ⚠️ ONLY WHEN THERE IS ONE. These act on
              * `mediaPartsOfMessage(message)[0]`, which is correct and
              * complete for a single result and misleading for four:
              * the reader sees one Download beside four pictures and it
              * gives them the first. Several results carry their own
              * controls on the images themselves.
              *
              * Regenerate stays either way — it re-runs the TURN, not a
              * picture, so it has nothing to be ambiguous about.
              */}
            {mediaCount <= 1 && (
              <MediaResultActions
                src={media.src}
                kind={media.kind}
                className={ACTION_BUTTON}
                /* Which model made THIS turn's media — not the one the
                   picker happens to show now. See media-share-gate. */
                canShare={canShareThisTurn}
              />
            )}
          </>
        ) : (
          <>
            {/*
              ⚠️ NOTHING TO COPY AND NOTHING TO REGENERATE ON A FAILED
              TURN — asked for on 2026-11-21 from a screenshot of the
              credits card with both icons sitting under it.
              "Regardless of the error type" was the instruction, so the
              gate is `errored` alone.

              ⚠️ THIS IS STRICTER THAN IT WAS, AND DELIBERATELY SO. Copy
              used to be hidden only when the turn failed AND produced
              nothing, so a turn that ANSWERED and then failed kept it —
              the reader could still take the words on screen. That case
              now loses Copy too. It was the reader's call; do not
              "restore" it as a tidy-up.

              ⚠️ AND REGENERATE LEAVES WITH IT, which removes the only
              retry a generic failure had. The two cards that matter
              carry their own: the blocked card offers two other models,
              the credits card offers Top Up. Anything else is resent
              from the composer.

              ⚠️ `producedNothing` IS STILL READ ABOVE, and that matters
              for hydration: gating anything on it ALONE renders
              differently on the server (no messages) and at hydration
              (restored messages present), which threw "Hydration
              failed" twice per reloaded conversation. `errored` is
              false in both passes for every message that exists at
              hydration, so these two agree.
            */}
            {!errored && <CopyAction />}
            {!errored && (
              <ActionBarPrimitive.Reload className={ACTION_BUTTON} aria-label={t("thread.regenerate", "Regenerate")}>
                <RotateCcw className="h-4 w-4" />
              </ActionBarPrimitive.Reload>
            )}
            {/*
              Generate an image or a video FROM this answer. Not action-bar
              primitives — assistant-ui has no notion of "send a new turn on
              another model", which is what these do. Hidden on an errored
              turn, which has no answer text to work from.
            */}
            {!errored && (
              <ResponseMediaActions className={ACTION_BUTTON} disabled={running} />
            )}
            {MESSAGE_EDIT_DELETE_ENABLED && !errored && (
              <ActionBarPrimitive.Edit className={ACTION_BUTTON} aria-label={t("common:actions.edit", "Edit")}>
                <Pencil className="h-4 w-4" />
              </ActionBarPrimitive.Edit>
            )}
            {/*
              NOT a primitive: assistant-ui ships Copy/Reload/Edit/Speak/
              Feedback but no Delete, so this goes straight to the thread
              runtime, which the AI SDK adapter backs with onDelete.
            */}
            {MESSAGE_EDIT_DELETE_ENABLED && !errored && (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className={ACTION_BUTTON}
                aria-label={t("common:actions.delete", "Delete")}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </ActionBarPrimitive.Root>

      {/* Deleting an answer cannot be undone, so it is asked for twice. */}
      <ConfirmDialog
        open={confirmingDelete}
        title={t("thread.deleteResponse.title", "Delete this response?")}
        message={t("thread.deleteResponse.body", "This removes the response from the conversation. It cannot be undone.")}
        confirmLabel={t("common:actions.delete", "Delete")}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={() => {
          setConfirmingDelete(false);
          try {
            thread.deleteMessage(message.id);
          } catch (err) {
            console.error("[chat] Could not delete the message:", err);
          }
        }}
      />
    </>
  );
}

/**
 * The first shareable image/video in this message, or null for a text
 * answer. A message carrying media is treated as a media message even if
 * it also has text — the media is the artefact worth publishing.
 */
function useGeneratedMedia() {
  const message = useAuiState((s) => s.message);
  /**
   * The FIRST media part only. A response can carry four images; the
   * action row acts on one of them, while the full-size viewer pages
   * through all of them (components/chat/chat-image-viewer.jsx).
   *
   * Shared normaliser, not a local copy: the viewer finds the clicked
   * picture by MATCHING ITS SRC, so the two must build that string
   * identically or it opens on the wrong image.
   */
  return mediaPartsOfMessage(message)[0] || null;
}

/**
 * How many pictures (or clips) this turn produced.
 *
 * ⚠️ THE ACTION ROW NEEDS TO KNOW IT IS NOT ALONE. With one media part
 * the row's buttons are the only ones on screen and must stay; with
 * several, each picture carries its own (see AssistantImage), and a row
 * button that silently means "the first one" is the bug being fixed.
 */
function useGeneratedMediaCount() {
  const message = useAuiState((s) => s.message);
  if (!message || message.role !== "assistant") return 0;
  return mediaPartsOfMessage(message).length;
}



/**
 * The ONE loading indicator for an assistant message.
 *
 * Shown whenever the message is running with nothing to display yet,
 * which is every waiting window in a turn: before the first token, while
 * a tool runs, and between a tool finishing and the next step's first
 * token. A tool call is a non-text part, so relying on the primitive's
 * `Empty` slot went blank during those middle windows — and pairing
 * `Empty` with a second component put TWO spinners on screen at once.
 *
 * Media generation keeps its own richer card: this shows the placeholder
 * until the first media-progress part arrives, then steps aside for
 * MediaProgressDataPart.
 */
function AssistantWorking() {
  // One selector PER VALUE, each returning a boolean. A selector that
  // builds an object returns a new identity every call, and the store
  // compares snapshots by identity — that is an infinite render loop
  // (React error #185), not a performance nicety.
  const running = useAuiState((s) => s.message.status?.type === "running");
  const hasText = useAuiState((s) =>
    (s.message.content ?? []).some((part) => part.type === "text" && Boolean(part.text?.trim())),
  );
  /**
   * ⚠️ THE SAME ANSWER THE HEADER AND THE ACTION ROW USE. This window —
   * running, nothing produced yet, a media model selected — is when the
   * panel stands in for the progress card. It used to be decided here
   * with its own copy of the conditions, and the header and row knew
   * nothing about it, so for the first second of every generation the
   * panel sat under "Crafting your video · 3.20s" with Copy and
   * Regenerate beneath it. One hook, one answer.
   */
  const placeholderKind = useMediaPlaceholderKind();
  const placeholderCount = useMediaPlaceholderCount();

  if (!running || hasText) return null;

  /**
   * TEXT leads with the header line — "Auto Model · Searching the web ·
   * 6.96s" — rather than a model line with a second status line under
   * it. Media keeps its own panel: that one carries a dial, a percentage
   * and an estimate, which no single line can, and it is checked FIRST
   * so a generation never reaches the text branch below.
   */
  if (placeholderKind) {
    const status = placeholderKind === "video" ? "queued" : "generating";
    /**
     * ⚠️ ONE CARD PER IMAGE ASKED FOR. A single loader for a four-image
     * request said nothing about how many were coming, and the thread
     * jumped from one box to four the moment they landed. Video is
     * always one.
     *
     * The grid matches where the results will sit, so the wait and the
     * answer occupy the same shape.
     */
    if (placeholderKind === "image" && placeholderCount > 1) {
      return (
        <div
          data-media-placeholders={placeholderCount}
          className="mt-3 grid w-full max-w-xl grid-cols-2 gap-3"
        >
          {Array.from({ length: placeholderCount }, (_, i) => (
            <MediaProgressCard
              key={i}
              kind={placeholderKind}
              status={status}
              progress={null}
            />
          ))}
        </div>
      );
    }
    return (
      <div data-media-placeholders={1}>
        <MediaProgressCard kind={placeholderKind} status={status} progress={null} />
      </div>
    );
  }
  /**
   * A TEXT wait, which is every other turn. The header line carries the
   * stage on its own; this adds the rail of steps behind it, and renders
   * nothing at all unless the turn actually did something beyond waiting
   * — a tool call, a citation. Most turns get the line and no rail.
   *
   * Placed after the media branch, so a generation can never reach it.
   */
  return <ResponseSteps />;
}

/** Renders generated image/video file parts from /api/chat. */
/**
 * Generated video. Restored videos stream from the provider via
 * /api/video, and providers delete generated media after a retention
 * window (48h for Sora) — so a conversation opened later can legitimately
 * have no video left. Show that plainly instead of a black player.
 */
/**
 * A generated image, with the loading animation covering the wait.
 *
 * ⚠️ THE WAIT IS USUALLY NOTHING. Freshly generated images arrive as
 * inline `data:` URLs, so there is no request and the browser paints
 * almost immediately — `complete` is checked on mount precisely so those
 * never flash a loader for one frame. The animation is here for the case
 * that does wait: an image served from a URL rather than inlined.
 */
/**
 * How large generated media may get in a conversation.
 *
 * ⚠️ A MAXIMUM, NEVER A SIZE. Nothing here sets a width or a height, so
 * the browser keeps the media's own dimensions and only scales it down
 * to fit — no letterboxing, no cropping, no distortion. Setting one
 * dimension is what produced the two faults this replaced: a video
 * pinned to 576px wide and pillar-boxed, and an image with no cap at all
 * that ran a tall infographic off the screen.
 *
 * `min(32rem, 70vh)`: 512px where there is room, and 70% of the viewport
 * where there is not — a short laptop or a phone held sideways — so the
 * media never crowds the composer out of view. Responsive with no media
 * query, and shared by image and video so a square of either is the same
 * size in the thread.
 */
const MEDIA_CAP = "max-h-[min(32rem,70vh)]";

function AssistantImage({ src, alt }) {
  const { t } = useTranslation("chat");
  /**
   * ⚠️ READ FROM THE MESSAGE, NOT THE COMPOSER. A thread can mix models,
   * so the picker's current selection says nothing about the picture
   * already on screen; `custom.model` is what actually produced it.
   */
  const producedBy = useAuiState((s) => s.message?.metadata?.custom?.model?.id);
  const contentPolicy = useAuiState((s) => s.message?.metadata?.custom?.contentPolicy ?? null);
  const canShare = useCanShareFromModel(producedBy, contentPolicy);
  const [failed, setFailed] = useState(false);
  const imgRef = useRef(null);
  /**
   * ⚠️ THE IMAGE LOADER AND ITS REVEAL (2026-12-16, image-reveal.jsx).
   * wait → the fusion loader in the generation card's box while the
   * picture downloads; reveal → the box takes the picture's shape and the
   * same loader dissolves into it (fresh pictures only); done → the
   * picture and its buttons. A cached picture is "done" before paint.
   */
  const reveal = useImageReveal(src, imgRef);
  const loaded = reveal.phase === "done";

  if (failed) {
    return (
      <div className="mt-3 flex max-w-xl items-start gap-2.5 rounded-xl border border-line bg-sunken px-3.5 py-3 text-sm text-muted">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t("thread.media.imageFailed", "This image couldn’t be loaded.")}</span>
      </div>
    );
  }

  return (
    <div
      // While loading the wrapper reserves the same footprint the
      // generation card had (OCTA_BOX: square, up to 400px), so
      // generation → loading → image is one continuous box rather than
      // three sizes. Once the image exists it sizes itself again.
      className={`group relative mt-3 ${reveal.phase === "wait" ? `${OCTA_BOX} ${MEDIA_CAP}` : "w-fit max-w-full"
        }`}
    >
      {!loaded && (
        <div className="absolute inset-0 isolate z-[1] overflow-hidden rounded-xl border border-line bg-sunken">
          {/* Covers the reserved box edge to edge, then the picture's own
              box for the reveal. This is what a reader sees after
              refreshing a conversation too (in-flight job cards do not
              survive a reload), so it is the same loader as the
              generation card. Its `label` is load-bearing: nothing else
              here announces the wait. Image only — AssistantVideo keeps
              the Octa game. */}
          {reveal.overlay}
        </div>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        /**
         * ⚠️ A BUTTON ROLE, NOT JUST AN onClick. The picture is the only
         * way into the full-size viewer, so it has to be reachable
         * without a mouse: role + tabIndex + Enter/Space is what makes a
         * clickable <img> an actual control rather than a trap for
         * keyboard and screen-reader users.
         *
         * Only once it has LOADED. Offering to enlarge a frame that is
         * still a spinner — or one that failed — opens an empty dialog.
         */
        {...{ [CHAT_IMAGE_ATTR]: "" }}
        /* Opt-in mark the image viewer reads — see shareOkAttrs. */
        {...shareOkAttrs(canShare)}
        role={loaded ? "button" : undefined}
        tabIndex={loaded ? 0 : undefined}
        aria-label={loaded ? t("thread.media.viewFullSize", "View full size") : undefined}
        onClick={loaded ? (e) => openImageViewerFrom(e.currentTarget) : undefined}
        onKeyDown={
          loaded
            ? (e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              openImageViewerFrom(e.currentTarget);
            }
            : undefined
        }
        onLoad={reveal.onLoad()}
        onError={reveal.onError(() => {
          setFailed(true);
          /**
           * Published, not just kept locally: the action row is a
           * SIBLING of this component and cannot see its state, so
           * without this it went on offering Download, Share and Share
           * to Community over the "no longer available" notice.
           */
          markMediaUnavailable(src);
        })}
        /* MAXIMUMS ONLY — see MEDIA_CAP. No width or height is SET, so
           the browser keeps the image's own ratio and merely scales it
           down to fit. */
        className={`max-w-full ${MEDIA_CAP} rounded-xl border border-line object-contain ${loaded ? "cursor-zoom-in" : reveal.phase === "wait" ? "invisible absolute" : "invisible"
          }`}
      />

      {/**
        * ⚠️ PER-IMAGE ACTIONS, BECAUSE THE TURN'S ROW ONLY EVER HAD ONE.
        * A four-image answer rendered four pictures and ONE Download,
        * wired to `mediaPartsOfMessage(message)[0]` — so Download on any
        * of them gave the first. Measured: 2 images, 1 button. These
        * carry THIS image's own `src`, which is what makes each button
        * act on the picture it sits on.
        *
        * ⚠️ `loaded` GATES IT FOR THE SAME REASON THE VIEWER IS GATED.
        * Offering to download a frame that is still a spinner — or one
        * that failed — hands the reader a file that is not there.
        *
        * ⚠️ focus-within, NOT HOVER ALONE. Hover does not exist on a
        * touch screen and cannot be reached from a keyboard; without
        * this the controls are unusable for both. See the note on the
        * action row about where these are suppressed instead.
        */}
      {loaded && (
        <div
          data-image-actions
          className="pointer-events-none absolute right-2 top-2 flex items-center gap-0.5 rounded-xl border border-line bg-surface/90 p-0.5 opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 max-sm:pointer-events-auto max-sm:opacity-100"
        >
          <MediaResultActions src={src} kind="image" className={ACTION_BUTTON} canShare={canShare} />
        </div>
      )}
    </div>
  );
}

function AssistantFilePart() {
  const { t } = useTranslation("chat");
  const file = useMessagePartFile();
  if (!file?.mimeType) return null;

  const src = file.data?.startsWith("data:")
    ? file.data
    : file.data?.startsWith("/") || file.data?.startsWith("http")
      ? file.data
      : `data:${file.mimeType};base64,${file.data}`;

  if (file.mimeType.startsWith("video/")) {
    return <GeneratedVideo src={src} />;
  }

  if (file.mimeType.startsWith("image/")) {
    return <AssistantImage src={src} alt={file.filename || t("thread.media.generatedImage", "Generated image")} />;
  }

  return (
    <a
      href={src}
      download={file.filename || "download"}
      className="mt-2 inline-flex text-sm text-link underline"
    >
      {t("thread.media.downloadFile", "Download {{name}}", { name: file.filename || t("thread.media.fileFallback", "file") })}
    </a>
  );
}
