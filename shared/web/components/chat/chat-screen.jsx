/**
 * ChatScreen — the chat surface, shared by /chat and /chat/[id].
 * ------------------------------------------------------------------
 * Guest-first: no login required. Renders inside the shared <AppShell>
 * (sidebar + header + main); this component owns chat/thread state and
 * feeds it to the shell.
 *
 * THE URL IS THE SOURCE OF TRUTH for which conversation is open:
 *   /chat        -> a new, empty conversation
 *   /chat/<id>   -> an existing conversation
 * so refresh, browser back/forward, bookmarks and new tabs all work.
 *
 * History lives entirely on this device (IndexedDB) behind
 * lib/chat/conversation-repository.js — same store for guests and
 * signed-in users. Every call is async.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { consumeAutoSend } from "@/lib/chat/auto-send-nonce";
import { takeChatDraft } from "@/lib/chat/draft-handoff";
import { CHAT_PATH, chatModelHref, modelIdFromSegment } from "@/lib/chat/chat-route";
import { QUICK_CHAT_ALIAS } from "@/lib/routing/route-aliases.mjs";
import { useModelRoute } from "@/lib/chat/use-model-route";
import { useRouter, useSearchParams } from "next/navigation";
import { useSelector } from "react-redux";
import { MessageSquareOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ChatRuntimeProvider } from "@/components/chat/chat-runtime-provider";
import { Thread } from "@/components/chat/thread";
import { ConfirmDialog } from "@/components/chat/confirm-dialog";
import { MatureConsentDialog } from "@/components/chat/mature-consent-dialog";
import { conversationHasEncryptedTurns, LEAVE_ENCRYPTION_COPY } from "@/lib/chat/e2ee-plaintext-guard";
import { MemoryToggle } from "@/components/chat/memory-toggle";
import { PrivacyFilter } from "@/components/chat/privacy-filter";
import { useSessionHint } from "@/components/providers/session-hint";
import { useIsClient } from "@/lib/use-is-client";
import { modelStore } from "@/lib/chat/model-store";
import { publishNewChat } from "@/lib/chat/new-chat-action";
import {
  cancelMediaJobsFor,
  runningJobsFor,
  runningMediaJobConversationIds,
  subscribeMediaJobs,
} from "@/lib/chat/media-jobs";
import {
  cancelRun as cancelChatRun,
  isAnswerPending,
  subscribe as subscribeChatRuns,
} from "@/lib/chat/chat-run-registry";
import { subscribeHistoryChanges } from "@/lib/chat/conversation-store-idb";
import { useExtractionFlushes } from "@/lib/chat/use-extraction-flushes";
import { modelFromStored } from "@/lib/chat/conversation-model";
import { agentStore } from "@/lib/chat/agent-store";
import { AgentChatProvider } from "@/components/chat/agent-context";
import { QuickChatContext } from "@/components/chat/quick-chat-context";
import {
  clearConversationAgent,
  getConversationAgent,
  setConversationAgent,
} from "@/lib/chat/agent-conversations";
import { clearConversationCouncil } from "@/lib/chat/council-conversations";
import { subscribeHistoryCache, writeHistoryCache } from "@/lib/chat/history-cache";
import { AppShell } from "@/components/layout/app-shell";
import { useQuickChatGeneration } from "@/lib/chat/use-quick-chat-generation";
import {
  getConversationRepository,
  repoFor,
} from "@/lib/chat/conversation-repository";

const newDraftId = () => `draft_${Math.random().toString(36).slice(2, 10)}`;

/** How long to wait after another tab writes before re-reading the list. */
const OTHER_TAB_REFRESH_MS = 1000;

/** How long the "link copied" toast stays up. */
const SHARE_TOAST_MS = 5000;

