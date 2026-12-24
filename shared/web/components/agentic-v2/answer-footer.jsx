"use client";

/**
 * Under a finished answer, in two rows:
 *
 *   1. Actions on the left: Read aloud (F4), Copy answer, then three menus:
 *      Regenerate (another model, F19),
 *      Rewrite (the quick actions and Translate, F3; latest answer only) and
 *      Create (an image or a video from this answer).
 *      Information on the right, quieter: the Unfiltered badge. On a phone
 *      it takes its own line.
 *   2. "Ask next": the suggested follow-ups (F18), latest answer only.
 *
 * A standard-lane refusal, when Mature content is on and it is not a hard
 * block (content policy or child safety), retries in the Unfiltered lane on
 * its own, once, without the user clicking (a short "Retrying with
 * Unfiltered…" line, not a button); if that retry can't start the manual
 * button comes back as the fallback. The retry runs in the same turn, and a
 * turn auto-retries only once (the manual button is offered after that), so
 * a run that still comes back standard can't start a loop. A turn whose question names
 * a connector the user could add gets one small "Connect <Title> to use it
 * here" chip (synced chats only).
 *
 * Copy answer is Quick Chat's component. Create sends an ordinary message,
 * so this chat's own image and video flow (proposal, price, plan check)
 * handles it.
 */

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, CornerDownRight, Image as ImageIcon, Languages, PenLine, RefreshCw, ShieldOff, Sparkles, Square, Video as VideoIcon, Volume2 } from "lucide-react";
import { ACTION_BUTTON, CopyAnswer } from "@/components/chat/answer-actions";
import { clip, toPrompt } from "@/components/chat/response-media-actions";
import { canonicalWidgetLanguage } from "@/lib/chat/widgets/language";
import { QUICK_ACTIONS, TRANSLATE_LANGUAGES, answerDriver, translatePrompt } from "@/lib/agentic-v2/answer-meta";
import { alternativeDrivers } from "@/lib/agentic-v2/drivers";
import { CardSendNotice, useCardActions, useCardSend, useConnectorSuggestion, useIsLastTurn } from "./cards/card-actions";
import { ConnectorSuggestionChip } from "./connector-suggestion";
import { FooterMenu, MenuItem, MenuLabel, MenuSeparator, useFocusFirstItem } from "./footer-menu";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { isHardRefusal } from "@/lib/agentic-v2/lane";
import { MatureBlockedCard } from "./cards/mature-blocked-card";

function usePlaying(player) {
  const [playing, setPlaying] = useState(() => player?.playing?.() ?? null);
  useEffect(() => (player?.subscribe ? player.subscribe(setPlaying) : undefined), [player]);
  return playing;
}

/** Turns whose Unfiltered retry has already been auto-fired: at most once per
 *  turn, so a retry that still comes back refused (it runs in the same turn)
 *  never fires another, nor does a remount of the same footer. Session-scoped. */
const autoRetriedTurns = new Set();

/**
 * Fires the Unfiltered retry of an eligible refusal once per turn. Returns
 * true until it has been fired. A retry that starts replaces this answer;
 * one that can't start leaves it, with the manual button.
 */
function useAutoUnfilterPending(eligible, turnId, retryUnfiltered) {
  const [, setSettled] = useState(null);
  useEffect(() => {
    if (!eligible || autoRetriedTurns.has(turnId)) return;
    autoRetriedTurns.add(turnId);
    Promise.resolve()
      .then(() => retryUnfiltered(turnId))
      .catch(() => {})
      .finally(() => setSettled(turnId));
  }, [eligible, turnId, retryUnfiltered]);
  return eligible && !autoRetriedTurns.has(turnId);
}

