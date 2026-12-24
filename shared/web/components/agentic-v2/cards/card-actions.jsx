"use client";

/**
 * What a card may do, supplied by the screen: decide an approval, start a
 * video, retry a turn. Cards never call the network themselves except
 * through these, so a card renders identically in a fixture replay test.
 */

import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { labelForCard } from "@/lib/agentic-v2/labels";

const noop = async () => null;

export const CardActionsContext = createContext({
  decide: noop, // (runId, approvalId, decision, {edits}?) -> {price_changed}? (F25)
  setApprovalLimit: null, // (usd) — "Don't ask again under $X" (F25)
  approvalUsd: null, // the user's "don't ask under $X" once preferences loaded
  continueRun: null, // (turnId) — F29 Continue after a budget stop
  createVideo: noop, // (proposal, {runId, lane}) -> {video_id}
  videoStatus: noop, // (videoId) -> {status, progress, error}
  retry: noop, // (turnId)
  imageFeedback: null, // (assetId, event) -> {events}; like | dislike | download | clear (synced chats only)
  imageLabel: () => null, // (card) -> "img2" | null (thread-order tag, F1)
  imageSrc: null, // ("img2" | asset id) -> a thread picture's URL | null (the video card's source thumbnail)
  tagImage: null, // ({asset_id, label, src}, {edit}) — Edit / Use on image cards (F2)
  send: null, // (text, {attachments}?) — quick actions (F3), photo actions (G3/G4), quiz/itinerary follow-ups
  running: false, // a run is in progress (sends are refused until it ends)
  getDocument: null, // (documentId) -> render response with fresh URLs (G1/G2); synced chats only
  setCardState: null, // (card, next) — next: "skipped"|"approved"|"done" or {state, ...extras} (quiz score)
  readAloud: null, // {play(key, text), playing(), subscribe(fn)} (F4)
  isLastTurn: () => false, // (turnId)
  followups: null, // (turnId) -> Promise<string[]> (F18)
  soulChat: false, // Soul threads hide Agentic chrome (F18 chips, rerun, timeline)
  soulName: "", // wait copy ("{{name}} is writing back…")
  signedIn: true, // false for a guest: an account limit (no_credits, access_denied) asks them to sign in
  requireSignIn: null, // (text?) — opens sign-in (a guest's Mature-content refusal card)
  matureAllowed: null, // true/false: the plan allows Mature content (Pro+); null = not known yet
  videoGated: false, // a guest or Free account: the video card offers Sign In / Upgrade, never the hand-off
  rerun: null, // (turnId, driver) — answer with another model (F19)
  memory: null, // {accept({text, kind, thread_id}) -> {note}, undo(noteId)} — the memory card (M1)
  threadId: null, // the chat's id (memory accept records its source)
  drivers: null, // {standard:[…], uncensored:[…]} from /config (F19)
  mode: "synced",
  scheduled: null, // {list() -> Task[], update(id, patch) -> Task, remove(id)} — schedule cards (Phase 5); synced chats only
  surface: null, // "extension" inside the extension's side panel (links open a new tab)
  connectorSuggestion: null, // (turnId) -> {id, title, icon_url} | null — "Connect <Title> to use it here" (synced chats only)
  dismissConnectorSuggestion: null, // (catalogId) — remembered for 30 days on this browser
  media: null, // R1: {getMediaJob(id), createMediaJob({quote_id}), cancelMediaJob(id), assetVersions(assetId)} — synced chats and rooms only
});

export const useCardActions = () => useContext(CardActionsContext);

// ── live values (A9) ────────────────────────────────────────────────────────
// ⚠️ The actions above are ONE context value read by every card and footer.
// Values that change at each run start/end (running, the last turn, the
// thread's pictures, the connector chips) used to live in it too, so every
// card in the chat re-rendered at each run start and end, past TurnBody's
// memo. The screen now keeps them in a small store instead: the actions
// value stays the same object, and the hooks below re-render a component
// only when ITS answer changes (this turn became / stopped being the last one,
// this card's label moved). Callbacks read the store when called.
// Without a store (a card rendered on its own, tests) the hooks read the
// actions value as before.

