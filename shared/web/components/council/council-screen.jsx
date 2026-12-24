/**
 * CouncilScreen — /compare and /compare/[id] (Compare).
 * ------------------------------------------------------------------
 * One question, 2–4 text models side by side, then a judge. Signed-in,
 * Pro-and-above only; only models the gateway searches the web for, and
 * never E2EE ones (the judge has to read every answer in the clear).
 *
 * Runs outside assistant-ui: the thread runtime owns one stream, and a
 * Council turn is N+1 of them. Persistence, history and the sidebar are
 * the chat surface's own (IndexedDB via the conversation repository),
 * with the whole council carried on the assistant row — see
 * lib/council/turns.js. Conversation switches are URL-only (pushState),
 * exactly as /chat does, so a first send never remounts the screen.
 *
 * Every stream has its own AbortController, so one card can be stopped
 * or re-run (↻) without touching the others; a re-run always re-judges.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { enterInsertsNewline } from "@/lib/ui/enter-sends";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import { CompareIcon } from "@/components/menu-icons";
import { Mic, ArrowDown, ArrowUp, Loader2, Scale, Square, X } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { useIsClient } from "@/lib/use-is-client";
import { useSendGate } from "@/lib/chat/send-gate";
import { clearModelLockAlert, setModelLockAlert } from "@/lib/chat/model-lock-store";
import { buildModelLockAlert } from "@/lib/chat/model-lock-message";
import { ModelLockNotice } from "@/components/chat/model-lock-notice";
import { PlanNotice } from "@/components/chat/plan-notice";
import { InfoNotice } from "@/components/chat/info-notice";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { ContextLimitNotice } from "@/components/chat/context-limit-notice";
import { useContextLimit } from "@/lib/chat/context-limit-store";
import { SlowResponseNotice } from "@/components/chat/slow-response-notice";
import { openSubscriptionPage } from "@/lib/billing/subscription-nav";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useCatalogPrivacy, useCatalogStatus, useModelCatalog } from "@/lib/chat/model-store";
import { eligibleForPrivacy } from "@/lib/ai/privacy";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { useSidebarHistory } from "@/lib/chat/use-sidebar-history";
import {
  clearConversationCouncil,
  getConversationCouncil,
  setConversationCouncil,
} from "@/lib/chat/council-conversations";
import { clearConversationAgent } from "@/lib/chat/agent-conversations";
import { refreshUsage, usageStore, useUsage } from "@/lib/billing/usage-store";
import { getUsage } from "@/lib/billing/usage";
import {
  checkCouncilAffordable,
  estimateCouncilCost,
  estimateTokens,
  resolveRemaining,
} from "@/lib/council/cost";
import { knownCreditsRate } from "@/lib/billing/credits-rate";
import { formatCreditAmount } from "@/lib/agentic-v2/money";
import { memoriesForSend, extractAfterRun } from "@/lib/memory/session";
import { getMemorySettings } from "@/lib/memory/store";
import { contextFor, shouldInject } from "@/lib/memory/policy";
import {
  COUNCIL_MIN_MEMBERS,
  COUNCIL_PATH,
  NO_JUDGE,
} from "@/lib/council/constants";
import {
  canUseCouncil,
  councilEligibleModels,
  councilEligibleImageModels,
  councilListableModels,
  councilListableImageModels,
  resolveJudge,
} from "@/lib/council/eligibility";
import { runJudge, runMember } from "@/lib/council/run";
import {
  clearRun,
  getRun,
  startRun,
  stopJudge as stopJudgeRun,
  stopMember as stopMemberRun,
  stopRun,
  subscribe as subscribeRun,
  UNSAVED_KEY,
} from "@/lib/council/run-registry";
import { contextTextOf, storedToTurns, turnsToStored } from "@/lib/council/turns";
import { ModelIcon } from "@/components/chat/model-icon";
import { useMediaCostGate } from "@/components/chat/media-cost-card";
import { CouncilModelPicker } from "./council-model-picker";
import {
  ComposerShell,
  ComposerExpandButton,
} from "@/components/chat/composer-shell";
import { appendSpoken, useDictation } from "@/lib/chat/use-dictation";
import { DictationTracker } from "@/components/chat/dictation-tracker";
import { useFollowBottom } from "@/lib/ui/use-follow-bottom";
import { CouncilTurn } from "./council-turn";
import { ChatImageViewer } from "@/components/chat/chat-image-viewer";
import { acceptsImageInput } from "@/lib/ai/capabilities";
import { useTranslation } from "react-i18next";
import { CLASSIC_CHAT_HREF } from "@/lib/agentic-v2/default-chat";
import { COMPARE_ALIAS } from "@/lib/routing/route-aliases.mjs";

/** Same settle delay as the chat thread — the charge lands a beat after the stream. */
const SPEND_SETTLE_MS = 1500;
const PERSIST_DEBOUNCE_MS = 400;
const PIN_THRESHOLD_PX = 96;

let turnSeq = 0;
const newTurnId = () => `turn_${Date.now().toString(36)}_${(turnSeq++).toString(36)}`;

const isLive = (x) => x?.status === "streaming" || x?.status === "pending";

/**
 * Memory is injected only when EVERY member may see it. One external
 * model with sharing switched off is enough to withhold it from the
 * whole council — the alternative is a per-column leak.
 */
async function memoriesForCouncil(question, lineupModels) {
  try {
    const settings = await getMemorySettings();
    if (!settings) return { facts: [], fileChunks: [], summaries: [] };
    const allowed = lineupModels.every((m) => shouldInject(contextFor({ model: m, settings })));
    if (!allowed) return { facts: [], fileChunks: [], summaries: [] };
    return await memoriesForSend({
      messages: [{ role: "user", parts: [{ type: "text", text: question }] }],
      model: lineupModels[0] || null,
    });
  } catch {
    return { facts: [], fileChunks: [], summaries: [] };
  }
}

/** What one Compare image member draws, as the price check asks it: run.js sends no size or count. */
const compareImageRequest = (id) => ({ model: id, type: "image", n: 1 });
/** A lineup as one comparable value: its kind and its members, in order. */
const lineupKey = (kind, ids) => `${kind}:${ids.join(",")}`;

