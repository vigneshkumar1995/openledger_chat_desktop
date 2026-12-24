/**
 * ComposerPrimaryAction — the one button at the right of the composer.
 * ------------------------------------------------------------------
 * Its icon follows the current state, in this priority order:
 *
 *   1. assistant generating    ■  stop the run
 *   2. voice chat active       ✕  cancel the voice flow
 *   3. composer has content    ↑  send
 *   4. composer empty          ⏻  start voice chat
 *
 * (2) covers "being created" as well as running, so the ✕ appears the
 * moment the user taps — before the mic permission resolves.
 *
 * This is NOT the dictation mic, which sits beside it and is unchanged:
 *   Mic         speech -> text in the composer, you send it
 *   AudioLines  a spoken back-and-forth, replies read aloud
 */

"use client";

/**
 * ⚠️ THERE ARE NO AUTH IMPORTS HERE ANY MORE, AND THAT IS DELIBERATE —
 * DO NOT "RESTORE" THEM. `useSelector`, `useAui` and `useSendGate` were
 * read by a signed-out branch that rendered its own Send button; that
 * branch is gone (see the note beside the send branches below), so the
 * identifiers went with it.
 *
 * The caution that used to live here is still worth keeping: a merge
 * once dropped these imports while the body still called them, and
 * ESLint runs with `no-undef` OFF in this file, so nothing flagged it
 * and the build passed — it surfaced as a runtime ReferenceError the
 * moment the composer rendered. If they ever reappear, check the body
 * actually uses them rather than assuming a merge ate them again.
 */
import { ArrowUp, AudioLines, Loader2, Square, X } from "lucide-react";
import {
  ComposerPrimitive,
  useAuiState,
} from "@assistant-ui/react";
import { useIsClient } from "@/lib/use-is-client";
import { VOICE_CHAT_ENABLED, voiceChatSupported } from "@/lib/chat/voice-session";
import { useGuestLimit } from "@/lib/chat/guest-limit-store";
import {
  useCatalogMode,
  useCatalogPrivacy,
  useModeConflict,
  usePrivacyConflict,
  useSelectedModel,
  useSelectedModelEntry,
} from "@/lib/chat/model-store";
import { PRIVACY_LABEL_MSGS } from "@/lib/ai/privacy";
import { MODE_LABEL_MSGS } from "@/lib/ai/modes";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { audioInputsFor } from "@/lib/ai/audio-inputs";
import {
  MAX_CONCURRENT_MEDIA_JOBS,
  useMediaJobsFor,
} from "@/lib/chat/media-jobs";
import { useActiveConversationId } from "@/lib/chat/active-conversation";
import { useContextLimit } from "@/lib/chat/context-limit-store";
import { useVoiceChat } from "./voice-chat-context";

/** Shared geometry so the button doesn't jump as the icon swaps. */
const ROUND = "grid h-9 w-9 shrink-0 place-items-center rounded-full transition";