/** {get(), set(patch), subscribe(fn)}: the screen's live values. */
export function createCardLive(initial = {}) {
  let value = { ...initial };
  const listeners = new Set();
  return {
    get: () => value,
    set(patch) {
      const next = { ...value, ...patch };
      if (Object.keys(next).every((k) => next[k] === value[k])) return;
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export const CardLiveContext = createContext(null);
const noSubscribe = () => () => {};

function useLive(select, fallback, equal = Object.is) {
  const store = useContext(CardLiveContext);
  const actions = useContext(CardActionsContext);
  const last = useRef(null);
  const read = () => {
    const v = store ? select(store.get()) : fallback(actions);
    // An equal answer keeps the earlier object (useSyncExternalStore needs a stable snapshot).
    if (last.current && equal(last.current.v, v)) return last.current.v;
    last.current = { v };
    return v;
  };
  return useSyncExternalStore(store ? store.subscribe : noSubscribe, read, read);
}

/** A run is in progress. */
export const useCardRunning = () => useLive((l) => Boolean(l.running), (a) => Boolean(a.running));

/** This turn is the chat's last one and nothing runs (Continue, follow-ups, Retry). */
export const useIsLastTurn = (turnId) =>
  useLive(
    (l) => Boolean(turnId) && turnId === l.lastTurnId && !l.running,
    (a) => Boolean(a.isLastTurn?.(turnId)),
  );

const sameSuggestion = (a, b) => a === b || (a?.id && a.id === b?.id && a.title === b?.title && a.icon_url === b?.icon_url);
/** "Connect <Title> to use it here" for this turn, or null. */
export const useConnectorSuggestion = (turnId) =>
  useLive(
    (l) => (typeof l.suggestionFor === "function" ? l.suggestionFor(turnId) || null : null),
    (a) => (typeof a.connectorSuggestion === "function" ? a.connectorSuggestion(turnId) || null : null),
    sameSuggestion,
  );

/** The label of a thread picture, `(card) -> "img2" | null`; a new function only when the pictures change. */
export function useImageLabeler() {
  const images = useLive((l) => l.images || null, () => null);
  const { imageLabel } = useCardActions();
  return useMemo(() => (images ? (card) => labelForCard(images, card) : imageLabel || (() => null)), [images, imageLabel]);
}

/** A thread picture's URL by label or asset id, `(ref) -> url | null`, or null when there are none. */
export function imageSrcIn(images, ref) {
  return (images || []).find((i) => i.label === ref || (i.asset_id && i.asset_id === ref))?.src || null;
}
export function useImageSrcResolver() {
  const images = useLive((l) => l.images || null, () => null);
  const { imageSrc } = useCardActions();
  return useMemo(() => (images ? (ref) => imageSrcIn(images, ref) : imageSrc || null), [images, imageSrc]);
}

/** Shown when a card's button can't send because an answer is still being written. */
export const WAIT_TO_SEND = "Wait for the current answer to finish, then send.";
export const NOT_SENT = "That didn't send. Try again.";

/**
 * A card's send with feedback: `trySend(text, opts)` resolves true only when
 * a run actually started. Otherwise `notice` says why nothing happened
 * (an answer is still running, or it didn't go out), so a button never
 * silently does nothing.
 */
export function useCardSend() {
  const { send, running: runningValue } = useCardActions();
  // Read when the button is pressed: a card that only sends needn't re-render at each run start/end (A9).
  const live = useContext(CardLiveContext);
  const [notice, setNotice] = useState(null);
  const trySend = useCallback(
    async (text, opts) => {
      if (typeof send !== "function" || !text) return false;
      const isRunning = () => (live ? Boolean(live.get().running) : Boolean(runningValue));
      if (isRunning()) {
        setNotice(WAIT_TO_SEND);
        return false;
      }
      let started = null;
      try {
        started = await (opts === undefined ? send(text) : send(text, opts));
      } catch {
        started = null;
      }
      setNotice(started ? null : isRunning() ? WAIT_TO_SEND : NOT_SENT);
      return Boolean(started);
    },
    [send, runningValue, live],
  );
  return { canSend: typeof send === "function", trySend, notice };
}

/**
 * "Ask again" on a card whose offer can't be used any more (a video
 * suggestion or an approval that expired while it waited): the turn's own
 * question goes again, with its pictures, through the same `retry` as the
 * error card's Retry, so the agent makes a fresh card. `askAgain()`
 * resolves true only when a run started; otherwise `notice` says why, with
 * useCardSend's notices. `asked` stays true once one started, so the button
 * can't start a second. `canAsk` is false where the screen has no retry
 * (team rooms, tool pages): the card then shows its message alone.
 */
export function useAskAgain(turnId) {
  const { retry, running: runningValue } = useCardActions();
  const live = useContext(CardLiveContext);
  const [notice, setNotice] = useState(null);
  const [asking, setAsking] = useState(false);
  const [asked, setAsked] = useState(false);
  const canAsk = Boolean(turnId) && typeof retry === "function" && retry !== noop;
  const askAgain = useCallback(async () => {
    if (!canAsk) return false;
    const isRunning = () => (live ? Boolean(live.get().running) : Boolean(runningValue));
    if (isRunning()) {
      setNotice(WAIT_TO_SEND);
      return false;
    }
    setAsking(true);
    let started = null;
    try {
      started = await retry(turnId);
    } catch {
      started = null;
    }
    setAsking(false);
    setAsked(Boolean(started));
    setNotice(started ? null : isRunning() ? WAIT_TO_SEND : NOT_SENT);
    return Boolean(started);
  }, [canAsk, retry, turnId, runningValue, live]);
  return { canAsk, askAgain, asking, asked, notice };
}

/** The one-line note under a card's buttons. */
export function CardSendNotice({ notice }) {
  const { t } = useTranslation("agents");
  if (!notice) return null;
  return (
    <p role="status" className="mt-2 text-sm text-muted" data-testid="card-send-notice">
      {notice === WAIT_TO_SEND ? t("cards.send.wait", "Wait for the current answer to finish, then send.") : notice === NOT_SENT ? t("cards.send.notSent", "That didn't send. Try again.") : notice}
    </p>
  );
}