export function CouncilScreen({ conversationId }) {
  const { t } = useTranslation("compare");
  const router = useRouter();
  const isClient = useIsClient();
  const authToken = useSelector((s) => s.auth.authToken);
  const userApiKey = useSelector((s) => s.auth.userApiKey);
  const userId = useSelector((s) => s.auth.userInfo?.id ?? null);
  const { signedIn, requireSignIn } = useSendGate();
  // displayPlan, not plan: the gate is "what the account pays for", and
  // `plan` falls back to a development default when nothing is known.
  const { displayPlan, status: planStatus } = useUserPlan();
  const catalog = useModelCatalog();
  // Remaining USD budget, for the council cost pre-flight in send().
  const { usage, status: usageStatus } = useUsage();
  /* True while send() is awaiting the balance: Enter pressed again in
     that gap must not start a second turn. */
  const checkingCostRef = useRef(false);
  const repo = getConversationRepository();
  const { threads, refresh } = useSidebarHistory(authToken);

  /**
   * A council compares LIKE WITH LIKE, so the lineup is one kind at a
   * time — text models answering, or image models drawing. Mixing them
   * would put a paragraph beside a picture and call it a comparison.
   *
   * `council.kind` is the switch; `eligible` follows it, which keeps the
   * picker, the default lineup and the send-time validation all reading
   * from one list instead of three that can disagree.
   *
   * Each kind keeps its own lineup, so Text -> Image -> Text brings the
   * text picks back instead of emptying them.
   */
  const [council, setCouncil] = useState({ kind: "chat", lineups: { chat: [], image: [] } });
  const councilKind = council.kind;
  const isImageCouncil = councilKind === "image";

  /**
   * ⚠️ THE PRIVACY FILTER IS APPLIED HERE, NOT ONLY IN THE PANEL.
   * ModelPickerPanel dims what the filter excludes, but Council's row
   * click is gated on THIS set (see canSelect in council-model-picker)
   * — without it a mouse click would drop a filtered-out model straight
   * into the lineup past a row that was visibly dimmed.
   *
   * It also reaches send(), which filters `members` by these ids, so
   * raising the filter drops the models it now excludes from the next
   * run. That is exactly what a plan downgrade already does.
   */
  const privacy = useCatalogPrivacy();
  const eligible = useMemo(
    () =>
      eligibleForPrivacy(
        isImageCouncil
          ? councilEligibleImageModels(catalog, displayPlan)
          : councilEligibleModels(catalog, displayPlan),
        privacy,
      ),
    [catalog, displayPlan, isImageCouncil, privacy],
  );
  const eligibleIds = useMemo(() => new Set(eligible.map((m) => m.id)), [eligible]);

  /**
   * A premium model was clicked without the plan for it.
   *
   * The same notice Classic Chat raises, in the same place and the same
   * words — Council refusing differently would read as a different
   * product rule rather than the same subscription.
   */
  const blockedPick = useCallback(
    (model) => {
      setModelLockAlert(buildModelLockAlert({ model, signedIn, catalog }));
    },
    [signedIn, catalog],
  );
  /**
   * What the picker SHOWS — `eligible` plus the models this plan does not
   * cover, which the panel renders dimmed and badged with the plan that
   * unlocks them.
   *
   * ⚠️ TWO LISTS, AND ONLY ONE OF THEM DECIDES ANYTHING. A Pro account
   * saw two rows out of thirteen with nothing to say why; that is a
   * display problem, so the fix is a display list. Everything that
   * decides what RUNS — resolveJudge() below and the send-time lineup
   * filter in send() — stays on `eligible`, so a locked model can be
   * looked at and never used.
   */
  const listable = useMemo(
    () =>
      isImageCouncil
        ? councilListableImageModels(catalog, displayPlan)
        : councilListableModels(catalog, displayPlan),
    [catalog, displayPlan, isImageCouncil],
  );
  const modelsById = useMemo(() => new Map(catalog.map((m) => [m.id, m])), [catalog]);

  const [activeId, setActiveId] = useState(conversationId || null);
  /**
   * Has THIS conversation hit the chat memory limit?
   *
   * ⚠️ `activeId`, NOT THE active-conversation STORE. That store is
   * published by Classic Chat's ThreadSideEffects and is not Compare's
   * — reading it here would key the lock to whatever conversation the
   * other surface last had open.
   */
  const contextLimited = useContextLimit(activeId);
  const [turns, setTurns] = useState([]);
  const [judgeChoice, setJudgeChoice] = useState(null);
  /**
   * ⚠️ STARTS EMPTY, NOT AT A SUGGESTED LINEUP (see `council` above).
   * Opening with models already chosen made the first decision look like
   * it had been taken for you. Send stays disabled until two are picked
   * (see canSend); a reopened conversation restores its stored lineup.
   */
  const members = council.lineups[councilKind];
  /**
   * ⚠️ AN IMAGE COUNCIL HAS NO JUDGE, AND MUST NOT FALL BACK TO ONE.
   *
   * resolveJudge() treats an unknown preference as "this reader opted in,
   * give them the best available" and lands on `eligible[0]`. On an image
   * council that list is image models, so a leftover text judge choice
   * would appoint a DRAWING model as the judge and post it a prompt it
   * cannot answer. The reader's own eye is the verdict here — see
   * isCouncilImageEligible.
   */
  const judge = useMemo(() => {
    if (isImageCouncil) return null;
    const resolved = resolveJudge(eligible, judgeChoice);
    // Compare members and the judge are mutually exclusive — never
    // keep a resolved judge that is already answering in the lineup.
    if (resolved && members.includes(resolved)) return null;
    return resolved;
  }, [isImageCouncil, eligible, judgeChoice, members]);

  const changeCouncilKind = useCallback((kind) => {
    setCouncil((current) => (current.kind === kind ? current : { ...current, kind }));
  }, []);
  const [input, setInput] = useState("");
  /** Maximised composer — the same behaviour chat has (composer-shell.jsx). */
  const [expanded, setExpanded] = useState(false);
  /**
   * Voice input. Each finished phrase is APPENDED, never substituted:
   * dictation is additive here, the way it is in chat, so speaking after
   * typing extends the question instead of replacing it. The words still
   * being spoken show live after the question (`interim`, not kept until
   * final); the box is read-only meanwhile, and Stop only stops: the text
   * stays for the user to edit and send. Same as Quick and Agentic Chat.
   */
  const [interim, setInterim] = useState("");
  const dictation = useDictation(
    useCallback((text) => setInput((current) => appendSpoken(current, text)), []),
    { onInterim: setInterim },
  );
  const shownInput = interim ? appendSpoken(input, interim) : input;
  const wasRecording = useRef(false);
  useEffect(() => {
    if (wasRecording.current && !dictation.recording) {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange?.(el.value.length, el.value.length);
    }
    wasRecording.current = dictation.recording;
  }, [dictation.recording]);
  const [notice, setNotice] = useState(null);

  /**
   * ⚠️ THE NOTICE HAS TO GO WHEN THE REASON DOES. "Pick at least 2
   * models." was set by send() and then simply stayed: you could choose
   * a second model, watch the pills and the counter update, and still be
   * told to pick two. Clearing it here — where the lineup actually
   * changes — keeps the message tied to the state it describes, without
   * deriving it or reaching for an effect.
   */
  const changeMembers = useCallback((ids) => {
    /* An allowed pick answers the lock notice, so it comes down. */
    clearModelLockAlert();
    setCouncil((current) => ({ ...current, lineups: { ...current.lineups, [current.kind]: ids } }));
    if (ids.length >= COUNCIL_MIN_MEMBERS) setNotice(null);
    // Drop the judge if that model just joined Compare.
    setJudgeChoice((current) =>
      current && current !== NO_JUDGE && ids.includes(current) ? NO_JUDGE : current,
    );
  }, []);

  const changeJudge = useCallback(
    (id) => {
      clearModelLockAlert();
      if (id && id !== NO_JUDGE && members.includes(id)) return;
      setJudgeChoice(id);
    },
    [members],
  );

  const [loading, setLoading] = useState(Boolean(conversationId));
  const [showJump, setShowJump] = useState(false);

  const turnsRef = useRef(turns);
  const activeIdRef = useRef(activeId);
  /** One controller per stream of the CURRENT turn: {members: Map, judge}. */
  const controllersRef = useRef({ members: new Map(), judge: null });
  /** What the current turn was asked with, so a card can be re-run alone. */
  const runCtxRef = useRef(null);
  const scrollRef = useRef(null);
  /**
   * Whether the reader is at the bottom. Streaming only follows the
   * newest text while this is true — scrolling up to re-read a card
   * unpins, and the page stays where the reader put it until they come
   * back down (or press the arrow).
   */
  const pinnedRef = useRef(true);
  const inputRef = useRef(null);
  // A full box does not follow words written into it: keep the newest in view while dictating, unless the user scrolls up.
  useFollowBottom(inputRef, { running: dictation.recording, text: shownInput });
  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  const allowed = signedIn && planStatus !== "loading" && canUseCouncil(displayPlan);

  /**
   * Where the composer sits — ⚠️ AND NOT A FUNCTION OF THE GATE.
   *
   * It used to dock whenever `!allowed`, and on the FIRST PAINT that is
   * always true: the token is read from a cookie in the browser and the
   * plan has not answered yet. So every load drew the composer at the
   * bottom and then moved it to the centre once the plan resolved — the
   * flicker in reff/input-flicker.mov.
   *
   * `loading && activeId` covers the mirror case: opening a saved
   * conversation docks straight away, so the composer does not jump DOWN
   * when its turns arrive a moment later.
   */
  const dockComposer = turns.length > 0 || (loading && Boolean(activeId));
  const lastTurn = turns[turns.length - 1] || null;
  // Derived from the data, not tracked: a turn is running while any of
  // its streams is — which is also exactly when the cards show ■.
  const running = Boolean(lastTurn && (lastTurn.members.some(isLive) || isLive(lastTurn.judge)));

  /* ---------------- the price card (image comparisons) ---------------- */

  /**
   * ⚠️ AN IMAGE COMPARISON ASKS BEFORE IT DRAWS (user, 2026-12-12) — the
   * same card, the same gateway price and the same "don't ask again"
   * limit as Quick Chat (components/chat/media-cost-card.jsx), priced as
   * the TOTAL of every model in the lineup. Text comparisons are not
   * asked: they keep the worst-case check in send() alone.
   *
   * Saved for this tab per comparison ("compare:<id>", or "compare:new"),
   * so a refresh brings it back; Generate is the only thing that runs it.
   *
   * `heldCardRef`: the lineup an open (or being-priced) card was raised
   * for, and the conversation it belongs to. The reader changing the
   * lineup ends the card; a conversation re-read under it (the account
   * arriving after the first read) must not, so openConversation keeps
   * the held lineup for that conversation.
   */
  const catalogStatus = useCatalogStatus();
  const heldCardRef = useRef(null);
  const compareCost = useMediaCostGate({
    signedIn,
    place: () => `compare:${activeIdRef.current || "new"}`,
    placeKey: activeId,
    restoreReady: signedIn && allowed && catalogStatus === "ready" && !loading && !running,
    rebuild: (saved) => rebuildImageCompare(saved),
  });
  const { reset: endCompareCost, hide: hideCompareCost } = compareCost;
  const lineupNow = lineupKey(councilKind, members);
  useEffect(() => {
    const held = heldCardRef.current;
    if (held && held.key !== lineupNow) {
      heldCardRef.current = null;
      endCompareCost();
    }
  }, [lineupNow, endCompareCost]);
  /* Another conversation: the card belongs to the one being left and comes back with it. */
  const cardShownFor = useRef(activeId);
  useEffect(() => {
    if (cardShownFor.current === activeId) return;
    cardShownFor.current = activeId;
    heldCardRef.current = null;
    hideCompareCost();
  }, [activeId, hideCompareCost]);
  useEffect(() => {
    if (!compareCost.showing && !compareCost.checking) heldCardRef.current = null;
  }, [compareCost.showing, compareCost.checking]);

  /* ---------------- streams ---------------- */

  /**
   * Stop this conversation's run — the "Stop All" / "Cancel" buttons.
   *
   * ⚠️ READER-DRIVEN ONLY. It used to be called from an unmount cleanup
   * and from openConversation as well, which is what killed answers on
   * navigation; both of those are gone. The controllers live in
   * lib/council/run-registry.js now, because a ref dies with the
   * component and the run must not.
   */
  const abortAll = useCallback(() => {
    stopRun(activeIdRef.current || UNSAVED_KEY);
  }, []);

  const patchTurn = useCallback((turnId, fn) => {
    setTurns((all) => all.map((t) => (t.id === turnId ? fn(t) : t)));
  }, []);
  const patchMember = useCallback(
    (turnId) => (memberId, patch) =>
      patchTurn(turnId, (t) => ({
        ...t,
        members: t.members.map((m) => (m.id === memberId ? { ...m, ...patch } : m)),
      })),
    [patchTurn],
  );
  const patchJudge = useCallback(
    (turnId) => (patch) => patchTurn(turnId, (t) => ({ ...t, judge: { ...t.judge, ...patch } })),
    [patchTurn],
  );

  /* ---------------- open / restore ---------------- */

  const openConversation = useCallback(
    async (id) => {
      /* ⚠️ NO abortAll() HERE EITHER. Opening another council used to
         stop the one being left, so a reader who glanced at an older
         conversation lost the answer they were waiting for. Runs are
         keyed by conversation now, so leaving one simply stops showing
         it. */
      runCtxRef.current = null;
      setNotice(null);
      // Id and turns change in the SAME batch. Leaving the old turns in
      // place while the new ones load would let the debounced persist
      // below write conversation A's turns under conversation B's id.
      setActiveId(id || null);
      setTurns([]);
      if (!id) {
        setLoading(false);
        return;
      }
      setLoading(true);
      const stored = await repo.get(id);
      // Opened something else while this was loading — drop the result.
      if (activeIdRef.current !== id) return;
      const restored = stored ? storedToTurns(stored.messages) : [];
      /**
       * ⚠️ A RUN STILL IN FLIGHT WINS OVER THE SAVED COPY. The adopt effect
       * below takes the registry's live turns at once, but this load
       * resolves AFTER it — and the saved copy is the snapshot flushed when
       * the reader left, with every member still empty. Restored, those
       * read "This model didn't return an answer." until the next token
       * re-adopted the live run: for a slow first token or an image member,
       * the whole wait (measured 2026-12-11, returning mid-run).
       */
      setTurns(getRun(id)?.turns || restored);
      const lineup = getConversationCouncil(id);
      const last = restored[restored.length - 1];

      /**
       * ⚠️ THE KIND HAS TO COME BACK TOO, OR AN IMAGE COUNCIL CANNOT BE
       * CONTINUED. Only the picker's toggle used to set it, so a
       * reopened image council sat at "chat": `eligible` became the TEXT
       * catalogue, the restored members were not in it, the picker drew
       * them as bare model ids with no label, and send() filtered the
       * lineup down to nothing and refused with "Pick at least 2
       * models" — with the toggle, the actual cause, showing "Text".
       *
       * Read off the stored members rather than the catalogue: `kind`
       * rides along in storage (see turnsToStored), so this is right
       * even before the catalogue has loaded.
       */
      const restoredKind = last?.members?.length
        ? last.members.every((m) => m.kind === "image")
          ? "image"
          : "chat"
        : null;
      const memberIds = lineup?.members?.length
        ? lineup.members
        : last
          ? last.members.map((m) => m.id)
          : null;
      setCouncil((current) => {
        /* A price card is open for THIS conversation: its lineup stays. */
        if (heldCardRef.current?.conversation === id) return current;
        const kind = restoredKind || current.kind;
        return {
          kind,
          lineups: memberIds?.length ? { ...current.lineups, [kind]: memberIds } : current.lineups,
        };
      });
      // A stored NO_JUDGE stays "none"; a conversation from before the
      // judge was optional carries its judge on the last turn. A judge
      // that is also a member (older dual-role saves) is cleared.
      const judgeId = lineup?.judge || last?.judge?.model || null;
      if (judgeId) {
        setJudgeChoice(
          judgeId !== NO_JUDGE && memberIds?.includes(judgeId) ? NO_JUDGE : judgeId,
        );
      }
      setLoading(false);
    },
    [repo],
  );

  // The route we landed on, and later account changes (the scope the
  // repository reads under is only known once /users/me answers).
  /* eslint-disable react-hooks/set-state-in-effect -- loads external state, as ChatScreen does */
  useEffect(() => {
    openConversation(conversationId || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- conversationId/userId are the triggers
  }, [conversationId, userId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Browser back/forward: switches are URL-only, so Next does not re-render.
  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      const rest = path.startsWith(`${COUNCIL_PATH}/`) ? path.slice(COUNCIL_PATH.length + 1) : "";
      const id = rest.split("/")[0];
      openConversation(id ? decodeURIComponent(id) : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [openConversation]);

  const showUrl = (id, { replace = false } = {}) => {
    // A new comparison reads /compare-mode (user, 2026-12-18); a saved one /compare/<id>.
    const path = id ? `${COUNCIL_PATH}/${encodeURIComponent(id)}` : COMPARE_ALIAS;
    if (window.location.pathname === path) return;
    if (replace) window.history.replaceState(null, "", path);
    else window.history.pushState(null, "", path);
  };

  /* ---------------- persistence ---------------- */

  const persist = useCallback(
    async (id, snapshot) => {
      if (!id || !snapshot.length) return;
      try {
        await repo.saveMessages(id, turnsToStored(snapshot));
      } catch {
        /* best-effort, like the chat thread */
      }
    },
    [repo],
  );

  // Debounced so a stream does not write on every token.
  useEffect(() => {
    if (!activeId || !turns.length) return undefined;
    const timer = setTimeout(() => persist(activeId, turns), PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [activeId, turns, persist]);

  /**
   * Flush whatever the debounce still holds when the screen goes away.
   *
   * ⚠️ THIS USED TO CALL abortAll() FIRST, AND THAT WAS THE BUG. Leaving
   * /compare killed every member and judge stream mid-answer, so the
   * cards came back reading "No image from this model" — which looks
   * exactly like a model that returned nothing. Runs belong to
   * lib/council/run-registry.js now and are not tied to this component's
   * lifetime; the only thing that still has to happen here is the save.
   *
   * ⚠️ DO NOT ADD AN ABORT BACK. If a run needs stopping, that is the ■
   * button (stopMember / stopJudge), not a cleanup function.
   */
  useEffect(
    () => () => {
      persist(activeIdRef.current, turnsRef.current);
    },
    [persist],
  );

  /**
   * Adopt whatever the registry is holding for this conversation.
   *
   * This is what makes a backgrounded answer come back: on mount, on a
   * conversation switch, and on every token while the screen is open,
   * the live turns replace local state. `loading` is cleared because a
   * run in flight means the conversation is already open and streaming.
   */
  useEffect(() => {
    if (!activeId) return undefined;
    const adopt = () => {
      const run = getRun(activeId);
      if (!run?.turns) return;
      setTurns(run.turns);
      setLoading(false);
    };
    adopt();
    return subscribeRun(activeId, adopt);
  }, [activeId]);

  /* ---------------- scrolling ---------------- */

  /**
   * While this is in the future, the follow below leaves the scroller
   * alone — see the effect for why.
   */
  const smoothUntilRef = useRef(0);

  const scrollToBottom = useCallback((behavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    const wanted =
      behavior === "smooth" &&
      typeof window !== "undefined" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "smooth"
        : "auto";
    // Generous against a ~300ms animation; the follow resumes after it.
    if (wanted === "smooth") smoothUntilRef.current = Date.now() + 500;
    el.scrollTo({ top: el.scrollHeight, behavior: wanted });
    pinnedRef.current = true;
    setShowJump(false);
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const pinned = distance < PIN_THRESHOLD_PX;
    pinnedRef.current = pinned;
    setShowJump(!pinned && turns.length > 0);
  };

  // Follow the stream only while pinned; a reader who scrolled up is
  // reading, and yanking them back down every token was the bug.
  useEffect(() => {
    if (!running || !pinnedRef.current) return;
    /*
      ⚠️ NOT OVER AN ANIMATION IN FLIGHT. Sending pins immediately, and
      the turn it just appended lands here in the very next frame — so
      this assignment used to overwrite the smooth scroll before it had
      moved: measured 3 sampled positions, a jump. Skipping for the
      length of the animation lets it play; the follow picks the stream
      back up the moment it is over.

      Skipping rather than re-issuing a smooth scroll: `turns` changes on
      every chunk, and a fresh animation many times a second stutters.
    */
    if (Date.now() < smoothUntilRef.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, running]);

  /* ---------------- after a run ---------------- */

  // The turn just cost money; re-read the budget once the gateway has
  // written it. And feed the ONE context answer to the memory
  // extractor — never the N cards.
  const afterRun = useCallback(() => {
    setTimeout(() => refreshUsage(), SPEND_SETTLE_MS);
    try {
      extractAfterRun({
        messages: turnsRef.current.flatMap((t) => [
          { role: "user", content: t.question },
          { role: "assistant", content: contextTextOf(t) },
        ]),
        conversationId: activeIdRef.current || undefined,
      });
    } catch {
      /* non-fatal */
    }
    if (activeIdRef.current) refresh();
  }, [refresh]);

  /* ---------------- send ---------------- */

  const notEnoughCredits = (required, shortfall) =>
    t("screen.notEnoughCredits", {
      defaultValue:
        "This comparison could use up to {{required}}, which is {{shortfall}} more than you have left. " +
        "Remove a model or add credits to continue.",
      required: formatCreditAmount(required),
      shortfall: formatCreditAmount(shortfall),
    });

  /**
   * A saved image-comparison card, made runnable again after a refresh:
   * its lineup goes back into the picker and Generate runs exactly what
   * it priced. `null` drops it — a model left the list or this plan, or
   * there is no question to ask.
   */
  const rebuildImageCompare = (saved) => {
    const ids = Array.isArray(saved?.items) ? saved.items.map((item) => item?.model?.id) : [];
    const question = typeof saved?.prompt === "string" ? saved.prompt.trim() : "";
    if (!question || ids.length < COUNCIL_MIN_MEMBERS || ids.some((id) => typeof id !== "string")) return null;
    const usable = new Set(eligibleForPrivacy(councilEligibleImageModels(catalog, displayPlan), privacy).map((m) => m.id));
    if (!ids.every((id) => usable.has(id))) return null;
    heldCardRef.current = { key: lineupKey("image", ids), conversation: activeIdRef.current || null };
    setCouncil((current) => ({ kind: "image", lineups: { ...current.lineups, image: ids } }));
    return {
      models: ids.map((id) => modelsById.get(id)),
      send: () => void commitTurn({ question, lineup: ids, judgeId: null }),
      refuse: ({ credits, remaining }) => setNotice(notEnoughCredits(credits, Math.max(0, credits - remaining))),
    };
  };

  const send = async () => {
    const question = input.trim();
    if (!question || running || compareCost.checking) return;
    if (!signedIn) {
      requireSignIn(question);
      return;
    }
    if (!allowed) return;
    /**
     * This conversation is past the chat memory limit.
     *
     * ⚠️ ENFORCED HERE AS WELL AS ON THE BUTTON, because Enter calls
     * this directly (onKeyDown below) and never consults a disabled
     * control. Same division as Classic Chat's: `canSend` SHOWS the
     * refusal, this IS it.
     */
    if (contextLimited) return;

    const lineup = members.filter((id) => eligibleIds.has(id));
    if (lineup.length < COUNCIL_MIN_MEMBERS) {
      setNotice(t("picker.needsMore", "Select at least {{n}} models to continue.", { n: COUNCIL_MIN_MEMBERS }));
      return;
    }
    /**
     * ⚠️ THE GATEWAY CANNOT REFUSE A TURN IT CANNOT SEE, so the only
     * place this can be checked is here, where all N members are known.
     *
     * LiteLLM admits a call while `spend < max_budget` — it does not ask
     * whether the call it is admitting will cross the line. Council
     * makes that worse by firing members in PARALLEL: every one of them
     * checks the same balance at the same instant, every one sees room,
     * and every one is admitted. The overshoot is a whole turn, not one
     * call (see lib/council/cost.js for the measured figures).
     *
     * TEXT AND IMAGE councils both: a text answer is priced at its
     * worst case (prompt + the full output cap), and a member with no
     * published price at a deliberately high stand-in, never $0. The
     * judge is counted too.
     *
     * An unknown balance is NOT let through blindly: the server is asked
     * once. Its answer decides — no ceiling configured lets the turn run;
     * a failed ask refuses it with a retry notice.
     *
     * ⚠️ ADVISORY ONLY. This runs in the browser; a direct request to
     * /api/chat skips it. A server-side reservation of the whole turn is
     * still needed to make the ceiling hold.
     *
     * Checked BEFORE the input is cleared and before a conversation row
     * is created, so a refused turn leaves nothing behind.
     */
    if (checkingCostRef.current) return;
    {
      const judgeForCost = judge ? modelsById.get(judge) || { id: judge } : null;
      const priced = lineup.map((mid) => modelsById.get(mid) || { id: mid });
      const estimate = estimateCouncilCost(priced, {
        kind: isImageCouncil ? "image" : "chat",
        inputTokens:
          estimateTokens(question) +
          turnsRef.current.reduce(
            (sum, turn) => sum + estimateTokens(turn.question) + estimateTokens(contextTextOf(turn)),
            0,
          ),
        judge: judgeForCost,
      });
      checkingCostRef.current = true;
      let balance;
      try {
        balance = await resolveRemaining({ usage, status: usageStatus }, getUsage);
      } finally {
        checkingCostRef.current = false;
      }
      if (balance.state === "failed") {
        setNotice("We couldn\u2019t check your balance just now. Try again in a moment.");
        return;
      }
      // Share the answer, so the sidebar and the next send need not ask again.
      if (balance.usage && !usage) usageStore.put(balance.usage);
      if (balance.state === "known") {
        const rate = balance.usage?.creditsPerUsd ?? knownCreditsRate();
        const { verdict, required, shortfall } = checkCouncilAffordable(estimate, balance.remaining, rate);
        if (verdict === "insufficient") {
          setNotice(notEnoughCredits(required, shortfall));
          return;
        }
      }
    }

    // Opt-in: null means the council answers without a judge.
    const judgeId = judge;

    /**
     * ⚠️ AN IMAGE COMPARISON STOPS HERE UNTIL GENERATE (user, 2026-12-12).
     * The gateway prices every model in the lineup (the ↑ spins) and the
     * card opens with the total — or, under the "don't ask again" limit,
     * the comparison runs at once; short of credits, the same notice as
     * above. Nothing is sent, the question stays in the box and no
     * conversation is created until Generate, which runs commitTurn —
     * the very send a text comparison goes straight to. An image council
     * has no judge, so there is none to price.
     */
    if (isImageCouncil) {
      const asked = lineup.map((mid) => modelsById.get(mid) || { id: mid, label: mid });
      heldCardRef.current = { key: lineupKey(councilKind, members), conversation: activeIdRef.current || null };
      compareCost.gate({
        items: asked.map((m) => ({ request: compareImageRequest(m.id), model: m })),
        prompt: question,
        send: () => void commitTurn({ question, lineup, judgeId: null }),
        refuse: ({ credits, remaining }) => setNotice(notEnoughCredits(credits, Math.max(0, credits - remaining))),
        persist: {},
      });
      return;
    }
    await commitTurn({ question, lineup, judgeId });
  };

  /** Start the turn: clear the box, create the conversation if new, and hand the run over. */
  const commitTurn = async ({ question, lineup, judgeId }) => {
    setInput("");
    setNotice(null);
    setExpanded(false);

    // A draft has no id until its first send (see the chat runtime).
    let id = activeIdRef.current;
    if (!id) {
      try {
        const created = await repo.create({ title: question, model: lineup[0] });
        id = created.id;
        setActiveId(id);
        activeIdRef.current = id;
        showUrl(id);
      } catch (err) {
        console.error("[council] Failed to create conversation:", err);
      }
    }
    if (id) setConversationCouncil(id, { members: lineup, judge: judgeId || NO_JUDGE });

    const lineupModels = lineup.map((mid) => modelsById.get(mid) || { id: mid, label: mid });
    const judgeModel = judgeId ? modelsById.get(judgeId) || { id: judgeId, label: judgeId } : null;
    const turnId = newTurnId();
    const priorTurns = turnsRef.current;
    // `kind` rides along: runMember needs it to tell an image column
    // (judged on the picture it emits) from a text one (judged on prose).
    const memberList = lineupModels.map((m) => ({
      id: m.id,
      label: m.label || m.id,
      kind: m.kind || "chat",
      /*
        Whether a follow-up may hand this model the picture the reader
        chose. An image model answers through image-to-image; a chat
        model answers through vision.

        ⚠️ READ FROM THE CATALOGUE, WHICH IS NOT ALWAYS RIGHT. This
        gateway publishes null capabilities for models that demonstrably
        have them, so a false here can cost a model a picture it could
        have used. That is the safer way round — the alternative sends
        images to models that cannot read them and fails the turn.
      */
      acceptsImage: acceptsImageInput(m) || Boolean(m.vision),
    }));
    const judgeRef = judgeModel
      ? { model: judgeModel.id, label: judgeModel.label || judgeModel.id }
      : null;

    /**
     * ⚠️ BUILT ONCE AND HELD, NOT READ BACK OUT OF `turnsRef` LATER.
     * This exact object is handed to the registry further down. It used
     * to be recovered there with `turnsRef.current.find(...)` after an
     * `await` — but turnsRef is populated by an effect
     * (`useEffect(() => { turnsRef.current = turns }, [turns])`), so it
     * is only correct once React has COMMITTED this update.
     *
     * When the await resolved before that commit — a race, so it
     * happened some of the time and not others — the find returned
     * UNDEFINED and the run was registered carrying only the prior
     * turns. The adopt effect then replaced local state with the
     * registry's copy and, because an empty array is truthy, sailed
     * past its `if (!run?.turns) return` guard and wiped the pending
     * turn off the screen.
     *
     * Measured: the input cleared, no card appeared, no notice was
     * shown — and BOTH member requests still went out, because the
     * registry runs `memberList` and never looks at `turns`. A prompt
     * vanished into nothing that had already been paid for.
     *
     * Holding the object makes the handover independent of when React
     * commits, which is the defect itself rather than its timing.
     */
    const pendingTurn = {
      id: turnId,
      question,
      members: memberList.map((m) => ({
        ...m,
        text: "",
        status: "pending",
        error: null,
        durationMs: null,
        sources: [],
        files: [],
        progress: null,
      })),
      judge: judgeRef ? { ...judgeRef, text: "", status: "pending", error: null } : null,
      chosen: null,
    };
    setTurns((all) => [...all, pendingTurn]);
    if (id) refresh();
    // A new question always starts at the bottom, where its cards are.
    requestAnimationFrame(() => scrollToBottom("smooth"));

    const { facts: memories, fileChunks, summaries: conversationSummaries } = await memoriesForCouncil(
      question,
      lineupModels,
    );

    runCtxRef.current = {
      turnId,
      question,
      priorTurns,
      judge: judgeRef,
      memories,
      conversationSummaries,
      fileChunks,
      apiKey: userApiKey?.apiKey || undefined,
      conversationId: id || undefined,
      planId: displayPlan,
    };

    /**
     * ⚠️ HANDED OVER, NOT AWAITED. This used to `await runCouncilTurn`
     * here, with the controllers in a ref and every token landing in
     * `setTurns` — so the answer existed only for as long as this
     * component did. The registry owns the controllers, the accumulated
     * turns and the save; this screen is now just the thing watching,
     * and the adopt effect above puts the result back on screen whether
     * or not anyone stayed to look.
     *
     * The pending turn is passed WITH its prior turns because the
     * registry persists the whole conversation when the run settles,
     * and a lone turn would overwrite the history it belongs to.
     */
    startRun(id || UNSAVED_KEY, {
      turns: [...priorTurns, pendingTurn],
      ctx: runCtxRef.current,
      members: memberList,
      judge: judgeRef,
      onSettled: afterRun,
    });

    inputRef.current?.focus();
  };

  /**
   * What re-running a card needs, for the LAST turn on screen.
   *
   * ⚠️ DERIVED FROM THE TURN, NOT ONLY FROM runCtxRef. That ref is set
   * by send(), so it is null for every conversation restored from
   * history — and the cards still offer ↻ there (canAct is "is this the
   * last turn", see council-turn.jsx). Reading only the ref made those
   * buttons render, stay enabled, and do nothing at all.
   *
   * The live ref still wins when it describes this turn: it carries the
   * memories the turn was actually asked with, which storage does not
   * keep. A restored turn re-runs without them rather than inventing
   * them — memory injection is all-or-nothing per council, and a
   * silently different context would make the new answer incomparable.
   */
  const contextForTurn = useCallback(
    (turn) => {
      if (!turn) return null;
      const live = runCtxRef.current;
      if (live?.turnId === turn.id) return live;
      const index = turnsRef.current.findIndex((t) => t.id === turn.id);
      if (index < 0) return null;
      return {
        turnId: turn.id,
        question: turn.question,
        priorTurns: turnsRef.current.slice(0, index),
        judge: turn.judge ? { model: turn.judge.model, label: turn.judge.label } : null,
        memories: [],
        conversationSummaries: [],
        fileChunks: [],
        apiKey: userApiKey?.apiKey || undefined,
        conversationId: activeIdRef.current || undefined,
        planId: displayPlan,
      };
    },
    [userApiKey, displayPlan],
  );

  /** Re-judge a turn over whatever its cards hold now (no-op without a judge). */
  const rejudge = async (turnArg) => {
    const turn = turnArg || turnsRef.current[turnsRef.current.length - 1] || null;
    const ctx = contextForTurn(turn);
    if (!ctx || !turn || !ctx.judge) return;
    controllersRef.current.judge?.abort();
    const controller = new AbortController();
    controllersRef.current.judge = controller;
    await runJudge({
      question: ctx.question,
      priorTurns: ctx.priorTurns,
      members: turn.members,
      judge: ctx.judge,
      apiKey: ctx.apiKey,
      conversationId: ctx.conversationId,
      signal: controller.signal,
      onJudge: patchJudge(turn.id),
    });
  };

  /** ↻ on one card: re-run that model alone, then re-judge. */
  const rerunMember = async (memberId) => {
    const turn = turnsRef.current[turnsRef.current.length - 1] || null;
    const ctx = contextForTurn(turn);
    const member = turn?.members.find((m) => m.id === memberId);
    if (!ctx || !member || isLive(member)) return;
    const controller = new AbortController();
    controllersRef.current.members.set(memberId, controller);
    // The old answer is gone; a choice that pointed at it goes with it.
    patchTurn(turn.id, (t) => ({ ...t, chosen: t.chosen === memberId ? null : t.chosen }));
    await runMember({
      question: ctx.question,
      priorTurns: ctx.priorTurns,
      // `kind` must ride along here too — without it a re-run image
      // column comes back as a text member and renders only its caption.
      member: { id: member.id, label: member.label, kind: member.kind || "chat" },
      apiKey: ctx.apiKey,
      conversationId: ctx.conversationId,
      planId: ctx.planId,
      memories: ctx.memories,
      conversationSummaries: ctx.conversationSummaries,
      fileChunks: ctx.fileChunks,
      signal: controller.signal,
      onMember: patchMember(turn.id),
    });
    await rejudge(turn);
    afterRun();
  };

  const rerunJudge = async () => {
    const turn = turnsRef.current[turnsRef.current.length - 1] || null;
    if (!turn || isLive(turn.judge)) return;
    await rejudge(turn);
    afterRun();
  };

  /**
   * Edit the latest question (user, 2026-12-17): the turn takes the new
   * words, every column is cleared and run again, then the judge — a ↻ on
   * every card at once, with the question changed. Same lineup, same
   * judge; nothing else in the conversation moves.
   *
   * ⚠️ LIKE ↻, NOT LIKE A NEW SEND: no price card for an image lineup
   * (rerunMember has none either), and the runs belong to this screen.
   */
  const editQuestion = async (text) => {
    const question = String(text || "").trim();
    const turn = turnsRef.current[turnsRef.current.length - 1] || null;
    if (!turn || !question || question === turn.question) return;
    if (turn.members.some(isLive) || isLive(turn.judge)) return;
    /* The live context, when it describes this turn, carries the old words. */
    const live = runCtxRef.current;
    if (live?.turnId === turn.id) runCtxRef.current = { ...live, question };
    const edited = {
      ...turn,
      question,
      chosen: null,
      members: turn.members.map((m) => ({
        ...m,
        text: "",
        status: "pending",
        error: null,
        errorCode: null,
        durationMs: null,
        sources: [],
        files: [],
        progress: null,
      })),
      judge: turn.judge ? { ...turn.judge, text: "", status: "pending", error: null } : null,
    };
    patchTurn(turn.id, () => edited);
    const ctx = contextForTurn(edited);
    if (!ctx) return;
    await Promise.all(
      edited.members.map((member) => {
        const controller = new AbortController();
        controllersRef.current.members.set(member.id, controller);
        return runMember({
          question,
          priorTurns: ctx.priorTurns,
          member: { id: member.id, label: member.label, kind: member.kind || "chat" },
          apiKey: ctx.apiKey,
          conversationId: ctx.conversationId,
          planId: ctx.planId,
          memories: ctx.memories,
          conversationSummaries: ctx.conversationSummaries,
          fileChunks: ctx.fileChunks,
          signal: controller.signal,
          onMember: patchMember(turn.id),
        });
      }),
    );
    /* The turn as it is NOW: the captured one still holds empty columns. */
    await rejudge(turnsRef.current.find((t) => t.id === turn.id) || edited);
    afterRun();
  };

  /* Per-card ■. Same reasoning as abortAll: the controller is in the
     registry, keyed by conversation, not in a ref that unmounts. */
  const stopMember = (memberId) =>
    stopMemberRun(activeIdRef.current || UNSAVED_KEY, memberId);
  const stopJudge = () => stopJudgeRun(activeIdRef.current || UNSAVED_KEY);

  /* ---------------- sidebar handlers ---------------- */

  const handleSelect = (id) => {
    if (activeIdRef.current === id) return;
    openConversation(id);
    showUrl(id);
  };
  const handleNew = () => {
    openConversation(null);
    showUrl(null);
  };
  const handleDelete = async (id) => {
    /* ⚠️ THE ONE PLACE A RUN IS STOPPED WITHOUT THE READER PRESSING ■.
       Its conversation is being removed, so there is nothing left for
       the answer to be saved into — letting it finish would mean a
       stream writing to a deleted row. */
    clearRun(id);
    try {
      await repo.remove(id);
    } catch (err) {
      console.error("[council] Failed to delete conversation:", err);
      return;
    }
    clearConversationCouncil(id);
    clearConversationAgent(id);
    await refresh();
    if (id === activeIdRef.current) {
      openConversation(null);
      showUrl(null, { replace: true });
    }
  };
  const handleRename = async (id, title) => {
    try {
      await repo.rename(id, title);
      await refresh();
    } catch (err) {
      console.error("[council] Failed to rename conversation:", err);
    }
  };

  /* Expanded is for long questions, so plain Enter is a newline there
     and Ctrl/Cmd+Enter sends, as its placeholder says. */
  const onKeyDown = (e) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    // Mobile: Enter is a new line; the Send button sends (lib/ui/enter-sends.js).
    const sends = expanded ? e.ctrlKey || e.metaKey : !e.shiftKey && !enterInsertsNewline();
    if (!sends) return;
    e.preventDefault();
    send();
  };

  const canSend =
    allowed &&
    !running &&
    !contextLimited &&
    input.trim().length > 0 &&
    members.length >= COUNCIL_MIN_MEMBERS;
  /** Catalogue entries for the pills under the composer. */
  const lineupModels = members.map((id) => modelsById.get(id)).filter(Boolean);
  const judgeModel = judge ? modelsById.get(judge) || { id: judge, label: judge } : null;

  /**
   * The composer, its lineup pills and the billing line.
   *
   * ⚠️ ONE DEFINITION, TWO POSITIONS. An empty council centres this
   * with the hero, the way New Chat does; once a turn exists it docks
   * at the bottom under the scrolling columns. Writing it twice would
   * be eighty lines that have to be kept identical by hand.
   */
  const composerBlock = (
    <div className="mx-auto w-full max-w-4xl px-4 pb-3 pt-2">
            {notice ? <p className="mb-2 text-sm text-danger">{notice}</p> : null}
            {/*
              ⚠️ THE SAME BOX THE CHAT COMPOSER USES (composer-shell.jsx):
              background, focus ring, maximise, backdrop and Esc. Council
              had a plainer div with a different background token, so two
              inputs that do the same job looked like different products.
            */}
            {/* A premium model picked without the plan for it. Same
                card, same slot as Classic Chat's. */}
            {/* Upgrade goes to the plans page (/subscription?from=here). */}
            <ModelLockNotice onUpgrade={() => openSubscriptionPage()} />
            {/* ⚠️ THE SAME CARD CHAT DRAWS, AND ITS OWN HANDLER. Compare
                keeps its conversations in a different repository and
                `handleNew` below is what starts one here — the seam the
                chat thread uses would start a CHAT, navigating the
                reader off this surface. */}
            <ContextLimitNotice limited={contextLimited} onNewChat={handleNew} />
            {/* Council burns credits several models at a time, so the
                low-balance warning matters more here than in chat —
                and a Free reader cannot run it at all, so they get the
                upgrade ask instead. The lock gate in the body says the
                same thing at length; this is the one-line version
                beside the control it refuses. */}
            {/* A signed-in reader whose plan doesn't include Compare: the
                composer below is disabled, so this says why and where to
                go. Keyed on the same `allowed` that disables it, so the
                two can't disagree. The server still refuses the run. */}
            {/* Signed out too (user, 2026-12-23): a guest sees the same card a
                Free reader does, not a sign-in lock; /subscription has Sign up. */}
            {(!signedIn || planStatus === "ready") && !allowed ? (
              <InfoNotice
                tone="info"
                data-compare-upgrade
                action={
                  <Link
                    href={SUBSCRIPTION_PATH}
                    className="shrink-0 rounded-full bg-accent px-4 py-1.5 text-[13px] font-semibold text-on-accent transition hover:bg-accent-hover"
                  >
                    {t("screen.viewPlans", "View plans")}
                  </Link>
                }
              >
                {t("screen.planNotice", "Compare is included with the Pro plan and above. Upgrade to compare models.")}
              </InfoNotice>
            ) : (
              <PlanNotice
                requiresPlan
                upgradeMessage={t("screen.planNotice", "Compare is included with the Pro plan and above. Upgrade to compare models.")}
                onUpgrade={() => openSubscriptionPage()}
              />
            )}
            {/* The price card before an image comparison draws — Quick
                Chat's card, in the same place above the input. */}
            {compareCost.card}
            {/* Informational only — the run is still going. */}
            <SlowResponseNotice />
            <ComposerShell expanded={expanded} onExpandedChange={setExpanded}>
            <div className="relative flex w-full flex-col">
              {/* Top-right action, in the same place chat puts it. */}
              <div
                className={`absolute z-10 flex items-center gap-1 ${expanded ? "right-3 top-3" : "right-2.5 top-2.5"}`}
              >
                <ComposerExpandButton
                  expanded={expanded}
                  onToggle={() => setExpanded((v) => !v)}
                />
              </div>

              <div className={expanded ? "px-4 pt-3.5" : "px-3 pt-3"}>
              <textarea
                ref={inputRef}
                value={shownInput}
                readOnly={dictation.recording}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                disabled={!isClient || !allowed || contextLimited}
                placeholder={
                  !allowed
                      ? t("screen.placeholder.needsPro", "Compare requires a Pro plan")
                      : contextLimited
                        ? t("screen.placeholder.contextLimited", "Start a new conversation to continue")
                        : expanded
                        ? t("screen.placeholder.expanded", "Ask Compare Mode a longer question…  (Press Enter for a new line. Press Ctrl+Enter, or ⌘+Enter on Mac, to send.)")
                        : t("screen.placeholder.default", "Ask Compare Mode…")
                }
                /* Kept in step with the placeholder above: this is the
                   same control's accessible name, and letting the two
                   drift means a screen reader announces something the
                   screen does not say. */
                aria-label={t("screen.inputAria", "Ask Compare Mode")}
                className={`ethos-quiet-scroll w-full resize-none bg-transparent py-1 pl-1 pr-20 text-[15px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed ${
                  expanded ? "max-h-[70vh] min-h-[55vh]" : "max-h-40 min-h-[24px]"
                }`}
              />
              </div>

              <div className="mt-2 border-t border-line" />

              {/* While dictating, the frosted recording overlay covers this whole row (shared with chat). */}
              <div className="relative">
              <div
                inert={dictation.recording}
                className={`flex flex-wrap items-center gap-2 py-2 ${expanded ? "px-4" : "px-3"}`}
              >
                {/* The mode this composer is in, with the way out of it. */}
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken py-1 pl-2.5 pr-1 text-sm text-ink">
                  <CompareIcon className="h-4 w-4" />
                  {t("screen.mode", "Compare Mode")}
                  <button
                    type="button"
                    onClick={() => router.push(CLASSIC_CHAT_HREF)}
                    aria-label={t("screen.backToChat", "Back to standard chat")}
                    title={t("screen.backToChat", "Back to standard chat")}
                    className="ml-0.5 grid h-5 w-5 place-items-center rounded-full text-faint transition hover:bg-selected hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>

                {/*
                  ⚠️ THE LINEUP LIVES HERE NOW, not in a bar under the
                  composer. That bar held the kind switch, a chip per
                  member, "Add model" and the judge — five controls in a
                  strip, backed by a plainer model list than the one chat
                  uses. All of it is inside this one popup
                  (./council-model-picker.jsx), and the trigger doubles as
                  the read-out the stacked avatars used to give on the
                  right.
                */}
                {isClient && allowed ? (
                  <CouncilModelPicker
                    eligible={listable}
                    /**
                     * The subset the PLAN covers. Still the refusal —
                     * but a refusal now raises a notice above the
                     * composer instead of doing nothing, via
                     * onBlockedPick below.
                     *
                     * ⚠️ eligibleIds IS NOT WIDENED, AND MUST NOT BE. It
                     * is the same set send() filters the lineup through,
                     * so widening it here to make rows clickable would
                     * let a model this plan cannot call reach a real
                     * run. Clickability comes from `eligible={listable}`
                     * above; this stays the plan's answer.
                     */
                    selectableIds={eligibleIds}
                    onBlockedPick={blockedPick}
                    members={members}
                    judge={judge}
                    isImage={isImageCouncil}
                    disabled={running}
                    onMembersChange={changeMembers}
                    onJudgeChange={changeJudge}
                    onCouncilKindChange={changeCouncilKind}
                  />
                ) : null}

                <span className="flex-1" />

                {/*
                  Absent, not disabled, where the browser has no
                  SpeechRecognition — a mic that cannot listen is worse
                  than no mic. Same rule the chat composer follows.
                */}
                {/* The mic stays in place under the recording overlay (the row is inert meanwhile), so nothing shifts. */}
                {dictation.supported ? (
                    <button
                      type="button"
                      onClick={dictation.start}
                      disabled={!allowed}
                      aria-label={t("screen.voiceInput", "Voice input")}
                      title={t("screen.voiceInput", "Voice input")}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected disabled:opacity-40"
                    >
                      <Mic className="h-4 w-4" />
                    </button>
                ) : null}

                {running ? (
                  <button
                    type="button"
                    onClick={abortAll}
                    aria-label={t("screen.stopAll", "Stop All")}
                    title={t("screen.stopAll", "Stop All")}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition hover:bg-accent-hover"
                  >
                    <Square className="h-4 w-4" />
                  </button>
                ) : compareCost.checking ? (
                  /* The image comparison is being priced; the card opens when it is back. */
                  <button
                    type="button"
                    disabled
                    aria-busy="true"
                    aria-label={t("chat:mediaCost.checking", "Checking the price…")}
                    title={t("chat:mediaCost.checking", "Checking the price…")}
                    data-compare-cost-checking=""
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition disabled:cursor-wait disabled:opacity-60"
                  >
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={send}
                    disabled={!canSend}
                    aria-label={t("screen.send", "Send")}
                    title={t("screen.send", "Send")}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
              {dictation.recording ? (
                <DictationTracker
                  stopLabel={t("screen.stopRecording", "Stop recording")}
                  onStop={dictation.stop}
                  activity={dictation.activity}
                  className={expanded ? "rounded-b-2xl px-4" : "rounded-b-xl px-3"}
                />
              ) : null}
              </div>
            </div>
            </ComposerShell>

            {/*
              The lineup, under the input. It lives here rather than in
              the popup so what the council will ask is readable without
              opening anything — the popup is for changing it.
            */}
            {dockComposer || lineupModels.length || judgeModel ? (
              /*
                ⚠️ THE ROW KEEPS ITS HEIGHT WHILE DOCKED, AND IS NOT GATED
                ON `isClient`. Reopening a saved conversation renders the
                composer before the lineup has been read back, so the pills
                arrived a moment later and pushed it up — measured at
                88% -> 85% of the viewport, a 38px settle on every reload.
                Reserving the height fixed nothing while the row still sat
                behind `isClient`, which is FALSE on the first render by
                design: there was no element to reserve anything.
                `min-h` costs nothing here because a docked conversation
                always has at least COUNCIL_MIN_MEMBERS pills to put in it;
                the centred state, which can legitimately have none,
                reserves nothing.
              */
              <div
                className={`mt-2 flex flex-wrap items-center justify-center gap-1.5 ${
                  dockComposer ? "min-h-[1.875rem]" : ""
                }`}
              >
                {lineupModels.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken py-1 pl-2 pr-1 text-[13px] text-ink"
                  >
                    <ModelIcon model={m} size="h-3.5 w-3.5" />
                    <span className="max-w-[10rem] truncate">{m.label}</span>
                    <button
                      type="button"
                      onClick={() => changeMembers(members.filter((id) => id !== m.id))}
                      disabled={running}
                      aria-label={t("picker.row.remove", "Remove {{model}}", { model: m.label })}
                      title={t("picker.row.remove", "Remove {{model}}", { model: m.label })}
                      className="grid h-5 w-5 place-items-center rounded-full text-faint transition hover:bg-selected hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}

                {/*
                  The judge is a separate eligible text model — not one of
                  the Compare members (see council-model-picker). It gets
                  its own pill so the lineup under the composer is complete.
                */}
                {judgeModel && !members.includes(judgeModel.id) ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 py-1 pl-2 pr-1 text-[13px] text-ink">
                    <Scale className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                    <span className="max-w-[10rem] truncate">{judgeModel.label}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-accent">
                      {t("picker.columns.judge", "Judge")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setJudgeChoice(NO_JUDGE)}
                      disabled={running}
                      aria-label={t("picker.removeJudge", "Remove judge")}
                      title={t("picker.removeJudge", "Remove judge")}
                      className="grid h-5 w-5 place-items-center rounded-full text-faint transition hover:bg-selected hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* <p className="mt-2 text-center text-[11px] text-faint">
              {isImageCouncil
                ? "Billed once per model. Pick the image you like — there is no judge."
                : judge
                  ? "Billed once per model, plus the judge. Follow-ups build on the judge's answer, or the one you choose."
                  : "Billed once per model. Follow-ups build on the answer you choose (or the first one)."}
            </p> */}
    </div>
  );

  return (
    <AppShell
      recentChats={threads}
      activeChatId={activeId}
      onSelectChat={handleSelect}
      onNewChat={handleNew}
      onDeleteChat={handleDelete}
      onRenameChat={handleRename}
    >
      <div className="relative flex h-full min-h-0 flex-col bg-canvas">
        {/*
          ⚠️ ONE FOR THE WHOLE CONVERSATION, the same as chat's thread.
          The pictures live inside individual answer cards and cannot own
          a dialog between them; a council of four that ran six turns
          would otherwise mount twenty-four hidden ones. It pages through
          every image on the page, so the arrows cross cards and turns
          alike.
        */}
        <ChatImageViewer />

        <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-7xl flex-col gap-6 px-4 py-6">
            {/*
              ⚠️ ONE CENTRED COLUMN FOR EVERY PRE-CONVERSATION STATE. The
              sign-in gate, the plan check and the hero were siblings of a
              composer docked at the bottom, so the first paint drew it low
              and then moved it up. They now share the column the composer
              already sits in, and it never moves.
            */}
            {!isClient ? null : !dockComposer ? (
              <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col items-center justify-center gap-8 px-4 py-10">
                {/*
                  ⚠️ THE HEIGHT IS RESERVED, and that is the second half of
                  the flicker fix. Even once the composer stopped starting
                  at the bottom, it still slid a few percent: this slot
                  holds a ONE-LINE "Checking your plan…" while the plan
                  resolves and a three-part hero afterwards, and the column
                  re-centres around whatever is in it. Measured: 49% -> 55%
                  of the viewport. A floor the tallest state fits in means
                  the swap changes the words and nothing else.
                */}
                <div className="flex min-h-[9.5rem] w-full flex-col items-center justify-center text-center">
                  {/* Signed out: the hero, with the upgrade card above the box
                      (user, 2026-12-23), the same page a Free reader gets. */}
                  {signedIn && planStatus === "loading" ? (
              <p className="text-sm text-faint">{t("screen.checkingPlan", "Checking your plan…")}</p>
            ) : signedIn && loading ? (
              <p className="text-sm text-faint">{t("screen.loading", "Loading…")}</p>
                  ) : (
                    <>
                      <CompareIcon className="mx-auto mb-4 h-8 w-8 text-muted" />
                      <h1 className="font-display text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                        {t("screen.hero.title", "Multiple Models. One Verdict.")}
                      </h1>
                      {/* The web-search and citation claim was removed on
                          purpose: the models do not search the web here, so
                          the old line promised something the feature does
                          not do. See the content review, issue 8. */}
                      <p className="mx-auto mt-3 max-w-md text-balance text-[15px] leading-relaxed text-muted">
                        {t("screen.hero.body", "Compare responses from multiple models. A judge model evaluates the results and brings the strongest insights together.")}
                      </p>
                    </>
                  )}
                </div>
                <div className="w-full">{composerBlock}</div>
              </div>
            ) : (
              <div className="flex flex-col gap-8">
                {turns.map((turn, i) => (
                  <CouncilTurn
                    key={turn.id}
                    turn={turn}
                    modelsById={modelsById}
                    isLast={i === turns.length - 1}
                    onStopMember={stopMember}
                    onRerunMember={rerunMember}
                    onStopJudge={stopJudge}
                    onRerunJudge={rerunJudge}
                    onEditQuestion={editQuestion}
                  />
                ))}
                {running ? (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={abortAll}
                      className="rounded-full border border-line px-4 py-1.5 text-sm text-muted transition hover:border-line-strong hover:text-ink"
                    >
                      {t("common:actions.cancel", "Cancel")}
                    </button>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {showJump ? (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            aria-label={t("screen.jumpToLatest", "Jump to latest")}
            title={t("screen.jumpToLatest", "Jump to latest")}
            className="absolute bottom-36 left-1/2 z-10 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-line bg-raised text-ink shadow-md transition hover:bg-selected"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        ) : null}

        {/* Composer */}
        {dockComposer ? (
          <div className="shrink-0 bg-canvas">{composerBlock}</div>
        ) : null}
      </div>
    </AppShell>
  );
}