export function AnswerFooter({ view, turnId }) {
  const { t } = useTranslation("agents");
  const {
    send,
    readAloud,
    rerun,
    drivers,
    followups,
    soulChat,
    retryUnfiltered,
    openPrivacy,
    dismissConnectorSuggestion,
  } = useCardActions();
  // Live values through their own hooks: only the footers whose answer changes re-render (A9).
  const isLast = useIsLastTurn(turnId);
  const suggestionLive = useConnectorSuggestion(turnId);
  const playing = usePlaying(readAloud);
  const { trySend, notice } = useCardSend();
  const [error, setError] = useState(null);
  // A hard block (content policy, child safety) holds on every lane and every model: no retry of any kind is offered.
  const policyBlocked = Boolean(view?.refused && isHardRefusal(view.refusedReason));
  // A standard-lane refusal retries in the Unfiltered lane on its own when
  // Mature content is on (retryUnfiltered present) and it is not a hard block.
  const canAutoUnfilter = Boolean(view?.refused && !policyBlocked && view.lane !== "uncensored" && !soulChat && typeof retryUnfiltered === "function");
  const autoUnfilterPending = useAutoUnfilterPending(canAutoUnfilter, turnId, retryUnfiltered);
  if (!view || view.running) return null;
  const refusal = policyBlocked ? (
    <PolicyNotice reason={view.refusedReason} />
  ) : autoUnfilterPending ? (
    <RetryingUnfilteredNotice />
  ) : view.refused && view.lane !== "uncensored" ? (
    <RefusalNotice turnId={turnId} retryUnfiltered={retryUnfiltered} openPrivacy={openPrivacy} />
  ) : null;
  if (!view.text?.trim()) return refusal;

  const driver = answerDriver(view);
  const last = isLast;
  const speaking = playing === turnId;
  const suggestion = suggestionLive;
  const otherModels = !soulChat && rerun && !policyBlocked ? alternativeDrivers(drivers, view.lane, driver) : [];
  const hasMeta = view.lane === "uncensored";

  async function toggleSpeak() {
    setError(null);
    try {
      await readAloud.play(turnId, view.text);
    } catch (err) {
      if (err?.name === "AbortError") return;
      setError(friendlyError(err, t("answerFooter.readAloudFailed", "Could not read this aloud.")));
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="answer-footer">
      {refusal}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-0.5 text-muted" data-testid="answer-actions">
          {readAloud ? (
            <button
              type="button"
              onClick={toggleSpeak}
              aria-label={speaking ? t("answerFooter.stopReadAloud", "Stop reading aloud") : t("answerFooter.readAloud", "Read aloud")}
              title={speaking ? t("answerFooter.stopReadAloud", "Stop reading aloud") : t("answerFooter.readAloud", "Read aloud")}
              className={ACTION_BUTTON}
            >
              {speaking ? <Square className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
            </button>
          ) : null}
          {!soulChat ? <CopyAnswer text={view.text} /> : null}
          {otherModels.length ? <RegenerateButton models={otherModels} onModel={(d) => rerun(turnId, d)} /> : null}
          {!soulChat && last && send ? <RewriteMenu onSend={send} /> : null}
          {!soulChat && send ? <CreateMenu text={view.text} onSend={trySend} /> : null}
        </div>
        {hasMeta ? (
          <div className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs text-faint sm:ml-auto sm:w-auto" data-testid="answer-meta">
            {view.lane === "uncensored" ? (
              <span className="inline-flex items-center rounded-full bg-selected px-2 py-0.5 text-[11px] font-medium text-muted" data-testid="lane-badge">
                {t("answerFooter.unfiltered", "Unfiltered")}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <CardSendNotice notice={notice} />
      {soulChat ? null : suggestion ? <ConnectorSuggestionChip suggestion={suggestion} onDismiss={dismissConnectorSuggestion || undefined} /> : null}
      {!soulChat && last && send && followups ? <Followups turnId={turnId} load={followups} onSend={send} /> : null}
    </div>
  );
}

function PolicyNotice({ reason }) {
  const { t } = useTranslation("agents");
  if (reason === "child_safety") {
    return (
      <p className="text-xs text-muted" data-testid="child-safety-refusal">
        {t("answerFooter.refusal.childSafety", "This was blocked under our child-safety policy.")}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted" data-testid="policy-refusal">
      {t("answerFooter.refusal.policy", "This request isn't allowed under our content policy, so it can't be answered.")}
    </p>
  );
}

function RetryingUnfilteredNotice() {
  const { t } = useTranslation("agents");
  return (
    <p className="inline-flex items-center gap-1.5 text-xs text-muted" data-testid="retrying-unfiltered" role="status">
      <ShieldOff className="h-3.5 w-3.5 animate-pulse" aria-hidden />
      {t("answerFooter.retryingUnfiltered", "Retrying with Unfiltered…")}
    </p>
  );
}

function RefusalNotice({ turnId, retryUnfiltered, openPrivacy }) {
  const { t } = useTranslation("agents");
  if (retryUnfiltered) {
    return (
      <div>
        <button
          type="button"
          onClick={() => retryUnfiltered(turnId)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-selected"
          data-testid="retry-unfiltered"
        >
          <ShieldOff className="h-3.5 w-3.5" aria-hidden /> {t("answerFooter.retryUnfiltered", "Retry with Unfiltered")}
        </button>
      </div>
    );
  }
  // Mature content off (or a guest): the card, not a line (user, 2026-12-15).
  return <MatureBlockedCard openPrivacy={openPrivacy} />;
}

/**
 * F19: answer again with the lane's next driver. Model names are never
 * shown, so this is one button, not a menu of models. (Retry with
 * Unfiltered is its own button in the row.)
 */
export function RegenerateButton({ models, onModel }) {
  const { t } = useTranslation("agents");
  const label = t("answerFooter.tryAnother", "Try another answer");
  return (
    <button type="button" onClick={() => onModel(models[0])} aria-label={label} title={label} className={ACTION_BUTTON} data-testid="regenerate">
      <RefreshCw className="h-4 w-4" aria-hidden />
    </button>
  );
}

/** F3: rewrite the latest answer (shorter, longer, …) or translate it. */
export function RewriteMenu({ onSend }) {
  const { t } = useTranslation("agents");
  return (
    <FooterMenu icon={PenLine} label={t("answerFooter.rewrite", "Rewrite")} testId="quick-actions">
      <RewriteItems onSend={onSend} />
    </FooterMenu>
  );
}

/** The menu's content: the rewrites, or (after Translate) the language list. Resets when the menu closes. */
function RewriteItems({ onSend }) {
  const { t } = useTranslation("agents");
  const [languages, setLanguages] = useState(false);
  useFocusFirstItem(languages);
  if (languages) {
    return (
      <>
        <MenuItem icon={ChevronLeft} keepOpen onSelect={() => setLanguages(false)} testId="translate-back">
          {t("common:actions.back", "Back")}
        </MenuItem>
        <MenuLabel>{t("answerFooter.translate.aria", "Translate to")}</MenuLabel>
        {TRANSLATE_LANGUAGES.map((l) => (
          <MenuItem key={l} onSelect={() => onSend(translatePrompt(l))} testId={`translate-${l}`}>
            {l}
          </MenuItem>
        ))}
      </>
    );
  }
  return (
    <>
      {QUICK_ACTIONS.map((a) => (
        <MenuItem key={a.id} onSelect={() => onSend(a.prompt)} testId={`rewrite-${a.id}`}>
          {tm(t, a.label)}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem icon={Languages} keepOpen onSelect={() => setLanguages(true)} trailing={<ChevronRight className="h-4 w-4 text-muted" aria-hidden />} testId="rewrite-translate">
        {t("answerFooter.translate.option", "Translate")}
      </MenuItem>
    </>
  );
}

/** An image or a video made from this answer: sent as an ordinary message. */
export function CreateMenu({ text, onSend }) {
  const { t } = useTranslation("agents");
  return (
    <FooterMenu icon={Sparkles} label={t("answerFooter.create.menu", "Create")} testId="create-menu">
      <MenuItem icon={ImageIcon} onSelect={() => onSend(mediaRequestText("image", text))} testId="answer-generate-image">
        {t("answerFooter.create.image", "Image from this answer")}
      </MenuItem>
      <MenuItem icon={VideoIcon} onSelect={() => onSend(mediaRequestText("video", text))} testId="answer-generate-video">
        {t("answerFooter.create.video", "Video from this answer")}
      </MenuItem>
    </FooterMenu>
  );
}

/** How much of an answer rides along (Quick Chat's bound for the same request). */
const MEDIA_PROMPT_CHARS = 4000;
const MEDIA_LEAD = {
  image: "Create an image based on this:",
  video: "Create a video based on this:",
};

/** Fence kinds that are conversation controls, not content. */
const NOT_CONTENT = new Set(["suggestions", "videosuggestion"]);
const OPENER = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/;

/**
 * The answer without its follow-up and video-suggestion blocks. Sent back
 * as a request, those would draw a live "Generate Video" card (and
 * clickable follow-ups) inside the reader's own message bubble.
 */
export function withoutControlFences(markdown) {
  const out = [];
  let fence = null; // { marker, drop }
  for (const line of String(markdown || "").split("\n")) {
    if (fence) {
      if (!fence.drop) out.push(line);
      if (closesFence(line, fence.marker)) fence = null;
      continue;
    }
    const open = OPENER.exec(line);
    if (open) {
      const lang = canonicalWidgetLanguage(open[2].trim().split(/\s+/)[0] || "");
      fence = { marker: open[1], drop: Boolean(lang && NOT_CONTENT.has(lang)) };
      if (!fence.drop) out.push(line);
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

/** A closing fence: up to 3 spaces, then at least as many of the same marker character, nothing else. */
function closesFence(line, marker) {
  const indent = line.length - line.trimStart().length;
  const body = line.trim();
  return indent <= 3 && body.length >= marker.length && [...body].every((c) => c === marker[0]);
}

/** The message Create sends: the lead, then the answer (content fences kept whole). */
export function mediaRequestText(kind, answer) {
  const body = toPrompt(withoutControlFences(answer));
  return body && MEDIA_LEAD[kind] ? `${MEDIA_LEAD[kind]}\n\n${clip(body, MEDIA_PROMPT_CHARS)}` : "";
}

/** F18: up to 4 tappable follow-up questions; nothing at all when they can't be had. */
export function Followups({ turnId, load, onSend }) {
  const { t } = useTranslation("agents");
  const [state, setState] = useState({ turnId: null, items: [] });
  useEffect(() => {
    let alive = true;
    Promise.resolve(load(turnId))
      .then((items) => alive && setState({ turnId, items: Array.isArray(items) ? items.slice(0, 4) : [] }))
      .catch(() => alive && setState({ turnId, items: [] }));
    return () => {
      alive = false;
    };
  }, [turnId, load]);
  const items = state.turnId === turnId ? state.items : [];
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-0.5 pt-1" aria-labelledby={`followups-${turnId}`}>
      <h3 id={`followups-${turnId}`} className="px-1.5 text-xs font-medium text-faint">
        {t("answerFooter.followups.heading", "Ask next")}
      </h3>
      <ul className="flex flex-col gap-0.5" data-testid="followups" aria-label={t("answerFooter.followups.aria", "Suggested follow-ups")}>
        {items.map((q) => (
          <li key={q}>
            <button
              type="button"
              onClick={() => onSend(q)}
              className="inline-flex max-w-full items-start gap-1.5 rounded-lg px-1.5 py-1 text-left text-sm text-muted transition hover:bg-selected hover:text-ink"
            >
              <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0">{q}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