export function ChatScreen({ conversationId, basePath = "/chat", agent = null }) {
  const { t } = useTranslation("chat");
  /* /chat/<model-id> names a model, not a conversation (lib/chat/chat-route.js):
     a new chat with that model chosen. Classic Chat only; /agents/chat/<id> is
     always a conversation. */
  const routeModelId = basePath === CHAT_PATH ? modelIdFromSegment(conversationId) : null;
  const routeConversationId = routeModelId ? undefined : conversationId;
  const searchParams = useSearchParams();
  const router = useRouter();
  // The leave warning (components/generation/leave-warning.jsx) names what is generating.
  useQuickChatGeneration();

  const authToken = useSelector((state) => state.auth.authToken);
  /* Memory and Privacy are for signed-in users only (user, 2026-12-23).
     This is the header's own test for its Sign in pill (app-header.jsx
     HeaderWithWallet), kept identical so the pair and the pill can never
     both show, or both be missing: `authToken` once the page is running,
     the server's read of the session cookie before then, so the first
     paint already matches. */
  const isClient = useIsClient();
  const sessionHint = useSessionHint();
  const hasSession = Boolean(authToken) || (!isClient && sessionHint);
  /**
   * ⚠️ THE USER ID IS A DEPENDENCY OF `refresh`, NOT A DETAIL.
   *
   * The storage scope is "the token AND the user id" — and on a fresh
   * sign-in the token lands first, while GET /users/me is still in
   * flight. Keyed on the token alone, `refresh` ran exactly once in that
   * window, read an as-yet-unknowable scope, got an empty list, and
   * never ran again — because the token never changed a second time.
   * Recent Chats then read "No chats yet" until the page was reloaded.
   *
   * Depending on the id too means the list reloads the moment /users/me
   * answers. It also covers the guest-to-account handover, where
   * adoptGuestHistory re-keys the rows under the new id.
   */
  const userId = useSelector((state) => state.auth.userInfo?.id ?? null);
  // One store for every identity; `refresh` below re-runs when the token
  // OR the resolved id changes, to reload the list for the new scope.
  const repo = useMemo(() => getConversationRepository(), []);

  const [threads, setThreads] = useState([]);
  /* Whether the list has been read at least once (even if that failed):
     until then an empty list means "not known yet", not "no chats", and
     the sidebar must not flash "No chats yet" (user, 2026-12-18). */
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  // active = { id, mountKey, stored, autoSend, isDraft }
  const [active, setActive] = useState(null);
  const [loadingThread, setLoadingThread] = useState(false);

  /**
   * Conversations whose runtime stays MOUNTED — the visible one, plus any
   * still generating.
   *
   * ⚠️ THE MOUNT IS THE GENERATION. The runtime owns the streaming
   * request, so unmounting it aborts the stream: switching conversations
   * mid-answer used to kill the answer, and coming back showed "No
   * conversation" because nothing had been recorded. Keeping the running
   * one mounted (with no children, so it costs no UI) lets it finish in
   * the background.
   *
   * Keyed by `mountKey`, never by `id`: a draft's id changes when it is
   * promoted, and keying on that would remount mid-send — the very thing
   * the key comment further down warns about.
   */
  const [mounted, setMounted] = useState([]);
  /**
   * Mirror of `mounted` for callbacks that must not be re-created every
   * time the set changes. Written in an effect, never during render —
   * the latter is a lint error here and has caused real bugs.
   */
  const mountedRef = useRef([]);
  const runningRef = useRef(new Set());

  useEffect(() => {
    mountedRef.current = mounted;
  }, [mounted]);
  /**
   * null when closed, `{ omitted }` when the toast is up — the count
   * rides along so the toast can admit what did not make it into the
   * link. Every consumer only tests it for truthiness, so widening it
   * from a boolean changes nothing on the way through.
   */
  const [shareCopied, setShareCopied] = useState(null);

  // Guards against a slow response for a thread the user already left.
  const activeRequest = useRef(0);
  // Lets the URL effect below tell "the user navigated" from "we just
  // rewrote the URL to match what is already open" (draft promotion).
  const activeIdRef = useRef(null);
  /** Read inside callbacks that must not re-create when the view changes. */
  const activeMountKeyRef = useRef(null);
  useEffect(() => {
    activeIdRef.current = active?.id ?? null;
  }, [active?.id]);

  const noteLiveMessages = useExtractionFlushes(
    active && !active.isDraft ? active.id : null,
    routeConversationId || null,
  );

  /* ---------------- conversation lists ---------------- */

  const refresh = useCallback(async () => {
    let list = [];
    try {
      list = (await repo.list()).threads;
      setThreads(list);
    } catch (err) {
      console.error("[chat] Failed to load conversations:", err);
    }
    setThreadsLoaded(true);
    // Hand the freshly-loaded list to the shared cache. This screen
    // already refreshes on create / rename / delete, so the sidebar on
    // other pages picks those changes up without a read of its own.
    writeHistoryCache(authToken, userId, { threads: list });
  }, [authToken, userId, repo]);

  // Lists reload when the backend changes (sign in / sign out). Wrapped
  // so the state lands in an async callback rather than synchronously in
  // the effect body.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  /**
   * Re-read when the stored rows move under us. A guest who signs in has
   * their conversations re-keyed into the account scope by
   * adoptGuestHistory, and that finishes AFTER the user id lands — so
   * the reload above has already run and found the account scope empty.
   */
  useEffect(() => subscribeHistoryCache(refresh), [refresh]);

  /* Another tab wrote or deleted history: re-read the list, debounced
     because a streaming answer there writes several times a second. */
  useEffect(() => {
    let timer;
    const unsubscribe = subscribeHistoryChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(refresh, OTHER_TAB_REFRESH_MS);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [refresh]);

  /**
   * Re-read when a conversation starts or stops generating.
   *
   * ⚠️ ON THE SET OF IDS, NOT ON EVERY JOB CHANGE. The store emits on
   * every progress chunk, so subscribing directly would hit IndexedDB
   * many times a second while a video renders. Only the appearance or
   * disappearance of an in-flight conversation can change the list.
   */
  useEffect(() => {
    let previous = "";
    const check = () => {
      const key = [...runningMediaJobConversationIds()].sort().join(",");
      if (key === previous) return;
      previous = key;
      refresh();
    };
    check();
    return subscribeMediaJobs(check);
  }, [refresh]);


  /* ---------------- which conversation is open ---------------- */

  /**
   * Which agent a conversation belongs to.
   *
   * ONE rule, used by everything downstream (the store, the composer chip,
   * the URL) so they cannot disagree:
   *
   *   saved association  ->  that agent
   *   draft, or a saved  ->  this screen's entry agent (?agent= on
   *   entry missing          /agents/chat; always null on /chat)
   *
   * @param {string|null} id - null for a draft
   */
  const agentFor = useCallback(
    (id) => {
      const stored = id ? getConversationAgent(id) : null;
      if (stored) return { id: stored.agentId, name: stored.agentName };
      return agent || null;
    },
    [agent],
  );

  /**
   * Point agentStore at the conversation on screen.
   *
   * The store is a module singleton read at SEND time, so without this a
   * regular chat opened after an agent chat would keep sending that
   * agent's id — silently applying its system prompt and MCP tools to an
   * unrelated conversation.
   */
  const syncAgent = useCallback(
    (id) => {
      const resolved = agentFor(id);
      if (resolved?.id) agentStore.set(String(resolved.id));
      else agentStore.reset();
    },
    [agentFor],
  );

  /**
   * Make `entry` the visible conversation and prune the mounted set to
   * it plus whatever is still generating.
   */
  const showConversation = useCallback((entry) => {
    activeMountKeyRef.current = entry.mountKey;
    /**
     * Put the composer back on the model this conversation was last
     * answered by, so continuing it does not silently switch models and
     * a refresh does not either.
     *
     * ⚠️ DRAFTS ARE SKIPPED, NOT RESET HERE. A new chat is already put
     * back on Auto by the New Chat handlers (AppShell and
     * startFreshChat). Resetting here as well would fight the
     * `?kind=image` quick action, which selects a media model on mount
     * and stops retrying the moment it succeeds — a reset after that
     * would drop the selection with nothing left to reapply it.
     *
     * A conversation with no answer yet yields null and changes nothing.
     */
    if (!entry.isDraft) modelStore.restore(modelFromStored(entry.stored));
    setActive(entry);
    setMounted((prev) => {
      const keep = prev.filter(
        (t) => t.mountKey !== entry.mountKey && runningRef.current.has(t.mountKey),
      );
      const existing = prev.find((t) => t.mountKey === entry.mountKey);
      // Reuse the mounted instance if we already have one: replacing it
      // would remount the runtime and abort a run in flight.
      return [...keep, existing || entry];
    });
  }, []);

  /** A conversation reported that it started or finished generating. */
  const handleRunningChange = useCallback((mountKey, isRunning) => {
    if (isRunning) runningRef.current.add(mountKey);
    else runningRef.current.delete(mountKey);
    if (isRunning) return;
    /**
     * Finished: let go of it unless it is the one on screen.
     *
     * ⚠️ RETURNS `prev` WHEN NOTHING WAS REMOVED. filter() always builds
     * a new array, and React only skips a re-render when the reducer
     * returns an Object.is-equal value — so writing an identical copy
     * re-rendered ChatScreen, which fed fresh props to every mounted
     * ChatRuntimeProvider, which made the thread publish again, which
     * landed back here. "Maximum update depth exceeded", every time a
     * run ended on the conversation the user was looking at (the common
     * case, where this filter removes nothing).
     *
     * Only dev says so out loud — the depth guard is a development
     * check — so in production it silently burned renders instead.
     */
    setMounted((prev) => {
      const next = prev.filter(
        (t) => t.mountKey === activeMountKeyRef.current || t.mountKey !== mountKey,
      );
      return next.length === prev.length ? prev : next;
    });
  }, []);

  /**
   * Reopen a conversation whose answer landed in the background while it
   * was on screen (see `background` in openConversation): re-read it from
   * storage once the registry says the answer is SAVED, and remount its
   * runtime on the result. The Thread shows "still being written" until
   * then (BackgroundAnswerNotice in thread.jsx).
   *
   * ⚠️ A NEW mountKey, ON PURPOSE. The runtime was created with the
   * messages it had at mount, and the AI SDK owns its list from there — a
   * fresh runtime is the only supported way to give it the saved answer.
   * It cannot be cutting off a live send: this conversation's own runtime
   * was not running (that is what `background` means), and a send it
   * starts now clears the flag before the answer settles (see below).
   */
  const backgroundKey = active?.background ? active.mountKey : null;
  const backgroundId = active?.background ? active.id : null;
  useEffect(() => {
    if (!backgroundKey || !backgroundId) return undefined;
    let done = false;
    const reopen = async () => {
      if (done || isAnswerPending(backgroundId)) return;
      done = true;
      off();
      // The reader sent something themselves meanwhile: their runtime owns the chat now.
      if (runningRef.current.has(backgroundKey) || activeMountKeyRef.current !== backgroundKey) return;
      let thread = null;
      try {
        thread = await repo.get(backgroundId);
      } catch {
        /* keep what is on screen */
      }
      if (activeMountKeyRef.current !== backgroundKey || runningRef.current.has(backgroundKey)) return;
      showConversation({
        id: backgroundId,
        mountKey: `${backgroundId}#answer-${Date.now().toString(36)}`,
        stored: thread?.messages || [],
        autoSend: null,
        isDraft: false,
        notFound: false,
        background: false,
      });
    };
    const off = subscribeChatRuns(() => {
      reopen();
    });
    reopen();
    return () => {
      done = true;
      off();
    };
  }, [backgroundKey, backgroundId, repo, showConversation]);

  const startDraft = useCallback((autoSend = null, draft = null) => {
    const draftId = newDraftId();
    showConversation({
      id: draftId,
      // Fixed for the life of this conversation. `id` changes when the
      // draft is promoted, and keying the runtime on that would remount
      // it mid-send — destroying the message being written.
      mountKey: draftId,
      stored: [],
      autoSend,
      draft,
      isDraft: true,
    });
    syncAgent(null);
  }, [syncAgent, showConversation]);

  /**
   * Open a conversation by id, or a fresh draft when there is none.
   *
   * Deliberately NOT a Next navigation — the URL is updated separately
   * (see `showUrl`). Routing through Next re-runs the route and remounts
   * this screen, which tears down the live runtime; that is what lost
   * the first message when a draft was promoted.
   */
  const openConversation = useCallback(
    async (id, { autoSend = null, draft = null } = {}) => {
      if (!id) {
        startDraft(autoSend, draft);
        return;
      }
      if (id === activeIdRef.current) return; // already open

      /**
       * Already mounted — usually because it is still generating. Show it
       * as it stands instead of refetching: the runtime holds the live
       * answer, and a fetch would both race it and (finding nothing in
       * the spend logs yet) report the conversation as missing.
       */
      const live = mountedRef.current.find((t) => t.id === id);
      if (live) {
        setLoadingThread(false);
        showConversation(live);
        syncAgent(id);
        return;
      }

      const request = ++activeRequest.current;
      setLoadingThread(true);
      try {
        const thread = await repo.get(id);
        if (request !== activeRequest.current) return; // superseded
        const messages = thread?.messages || [];
        showConversation({
          id,
          mountKey: id,
          stored: messages,
          autoSend: null,
          isDraft: false,
          /**
           * A conversation that resolves with nothing is NOT a new chat.
           * Handing an empty `stored` to the runtime renders the New Chat
           * screen, which quietly hides a missing or still-propagating
           * conversation — so it gets its own state instead.
           *
           * ⚠️ UNLESS IT IS STILL GENERATING. A chat whose only content
           * is media generations has NOTHING saved until they finish —
           * the rows are written on completion — so opening it mid-flight
           * showed "no conversation found" and hid the very generations
           * that were running in it.
           */
          notFound: messages.length === 0 && runningJobsFor(id).length === 0 && !isAnswerPending(id),
          /**
           * ⚠️ ITS ANSWER IS STILL ARRIVING, WITH NO RUNTIME ATTACHED. The
           * reader left mid-answer (another page, so the runtime died) and
           * came back before it finished: the request carries on in
           * lib/chat/chat-run-registry.js and writes the answer to storage,
           * but the runtime mounted here was seeded before that and would
           * never show it. See the reopen effect below.
           */
          background: isAnswerPending(id),
        });
        // The URL can carry ?agent= for a conversation this device has
        // never seen (storage cleared, a shared link, another browser).
        // Record it so the sidebar can mark it and later visits need no
        // query string.
        if (agent && !getConversationAgent(id)) setConversationAgent(id, agent);
        syncAgent(id);
      } catch (err) {
        // Unknown id — deleted, or another device's local conversation.
        // Fall back to a new chat rather than showing an error page.
        console.error("[chat] Failed to open conversation:", err);
        if (request === activeRequest.current) startDraft();
      } finally {
        if (request === activeRequest.current) setLoadingThread(false);
      }
    },
    [agent, repo, startDraft, syncAgent, showConversation],
  );

  /**
   * Mirror the open conversation into the address bar.
   *
   * Agent conversations carry ?agent=<id>: the association is otherwise
   * only in this device's localStorage, so a refresh on another machine —
   * or after storage is cleared — would reopen the thread as a plain chat.
   */
  const showUrl = useCallback((id, { replace = false } = {}) => {
    const agentId = id ? agentFor(id)?.id : null;
    const path = id
      ? `${basePath}/${id}${agentId ? `?agent=${encodeURIComponent(agentId)}` : ""}`
      : basePath === CHAT_PATH
        ? QUICK_CHAT_ALIAS // a new Quick Chat reads /quick-chat (user, 2026-12-18)
        : basePath;
    // Compare the query too, not just the pathname: entry params like
    // ?kind=image are still on the URL, and a pathname-only check would
    // leave them there. A new chat would then start on the default model
    // but snap back to an image model on refresh.
    if (window.location.pathname + window.location.search === path) return;
    if (replace) window.history.replaceState(null, "", path);
    else window.history.pushState(null, "", path);
  }, [agentFor, basePath]);

  /**
   * The agent for the conversation ON SCREEN — not the one the page was
   * mounted with.
   *
   * Switching conversations in place rewrites the URL with pushState,
   * which does not re-run the route, so the page's own params stay at
   * whatever loaded first. Deriving from `active` instead keeps the
   * composer chip in step with the thread when moving between two
   * agents' conversations.
   */
  const activeAgent = useMemo(
    () => (active ? agentFor(active.isDraft ? null : active.id) : agent),
    [active, agent, agentFor],
  );

  /**
   * The agent record is fetched by the page, so it can land AFTER the
   * conversation is already open. Without this the first send of a fresh
   * launch would carry no agentId, and a conversation restored from a
   * ?agent= link on a device that has never seen it would never get its
   * association saved.
   *
   * Both operations are idempotent, so re-running on every change is
   * cheap and keeps a single source of truth.
   */
  useEffect(() => {
    if (!active) return;
    const id = active.isDraft ? null : active.id;
    if (id && activeAgent?.id && !getConversationAgent(id)) {
      setConversationAgent(id, activeAgent);
    }
    syncAgent(id);
  }, [active, activeAgent, syncAgent]);

  /**
   * ?kind= arrives from the home quick actions ("Generate Image") and
   * asks for the first AVAILABLE model of that kind — the model is what
   * makes a send generate an image (app/api/chat/route.js dispatches on
   * `kind`), so there is nothing else to set.
   *
   * It can run before the live catalog lands, and the static fallback
   * may carry no model of that kind, so a miss retries on the next store
   * emit and unsubscribes the moment it succeeds.
   */
  useEffect(() => {
    const kind = searchParams.get("kind");
    if (!kind || modelStore.selectKind(kind)) return;
    const stop = modelStore.subscribe(() => {
      if (modelStore.selectKind(kind)) stop();
    });
    return stop;
  }, [searchParams]);

  /**
   * /chat/<model-id>: a link that names one model (the /models/<slug>
   * pages, the landing's model ticker). Selected only if this reader can
   * run it; decided once, so it never overrides a model picked afterwards.
   * Old /chat?model=<id> links arrive here through middleware.js's
   * redirect. See lib/chat/use-model-route.js.
   */
  useModelRoute({ modelId: routeModelId, repo, openConversation });

  // Initial load / a real navigation into this route (refresh, a pasted
  // link, arriving from another page).
  //
  // The draft branch sets state synchronously on purpose: it mirrors the
  // route into component state and must land before first paint, or the
  // composer flashes empty. Deriving it during render isn't an option —
  // it must also re-run when the route changes back to /chat.
  /* A model page's prompt (see below): undefined until read, then the text or null. */
  const parkedDraft = useRef(undefined);
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const q = searchParams.get("q");

    if (!routeConversationId && q) {
      // ⚠️ AUTO-SENDS ONLY WITH OUR HERO'S ONE-TIME NONCE. A bare ?q= is
      // anyone's link (lib/chat/auto-send-nonce.js), so it only fills
      // the composer as a draft. Either way ?q is dropped, so a refresh
      // doesn't send it twice.
      openConversation(null, consumeAutoSend(q) ? { autoSend: q } : { draft: q });
      // On /chat/<model-id> the address keeps naming the model.
      window.history.replaceState(null, "", routeModelId ? chatModelHref(routeModelId) : basePath);
      return;
    }
    // A model page's prompt, handed over without the URL
    // (lib/chat/draft-handoff.js): into the message box, never sent.
    // Taken once and kept here: this effect runs again when the repo
    // arrives (and twice under Strict Mode), and a re-run must not open
    // a blank chat over it.
    if (routeConversationId) {
      parkedDraft.current = null;
    } else {
      if (parkedDraft.current === undefined) parkedDraft.current = takeChatDraft();
      if (parkedDraft.current) {
        openConversation(null, { draft: parkedDraft.current });
        return;
      }
    }
    openConversation(routeConversationId);
    // Runs for the route we landed on; later switches go through the
    // handlers below, which update state and URL together.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeConversationId, repo]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Browser back/forward. Because conversation switches are URL-only,
  // Next never re-renders for them — this is what keeps state in step.
  useEffect(() => {
    const onPopState = () => {
      // Matched against basePath, not a literal "/chat": on
      // /agents/chat/<id> a hardcoded pattern never matches, and Back
      // would drop the user into a new draft instead of the
      // conversation they came from.
      const path = window.location.pathname;
      const rest = path.startsWith(`${basePath}/`) ? path.slice(basePath.length + 1) : "";
      const id = rest.split("/")[0];
      const decoded = id ? decodeURIComponent(id) : null;
      const model = basePath === CHAT_PATH ? modelIdFromSegment(decoded) : null;
      if (model) {
        // Back/Forward onto a /chat/<model-id> entry: a new chat on that model.
        openConversation(null);
        modelStore.selectModel(model);
        return;
      }
      openConversation(decoded);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [basePath, openConversation]);

  /* ---------------- actions ---------------- */

  const handleNew = () => {
    openConversation(null);
    showUrl(null); // pushState: Back returns to the previous conversation
  };

  /**
   * New Chat from the empty-conversation card.
   *
   * Mirrors AppShell's handler rather than calling a subset of it: that
   * one also drops the model and agent, and always lands on the regular
   * chat surface. Skipping either would leave a fresh chat carrying the
   * previous conversation's model or agent.
   */
  const startFreshChat = () => {
    modelStore.reset();
    agentStore.reset();
    if (basePath !== "/chat") {
      router.push(QUICK_CHAT_ALIAS); // shows /chat
      return;
    }
    handleNew();
  };

  /**
   * Hand that action to anything rendering inside the thread.
   *
   * ⚠️ THE CONTEXT-LIMIT NOTICE IS WHY. It sits inside the composer,
   * about ten layers down, and offers "New Chat" — but `<Thread />`
   * takes no props and the action it needs is defined right here. A
   * router push from down there would remount the screen and skip the
   * model and agent reset above, so the "new" conversation would
   * inherit the old one's model. See lib/chat/new-chat-action.js.
   *
   * ⚠️ NOT A `useEffect` WITH `[startFreshChat]`: the handler is
   * rebuilt on every render, so the effect would unpublish and
   * republish on each one. A ref read through a stable wrapper
   * publishes once and always calls the current handler.
   *
   * ⚠️ AND THE REF IS WRITTEN IN AN EFFECT, NOT DURING RENDER. Writing
   * it inline is the shorter spelling and the lint rule rejects it
   * ("Cannot access refs during render") — a render may be thrown away,
   * which would leave the published handler pointing at a version of
   * the screen that never committed.
   */
  const freshChatRef = useRef(startFreshChat);
  useEffect(() => {
    freshChatRef.current = startFreshChat;
  });
  useEffect(() => publishNewChat(() => freshChatRef.current?.()), []);

  const handleSelect = (id) => {
    if (activeIdRef.current === id) return; // already open
    openConversation(id);
    showUrl(id);
  };

  const handleDelete = async (id) => {
    /* Stop what is still generating first, or its next save would bring
       the conversation back (the store also refuses to re-create it). */
    cancelChatRun(id);
    cancelMediaJobsFor(id);
    for (const t of mountedRef.current) {
      if (t.id === id) runningRef.current.delete(t.mountKey);
    }
    if (activeIdRef.current !== id) {
      setMounted((prev) => {
        const next = prev.filter((t) => t.id !== id);
        return next.length === prev.length ? prev : next;
      });
    }
    try {
      await repo.remove(id);
    } catch (err) {
      console.error("[chat] Failed to delete conversation:", err);
      return;
    }
    clearConversationAgent(id);
    clearConversationCouncil(id);
    await refresh();
    // Deleting what you're looking at drops you into a new conversation.
    // replace, not push — the deleted conversation shouldn't sit in history.
    if (activeIdRef.current === id) {
      openConversation(null);
      showUrl(null, { replace: true });
    }
  };

  const handleRename = async (id, title) => {
    try {
      await repo.rename(id, title);
      await refresh();
    } catch (err) {
      console.error("[chat] Failed to rename conversation:", err);
    }
  };

  /** Draft promoted to a real conversation on its first send. */
  const handleConversationCreated = useCallback(
    (newId) => {
      setActive((prev) => (prev?.isDraft ? { ...prev, id: newId, isDraft: false } : prev));
      // The mounted entry has to learn the id too, or a later visit to
      // this conversation will not recognise the runtime it already has
      // and will remount it — aborting a run still in flight.
      setMounted((prev) =>
        prev.map((t) => (t.isDraft ? { ...t, id: newId, isDraft: false } : t)),
      );
      activeIdRef.current = newId; // so the URL effect below no-ops

      // A draft has no id to key the association on, so this is the
      // first moment the conversation can be marked as an agent chat.
      if (agent) setConversationAgent(newId, agent);

      // A URL correction, not a navigation: the conversation already on
      // screen just acquired an id. replace, not push — Back should
      // leave the chat, not return to the empty draft it grew out of.
      showUrl(newId, { replace: true });
      refresh();
    },
    [agent, refresh, showUrl],
  );

  // Create a public share link for the current conversation and copy it.
/**
 * Turn any unresolved video marker into a durable gateway id.
 *
 * A video generated before `?v=` existed carries only /api/media/<id>,
 * which expires in an hour — useless in a share link that lives for
 * days. The SERVER still knows the durable id though: the media store
 * kept it as the item's filename, and the media route already reports it
 * as `Content-Disposition: filename="video_….mp4"`. So a HEAD is enough
 * to recover it, with no new API surface.
 *
 * Anything that cannot be resolved (the media has aged out) is dropped
 * rather than shared, so a share never carries a link that cannot work.
 */
async function resolveVideoIds(messages) {
  /**
   * Keyed by media URL, holding the in-flight PROMISE rather than the
   * settled id. Messages resolve concurrently below, so caching the
   * result only would let every message past the `has` check before the
   * first request came back — two turns quoting one video meant two
   * identical HEADs.
   */
  const cache = new Map();

  const durableIdFor = (mediaUrl) => {
    if (!cache.has(mediaUrl)) {
      cache.set(
        mediaUrl,
        (async () => {
          try {
            const res = await fetch(mediaUrl, { method: "HEAD" });
            if (!res.ok) return null;
            const match = /filename="?([^";]+)"?/i.exec(res.headers.get("content-disposition") || "");
            const name = match?.[1] || "";
            return name.startsWith("video_") ? name.replace(/\.[a-z0-9]+$/i, "") : null;
          } catch {
            // Offline, or the media aged out — unresolvable either way.
            return null;
          }
        })(),
      );
    }
    return cache.get(mediaUrl);
  };

  return Promise.all(
    messages.map(async (m) => {
      if (!m.media?.length) return m;
      const resolved = [];
      for (const item of m.media) {
        if (item.kind !== "video" || item.videoId) {
          resolved.push(item);
          continue;
        }
        const videoId = item.mediaUrl ? await durableIdFor(item.mediaUrl) : null;
        if (videoId) resolved.push({ kind: "video", videoId });
      }
      const out = { role: m.role, text: m.text };
      if (resolved.length) out.media = resolved;
      return out;
    }),
  );
}

  /** The live thread, media included — see handleShare. */
  const shareableRef = useRef([]);
  const handleShareableChange = useCallback(
    (messages, id) => {
      shareableRef.current = messages;
      noteLiveMessages(id, messages);
    },
    [noteLiveMessages],
  );

  /**
   * ⚠️ AN E2EE CHAT LEAVES ENCRYPTION WHEN SHARED. Its text was only
   * ever decrypted in this browser; a share uploads it in plain text and
   * publishes it. Asked first (lib/chat/e2ee-plaintext-guard.js).
   */
  const [confirmE2eeShare, setConfirmE2eeShare] = useState(false);
  const handleShare = () => shareNow(false);

  const shareNow = async (confirmed) => {
    if (!active) return;

    const title =
      threads.find((t) => t.id === active.id)?.title || "Shared conversation";

    /**
     * PREFER THE THREAD ON SCREEN.
     *
     * `shareableRef` is the live thread including media, so what gets
     * shared is exactly what the user is looking at. The stored copy is
     * the fallback for when that snapshot is empty.
     *
     * History stays the fallback for the case the snapshot is empty.
     */
    let messages = shareableRef.current;
    if (!messages?.length) messages = active.stored || [];
    if (!messages.length && !active.isDraft) {
      try {
        const thread = await repo.get(active.id);
        if (thread?.messages?.length) messages = thread.messages;
      } catch {
        /* fall back to whatever we already have */
      }
    }
    if (!messages.length) return; // nothing to share yet

    // Checked on the copy actually being sent (live, stored or fetched).
    if (!confirmed && conversationHasEncryptedTurns({ conversationId: active.id, messages })) {
      setConfirmE2eeShare(true);
      return;
    }

    // Markers left by toShareable for videos with no durable id yet.
    if (messages.some((m) => m.media?.some((x) => x.kind === "video" && !x.videoId))) {
      messages = await resolveVideoIds(messages);
    }

    try {
      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, messages }),
      });
      if (!res.ok) return;
      // `notice`: videos that could not be copied into the link (app/api/share/route.js).
      const { id, omitted = 0, notice = null } = await res.json();
      const url = `${window.location.origin}/share/${id}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        /* clipboard may be blocked; link still created */
      }
      setShareCopied({ omitted, notice: typeof notice === "string" ? notice : null });
      setTimeout(() => setShareCopied(null), SHARE_TOAST_MS);
    } catch {
      /* network error — silently ignore for now */
    }
  };

  /**
   * Share is offered only for a conversation that actually HAS messages.
   *
   * ⚠️ `!isDraft` alone is not that test, and using it was the bug: a
   * conversation opened from the sidebar is never a draft, so the icon
   * stayed in the header over the "no conversation found" screen — where
   * handleShare's own `!messages.length` guard makes the click do
   * nothing at all. A dead control is worse than a missing one.
   *
   *   isDraft        an unsent New Chat
   *   notFound       loaded and resolved to zero messages — the SAME
   *                  fact that renders the empty state below, so the
   *                  header and the body cannot disagree again
   *   loadingThread  content still unknown; offering Share here is the
   *                  same silent no-op, just in a narrower window
   */
  /* Signed out, POST /api/share answers 401 (links need an account), so
     the control is not offered at all. */
  const canShare =
    Boolean(authToken) && Boolean(active) && !active.isDraft && !active.notFound && !loadingThread;

  return (
    <AppShell
      recentChats={threads}
      recentChatsLoaded={threadsLoaded}
      activeChatId={active?.id}
      onSelectChat={handleSelect}
      onNewChat={handleNew}
      onDeleteChat={handleDelete}
      onRenameChat={handleRename}
      onShare={canShare ? handleShare : undefined}
      shareCopied={shareCopied}
      /* Chat only. Memory and the privacy filter are chat features, and
         Home / Model Factory have nothing for them to apply
         to.

         ⚠️ THE RIGHT END NOW, NOT THE LEADING SLOT. They used to sit
         left of the thread, beside the menu button and the mobile
         wordmark. Moving them here puts every page-owned control in one
         place, ahead of Share and the wallet button, which belong to
         the account rather than to the chat.

         ⚠️ THE MOVE IS NOT JUST THIS PROP. Both dropdowns opened
         LEFT-aligned, which is correct under a trigger at the left edge
         and wrong under one at the right: Memory's panel is 20rem, so
         left-aligned here it hung off the side of the window entirely.
         Both now open right-aligned — see memory-toggle.jsx and
         privacy-filter.jsx.

         ⚠️ THE FRAGMENT NEEDS ITS OWN GAP. The actions slot is a flex
         row with gap-2, which reads as three unrelated controls; the
         tighter wrapper is what keeps Memory and Privacy reading as a
         pair rather than as neighbours of Share.

         Signed in only — see `hasSession` above. Signed out, the slot is
         empty and the Sign in pill is all that is left on this end. */
      headerActions={
        hasSession ? (
          <div className="flex min-w-0 items-center gap-1">
            <MemoryToggle />
            <PrivacyFilter />
          </div>
        ) : null
      }
    >
      {active?.notFound && !loadingThread ? (
        <div className="flex h-full w-full items-center justify-center bg-canvas p-6">
          <div className="flex max-w-sm flex-col items-center gap-4 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-full border border-line bg-raised text-muted">
              <MessageSquareOff className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[15px] font-semibold text-ink">
                {t("screen.notFound.title", "Chat not found.")}
              </p>
              <p className="mt-1 text-sm text-muted">
                {t("screen.notFound.body", "This chat is empty or no longer available.")}
              </p>
            </div>
            <button
              type="button"
              onClick={startFreshChat}
              className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
            >
              {t("screen.notFound.newChat", "New Chat")}
            </button>
          </div>
        </div>
      ) : null}

      {/*
        EVERY mounted conversation is rendered from ONE list, and only the
        visible one is given children.

        That single list is the whole mechanism. The runtime owns the
        streaming request, so unmounting it aborts the answer — and
        moving a provider between two places in the tree unmounts it just
        as surely as removing it. Keeping them all here, keyed by
        `mountKey`, means switching conversations only changes WHICH one
        renders a Thread; the others keep streaming with no UI attached.

        `mountKey`, not `id`: a draft's id changes when it is promoted,
        and keying on that would remount mid-send, discarding the message
        being written.
      */}
      {mounted.map((t) => {
        const isVisible =
          t.mountKey === active?.mountKey && !active?.notFound && !loadingThread;
        return (
          <ChatRuntimeProvider
            key={t.mountKey}
            threadId={t.id}
            isDraft={t.isDraft}
            repo={repoFor()}
            initialStored={t.stored}
            autoSendText={t.autoSend}
            draftText={t.draft}
            onPersist={refresh}
            onShareableChange={
              isVisible ? (messages) => handleShareableChange(messages, t.id) : undefined
            }
            onRunningChange={(running) => handleRunningChange(t.mountKey, running)}
            onConversationCreated={handleConversationCreated}
            isVisible={isVisible}
          >
            {isVisible ? (
              <AgentChatProvider agent={activeAgent}>
                {/* Quick-Chat-only bits of the thread read this; /agents/chat gets false. */}
                <QuickChatContext.Provider value={basePath === CHAT_PATH}>
                  <Thread />
                </QuickChatContext.Provider>
              </AgentChatProvider>
            ) : null}
          </ChatRuntimeProvider>
        );
      })}

      {/* ⚠️ NO LOADER WHILE A CONVERSATION OPENS — REMOVED ON PURPOSE,
          DO NOT REINSTATE WITHOUT ASKING. This used to draw the shared
          animation plus a "Loading conversation…" caption over the whole
          panel. `loadingThread` still gates the thread itself (and Share,
          and the not-found branch), so the panel is simply empty canvas
          for the duration — which is brief, because the messages come
          from IndexedDB rather than the network. */}
      <ConfirmDialog
        open={confirmE2eeShare}
        tone="accent"
        title={LEAVE_ENCRYPTION_COPY.share.title}
        message={LEAVE_ENCRYPTION_COPY.share.message}
        confirmLabel={LEAVE_ENCRYPTION_COPY.share.confirmLabel}
        onCancel={() => setConfirmE2eeShare(false)}
        onConfirm={() => {
          setConfirmE2eeShare(false);
          shareNow(true);
        }}
      />
      <MatureConsentDialog />
    </AppShell>
  );
}