export function ComposerPrimaryAction({ pricing = false } = {}) {
  const { t } = useTranslation("chat");
  const voice = useVoiceChat();
  const isRunning = useAuiState((s) => s.thread.isRunning);
  // `canSend` rather than a text check: it also covers the attachment-only
  // case, where an image is attached but nothing has been typed.
  const canSend = useAuiState((s) => s.composer.canSend);
  // Gates the voice-chat fallback below: voiceChatSupported() reads
  // browser APIs the server does not have, so it must not decide the
  // first render or React would discard the server markup.
  const isClient = useIsClient();
  /**
   * The day’s allowance is spent — a guest’s, or a capped account’s.
   *
   * ⚠️ READ HERE ONLY TO *SHOW* THE REFUSAL, NEVER TO BE IT. The rule
   * is enforced on the send path (onSubmit in thread.jsx), because
   * Enter does not consult a disabled button. Deleting this would make
   * the button lie; deleting the guard there would let the send
   * through.
   */
  const { limited } = useGuestLimit();
  /**
   * The SELECTED ID, not the catalogue entry beside it.
   *
   * ⚠️ DELIBERATELY THE SAME READ AS onSubmit's `!modelStore.get()`,
   * because the two have to agree about what "nothing to send with"
   * means. `selectedModel` below can be null while an id IS selected
   * (one the catalogue no longer carries), and disabling Send on that
   * would refuse sends the send path would have allowed.
   */
  const [selectedId] = useSelectedModel();
  const conversationId = useActiveConversationId();
  const selectedModel = useSelectedModelEntry();
  /**
   * The selected model cannot serve the chosen speed mode. Same source
   * as the notice above the input (useModeConflict), so a dead button
   * always has the sentence that explains it on screen.
   */
  const modeConflict = useModeConflict();
  const mode = useCatalogMode();
  /**
   * The same, for the privacy filter. Kept separate from modeConflict
   * so the dead button's tooltip names the control that actually has to
   * move — see PrivacyConflictNotice in thread.jsx.
   */
  const privacyConflict = usePrivacyConflict();
  const privacy = useCatalogPrivacy();
  /**
   * ⚠️ THIS CONVERSATION'S JOBS, NOT EVERY JOB. The cap is per
   * conversation, and counting globally is what let generations running
   * in another chat grey out this composer's Send with nothing on screen
   * to explain it.
   */
  const jobs = useMediaJobsFor(conversationId);
  /**
   * This conversation is past the chat memory limit.
   *
   * ⚠️ READ HERE ONLY TO *SHOW* THE REFUSAL, exactly as `limited`
   * above: the rule is enforced on the send path in thread.jsx,
   * because clicking this button never submits the form (see the note
   * in the Send branch) and pressing Enter never consults this button.
   * Both halves are needed or the rule holds on one path only.
   */
  const contextLimited = useContextLimit(conversationId);

  /**
   * ⚠️ A MEDIA MODEL NEVER SHOWS STOP HERE. Image and video generations
   * do not run on the thread — up to three go at once, each with its own
   * request (lib/chat/media-jobs.js) — so a single global Stop would be
   * lying about which one it cancels. Each job carries its own cancel;
   * this button stays Send, and greys out once three are in flight.
   *
   * Read AFTER the hooks above and before any early return, so hook
   * order cannot depend on which model is selected.
   */
  const mediaKind = selectedModel?.kind === "image" || selectedModel?.kind === "video";
  /**
   * ⚠️ A TRANSCRIPTION MODEL NEEDS A CLIP, AND `canSend` DOES NOT KNOW
   * THAT. Typing into the hint field alone makes canSend true, so Send
   * lit up and the request came back as the route's 400 "attach a
   * recording to transcribe" — a refusal the composer already had
   * everything it needed to make. The audio panel is the input; until
   * something is in it there is nothing to send.
   */
  const audioInputs = audioInputsFor(selectedModel);
  const needsClip = Boolean(audioInputs?.audioFile);
  const hasClip = useAuiState((s) =>
    (s.composer.attachments || []).some((a) =>
      String(a?.file?.type || a?.contentType || "").startsWith("audio/"),
    ),
  );
  const missingClip = needsClip && !hasClip;
  const runningJobs = jobs.filter((j) => j.status === "running").length;
  const atJobLimit = mediaKind && runningJobs >= MAX_CONCURRENT_MEDIA_JOBS;

  // 1. A run in progress always wins — stopping it is the only sensible
  //    primary action while tokens are streaming. Text only: see above.
  if (isRunning && !mediaKind) {
    return (
      <ComposerPrimitive.Cancel
        aria-label={t("composer.stopGenerating", "Stop generating")}
        className={`${ROUND} bg-inverse text-on-inverse hover:opacity-90`}
      >
        <Square className="h-3.5 w-3.5" />
      </ComposerPrimitive.Cancel>
    );
  }

  // 2. Cancel the voice flow (creating or running).
  if (voice.isActive) {
    return (
      <button
        type="button"
        onClick={voice.cancel}
        aria-label={t("composer.voiceChat.end", "End voice chat")}
        title={t("composer.voiceChat.end", "End voice chat")}
        className={`${ROUND} bg-inverse text-on-inverse hover:opacity-90`}
      >
        <X className="h-4 w-4" />
      </button>
    );
  }

  // 3. Anything typed or attached — send it. Also the fallback when voice
  //    chat is unavailable — either switched off (VOICE_CHAT_ENABLED) or
  //    unsupported by the browser — so the composer always has a usable
  //    action. Reusing this branch is why disabling voice needs no new
  //    UI: an empty composer simply shows the greyed Send button.
  if (canSend || (isClient && (!VOICE_CHAT_ENABLED || !voiceChatSupported()))) {
    /**
     * ⚠️ A GUEST TAKES THE SAME BRANCHES AS EVERYONE ELSE, AND DELETING
     * THE ONE THAT SAID OTHERWISE IS THE FIX. A signed-out reader used
     * to get a plain `type="button"` here whose only action was
     * `gate.blockIfSignedOut()` — written when sending required a
     * sign-in. Enabling guest chat turned that call into a no-op
     * (lib/chat/send-gate.js) and nothing updated this branch: its
     * handler did nothing, it was not a submit either, and it carried
     * no disabled state — so it rendered in the lit accent style. A
     * guest with chats remaining met a Send button that looked live
     * and was inert.
     *
     * Measured before the change: click -> 0 POST /api/chat and the
     * text still sitting in the box; Enter -> message sent, reply
     * rendered. Enter still worked because it reaches the composer
     * form, which this button never did.
     *
     * ⚠️ WHERE A CLICK IS ACTUALLY REFUSED, WHICH IS NOT WHERE YOU
     * WOULD GUESS. ComposerPrimitive.Send renders type="button" and
     * calls composer.send() ITSELF — measured: clicking it fires zero
     * submit events on the form it sits in. So thread.jsx’s onSubmit
     * guards cover ENTER, and the disabled branches below are what
     * cover the BUTTON. Neither is redundant, and a new rule has to be
     * added in both places or it will hold on one path only.
     *
     * Falling through is therefore safe for the rules that HAVE a
     * branch here — the spent cap, a missing clip, a mode or privacy
     * conflict. It also gives guests exactly the behaviour signed-in
     * readers already had, which is the point: one code path, no
     * second send route to drift.
     */

    /**
     * No chats left. Checked FIRST because it outranks every refusal
     * below it — no model, no clip and a mode conflict all stop
     * mattering once the allowance is gone — which is also the order
     * onSubmit applies its guards in.
     *
     * The sentence belongs to GuestLimitNotice above the composer, so
     * the tooltip stays short instead of restating it.
     *
     * ⚠️ A TEMPLATE LITERAL, NOT A QUOTED ATTRIBUTE. JSX does
     * not interpret escapes inside an attribute string, so writing
     * the apostrophe as a backslash-u escape in a quoted title=""
     * puts those six characters on screen verbatim - measured, in
     * the tooltip itself. The conflict branches below are template
     * literals, which JS unescapes before JSX ever sees them, and
     * this one matches them.
     */
    /**
     * The conversation is too big to send at all.
     *
     * \u26a0\ufe0f ABOVE EVEN THE SPENT CAP, because it is the one refusal
     * nothing can lift. A cap ends tomorrow and a missing clip ends
     * when one is attached; this conversation will never accept
     * another message, whatever the reader changes. The sentence and
     * the way out are in the notice above the composer, so the tooltip
     * stays short \u2014 the same division of labour the cap below uses.
     */
    if (contextLimited) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t("composer.sendBlocked.contextLimit", "You\u2019ve reached the chat memory limit.")}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    if (limited) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t("composer.sendBlocked.guestLimit", "You\u2019ve used your chats for today.")}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    /**
     * Nothing to send WITH. reconcileSelection leaves NO selection
     * rather than one the reader cannot call — a guest whose allowlist
     * matches nothing in the catalogue is the ordinary way to get
     * here. Sending then hands the route an empty model, which it
     * reads as DEFAULT_MODEL_ID and refuses.
     *
     * Measured with that exact state, this branch removed: Send lit,
     * one POST /api/chat, the text gone from the box. With it: Send
     * greyed, no request, the text still there to send once a model
     * is available.
     *
     * ⚠️ NOT THE SAME THING AS THE NOTICE ABOVE THE INPUT.
     * CatalogFailureNotice fires on a failed load OR an empty
     * selection, so it is also on screen when a degraded catalogue
     * left a fallback model selected — and THAT send works, so the
     * button must stay live for it. Keying this on the selection
     * alone, exactly as onSubmit does, is what keeps the two in step.
     *
     * ⚠️ THE SEND PATH STILL CHECKS THIS TOO, AND MUST. Enter never
     * consults a disabled button, so onSubmit keeps its own
     * `!modelStore.get()` guard; this one covers the click.
     */
    if (!selectedId) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t("composer.sendBlocked.noModel", "No model to send with \u2014 use \u201cTry again\u201d above to reload the model list.")}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    /**
     * ⚠️ MEDIA NEVER USES ComposerPrimitive.Send, AND THAT IS THE WHOLE
     * POINT. The primitive is disabled whenever `thread.isRunning` is
     * true — so ANY lingering thread run (a text turn still streaming,
     * or one that hung and never closed) left a media model with no Stop
     * (skipped above, correctly) and a dead Send. Measured: text stream
     * hangs, switch to a video model, type a prompt — Send disabled,
     * Stop absent, Enter inserts a newline, nothing can be sent.
     *
     * A generation does not run on the thread, so it must not be gated
     * on the thread. `type="submit"` fires the composer form, which is
     * where the media dispatch already lives (thread.jsx), so there is
     * still exactly one send path.
     */
    /**
     * The generation is being PRICED (user, 2026-12-12): Send asked the
     * gateway what it costs and the price card opens when the answer is
     * back. Spinning and disabled meanwhile, so a second click cannot
     * start a second check — Enter is ignored by the gate itself.
     */
    if (mediaKind && pricing) {
      return (
        <button
          type="submit"
          disabled
          aria-busy="true"
          aria-label={t("chat:mediaCost.checking", "Checking the price…")}
          title={t("chat:mediaCost.checking", "Checking the price…")}
          data-media-cost-checking=""
          className={`${ROUND} bg-accent text-on-accent shadow-sm disabled:opacity-60`}
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        </button>
      );
    }

    if (mediaKind) {
      return (
        <button
          type="submit"
          disabled={!canSend || atJobLimit || Boolean(modeConflict) || Boolean(privacyConflict)}
          aria-label={t("composer.send", "Send message")}
          /**
           * "in this chat" is not padding: the cap is per conversation,
           * so a bare "3 of 3" would read as a limit on the whole app
           * while three more run happily next door.
           */
          title={
            atJobLimit
              ? t("composer.mediaJobs.atLimit", "{{running}} of {{max}} generations running in this chat — wait for one to finish", {
                running: runningJobs,
                max: MAX_CONCURRENT_MEDIA_JOBS,
              })
              : t("composer.mediaJobs.running", "{{running}} of {{max}} generations running in this chat", {
                running: runningJobs,
                max: MAX_CONCURRENT_MEDIA_JOBS,
              })
          }
          className={`${ROUND} bg-muted text-surface shadow-sm hover:opacity-90 enabled:bg-accent enabled:text-on-accent enabled:hover:bg-accent-hover disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    /**
     * ⚠️ ComposerPrimitive.Send CANNOT BE FORCE-DISABLED — it owns its
     * own `disabled`, derived from canSend and thread.isRunning, and a
     * `disabled` prop passed in does not survive. So a mode conflict
     * drops to the same plain submit button the media branch uses: the
     * form still carries the send, and the guard in thread.jsx still
     * refuses it, but the button now LOOKS refused instead of sending
     * into a block.
     */
    if (missingClip) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t("composer.sendBlocked.audioMissing", "Attach or record audio to transcribe first.")}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    if (privacyConflict) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t(
            "composer.sendBlocked.privacy",
            "{{model}} isn\u2019t allowed by the {{filter}} privacy filter \u2014 pick another model, or lower the filter in the header.",
            { model: privacyConflict.label, filter: tm(t, PRIVACY_LABEL_MSGS[privacy]) },
          )}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    if (modeConflict) {
      return (
        <button
          type="submit"
          disabled
          aria-label={t("composer.send", "Send message")}
          title={t(
            "composer.sendBlocked.mode",
            "{{model}} isn\u2019t available in {{mode}} — pick another model, or switch the speed mode to Default.",
            { model: modeConflict.label, mode: tm(t, MODE_LABEL_MSGS[mode]) },
          )}
          className={`${ROUND} bg-muted text-surface shadow-sm disabled:opacity-40`}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      );
    }

    return (
      <ComposerPrimitive.Send
        aria-label={t("composer.send", "Send message")}
        // Inactive (empty → disabled): neutral grey. Active (has text →
        // enabled): theme green.
        className={`${ROUND} bg-muted text-surface shadow-sm hover:opacity-90 enabled:bg-accent enabled:text-on-accent enabled:hover:bg-accent-hover disabled:opacity-40`}
      >
        <ArrowUp className="h-4 w-4" />
      </ComposerPrimitive.Send>
    );
  }

  // 4. Empty composer — offer voice chat (a guest is asked to sign in first).
  return <VoiceChatStart />;
}

function VoiceChatStart() {
  const { t } = useTranslation("chat");
  const voice = useVoiceChat();

  return (
    <button
      type="button"
      onClick={voice.start}
      aria-label={t("composer.voiceChat.start", "Start voice chat")}
      title={t("composer.voiceChat.title", "Voice chat")}
      className={`${ROUND} bg-inverse text-on-inverse hover:opacity-90`}
    >
      <AudioLines className="h-4 w-4" />
    </button>
  );
}
