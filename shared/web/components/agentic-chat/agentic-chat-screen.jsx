/**
 * Agentic Chat.
 * ------------------------------------------------------------------
 * A question is routed to a team of specialist AI workers shown live as
 * a graph of nodes, combined into one answer. A thread accumulates
 * follow-up turns on one page; past threads are reachable from the
 * sidebar. Gate stance (Pro and above) mirrors Council mode.
 *
 * Reuses Council's composer shell, card chrome, and markdown renderer
 * rather than plainer ones of its own, so it reads as part of the app
 * rather than a bolted-on prototype.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AgenticChatIcon } from "@/components/menu-icons";
import { CopyRequest } from "@/components/chat/copy-request";
import { useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import {
  ArrowUp,
  CircleAlert,
  Loader2,
  Lock,
  Mic,
  Square,
  X,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ComposerShell, ComposerExpandButton } from "@/components/chat/composer-shell";
import { RenderedMarkdown } from "@/components/chat/rendered-markdown";
import { useDictation } from "@/lib/chat/use-dictation";
import { CitationList, toCitation } from "@/components/chat/source-citations";
import { useIsClient } from "@/lib/use-is-client";
import { useSendGate } from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { APP_NAME } from "@/lib/brand";
import { AGENTIC_CHAT_NODES, AGENTIC_CHAT_PATH, UNFINISHED_ANSWER } from "@/lib/agentic-chat/constants";
import { agenticStage } from "@/lib/chat/response-stages";
import { RunGraph } from "./run-graph";
import { SkeletonLines } from "@/components/chat/skeleton-lines";
import { AnswerActions, CopyAnswer, RegenerateAnswer } from "@/components/chat/answer-actions";
import { canUseAgenticChat } from "@/lib/agentic-chat/eligibility";
import { takeHeroPrompt } from "@/lib/agentic-chat/hero-prompt";
import { PlanCheckFailed } from "@/components/agentic-v2/plan-check";
import { waitForScope } from "@/lib/chat/conversation-store-idb";
import { getThread, randomId, recallRelevant, saveRun } from "@/lib/agentic-chat/run-store";
import { getConversationRepository } from "@/lib/chat/conversation-repository";
import { clearHistoryCache } from "@/lib/chat/history-cache";
import { setConversationAgenticChat } from "@/lib/chat/agentic-chat-conversations";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { enterInsertsNewline } from "@/lib/ui/enter-sends";


function initialNodeStatuses() {
  return Object.fromEntries(AGENTIC_CHAT_NODES.map((n) => [n.id, "idle"]));
}

async function* readNdjsonLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line);
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}

export function AgenticChatScreen({ runId }) {
  const { t } = useTranslation("chat");
  const router = useRouter();
  const isClient = useIsClient();
  const { signedIn, requireSignIn } = useSendGate();
  const { displayPlan, status: planStatus, reload: reloadPlan } = useUserPlan();
  const userApiKey = useSelector((s) => s.auth.userApiKey);

  const allowed = signedIn && planStatus !== "loading" && canUseAgenticChat(displayPlan);

  const [scope, setScope] = useState(null);
  // threadId is the root turn's id, set once and reused by every
  // follow-up asked on this page.
  const [threadId, setThreadId] = useState(null);
  // Earlier, finished turns of the current thread — rendered collapsed
  // above the live turn. The live turn's own fields (askedQuery..
  // citations) stay top-level rather than living in this array, so
  // streaming updates one flat set of fields, not array state per token.
  const [completedTurns, setCompletedTurns] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [running, setRunning] = useState(false);
  const [askedQuery, setAskedQuery] = useState(null);
  const [nodeStatuses, setNodeStatuses] = useState(initialNodeStatuses);
  const [streamingText, setStreamingText] = useState("");
  const [finalAnswer, setFinalAnswer] = useState(null);
  const [citations, setCitations] = useState([]);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);
  const inputRef = useRef(null);
  /**
   * Voice input, the same hook Council uses.
   *
   * ⚠️ NOT CHAT'S ComposerPrimitive.Dictate. That one reads the
   * assistant-ui composer runtime, which this screen does not have — it
   * keeps its own `query`. useDictation is the runtime-independent half
   * of the same feature, which is why Council already uses it.
   *
   * Each finished phrase is APPENDED, never substituted, so speaking
   * after typing extends the question instead of replacing it.
   */
  const dictation = useDictation(
    useCallback((text) => {
      setQuery((current) => (current ? `${current.trimEnd()} ${text}` : text));
      inputRef.current?.focus();
    }, []),
  );
  // id of the turn currently occupying the live fields above — needed to
  // fold it into completedTurns the moment a follow-up starts.
  const currentTurnIdRef = useRef(null);

  useEffect(() => {
    if (isClient) inputRef.current?.focus();
  }, [isClient]);

  // Resolve the device/account scope (same convention as chat history and
  // Council), then load the saved thread this page was opened for, if any.
  //
  // ⚠️ SKIPPED WHILE A RUN IS LIVE IN THIS TAB. Sending the first message
  // of a brand-new thread calls router.replace() below to put the new
  // thread id in the URL — which changes `runId` and re-fires this very
  // effect WHILE run() is still streaming. Without the `running` guard,
  // it would re-read IndexedDB, find only the optimistic placeholder
  // saved moments earlier (the real answer hasn't landed yet), and call
  // setFinalAnswer(UNFINISHED_ANSWER) — clobbering the live run's state
  // out from under it. Follow-ups never hit this because they never
  // change the URL. This was the actual cause of "This didn't finish"
  // appearing on an otherwise-working first send.
  useEffect(() => {
    if (!isClient || !signedIn || running) return;
    let cancelled = false;
    (async () => {
      const resolved = await waitForScope();
      if (cancelled || !resolved) return;
      setScope(resolved);

      if (runId) {
        const savedTurns = await getThread(resolved, runId);
        if (cancelled || savedTurns.length === 0) return;
        setThreadId(savedTurns[0].threadId || savedTurns[0].id);
        setCompletedTurns(
          savedTurns.slice(0, -1).map((t) => ({
            id: t.id,
            query: t.query,
            finalAnswer: t.finalAnswer,
            citations: (t.sources || []).map(toCitation).filter(Boolean),
          })),
        );
        const last = savedTurns[savedTurns.length - 1];
        currentTurnIdRef.current = last.id;
        setAskedQuery(last.query);
        setFinalAnswer(last.finalAnswer);
        setCitations((last.sources || []).map(toCitation).filter(Boolean));
        setNodeStatuses({ ...initialNodeStatuses(), ...(last.nodeResults || {}) });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `running` is read only to gate a run already in flight when `runId` changes; it must NOT itself re-trigger hydration when a run finishes.
  }, [isClient, signedIn, runId]);

  const abort = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /**
   * @param {object} [opts]
   * @param {string} [opts.question] what to ask — defaults to the composer.
   * @param {boolean} [opts.replace] re-run the turn ALREADY SHOWING
   *   instead of starting a new one.
   *
   *   ⚠️ REGENERATE REPLACES; IT DOES NOT RE-ASK. Calling this plainly
   *   would take the follow-up path below: the current turn would be
   *   folded into completedTurns and the same question asked again
   *   underneath it, leaving the reader with the question twice and two
   *   answers. Replacing reuses the turn's own id, so saveRun overwrites
   *   that row rather than adding a second one to history.
   */
  const run = useCallback(async ({ question: asked, replace = false } = {}) => {
    const question = (asked ?? query).trim();
    if (!question || running) return;
    if (!signedIn) {
      requireSignIn(question);
      return;
    }
    if (!allowed) return;

    // A follow-up: fold the turn already showing into completedTurns
    // before starting the next one. A REPLACE never does — the turn it
    // is re-running is the one on screen.
    const isFollowUp = !replace && Boolean(askedQuery && currentTurnIdRef.current);
    if (isFollowUp) {
      setCompletedTurns((prev) => [
        ...prev,
        { id: currentTurnIdRef.current, query: askedQuery, finalAnswer, citations },
      ]);
    }

    // Keeping the id is what makes this a rewrite of one turn rather
    // than a second turn that happens to ask the same thing.
    const newTurnId = replace && currentTurnIdRef.current ? currentTurnIdRef.current : randomId();
    const effectiveThreadId = threadId || newTurnId;
    if (!threadId) setThreadId(effectiveThreadId);
    currentTurnIdRef.current = newTurnId;

    setRunning(true);
    setAskedQuery(question);
    if (!replace) setQuery("");
    setNodeStatuses(initialNodeStatuses());
    setStreamingText("");
    setFinalAnswer(null);
    setCitations([]);
    setError(null);

    const controller = new AbortController();
    abortRef.current = controller;

    // Declared outside the try block so the catch block (an explicit
    // Stop, or any other thrown error) can still see what was actually
    // resolved/streamed before the failure — a `const` inside `try` would
    // be out of scope in `catch`, not merely stale.
    let resolvedScope = null;
    let finalNodeStatuses = initialNodeStatuses();
    let streamedSoFar = "";

    try {
      resolvedScope = scope || (await waitForScope());

      if (resolvedScope) {
        await saveRun(resolvedScope, {
          id: newTurnId,
          threadId: effectiveThreadId,
          query: question,
          finalAnswer: UNFINISHED_ANSWER,
          sources: [],
          nodeResults: initialNodeStatuses(),
        });
        if (!isFollowUp) {
          await getConversationRepository().create({
            id: effectiveThreadId,
            title: question.slice(0, 80),
            messages: [
              { role: "user", text: question },
              { role: "assistant", text: UNFINISHED_ANSWER },
            ],
          });
          setConversationAgenticChat(effectiveThreadId);
          router.replace(`${AGENTIC_CHAT_PATH}/${effectiveThreadId}`);
        }
        clearHistoryCache();
      }

      // Earlier turns of THIS thread, guaranteed (not similarity-
      // dependent) so a short follow-up ("is that a good price?") always
      // has what it refers to.
      // Drop turns that never got a real answer — otherwise the harness
      // reads UNFINISHED_ANSWER as if it were a genuine earlier result and
      // narrates it back ("I can see from your earlier research...").
      const threadHistory = (isFollowUp ? [...completedTurns, { query: askedQuery, finalAnswer }] : completedTurns)
        .filter((t) => t.finalAnswer && t.finalAnswer !== UNFINISHED_ANSWER)
        .map((t) => ({ query: t.query, answer: (t.finalAnswer || "").slice(0, 500) }));

      // Cross-session recall: past, SEPARATE threads relevant to this
      // question (semantic, client-side), handed to the harness as
      // historical context. Excludes this thread's own turns — those are
      // threadHistory above, with different (non-stale) framing.
      let priorContext = [];
      if (resolvedScope) {
        const excludeIds = completedTurns.map((t) => t.id).concat(isFollowUp ? [currentTurnIdRef.current] : []);
        const matches = await recallRelevant(resolvedScope, question, { excludeIds }).catch(() => []);
        priorContext = matches.map((m) => ({
          askedAt: m.createdAt,
          query: m.query,
          answer: (m.finalAnswer || "").slice(0, 500),
        }));
      }

      const res = await fetch("/api/agentic-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: question,
          apiKey: userApiKey?.apiKey || undefined,
          priorContext,
          threadHistory,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || tx("chat:agentic.errors.start", "We couldn’t start the agents. Please try again."));
      }

      let finalAnswerText = "";
      let finalSources = [];
      let errorMessage = null;
      // A `final` event with an empty answer string is a real, legitimate
      // outcome (e.g. the synthesizer produced nothing) — distinct from
      // the stream dropping with no terminal event at all. Only the
      // latter should ever fall back to UNFINISHED_ANSWER; truthiness of
      // the text alone can't tell the two apart (`"" || UNFINISHED_ANSWER`
      // would wrongly treat a real-but-empty answer as "didn't finish").
      let gotTerminalEvent = false;

      for await (const event of readNdjsonLines(res.body)) {
        if (event.type === "node") {
          setNodeStatuses((prev) => {
            finalNodeStatuses = { ...prev, [event.node]: event.status };
            return finalNodeStatuses;
          });
        } else if (event.type === "delta") {
          streamedSoFar += event.text;
          setStreamingText((prev) => prev + event.text);
        } else if (event.type === "final") {
          gotTerminalEvent = true;
          finalAnswerText = event.answer;
          finalSources = event.sources || [];
          setFinalAnswer(finalAnswerText);
          setCitations(finalSources.map(toCitation).filter(Boolean));
        } else if (event.type === "error") {
          gotTerminalEvent = true;
          errorMessage = event.message;
          setError(event.message);
        }
      }

      // Always write SOMETHING back over the placeholder saved above —
      // the real answer, the most specific error we saw, or (if the
      // stream genuinely never reached a terminal event) the placeholder
      // text, never left blank.
      if (resolvedScope) {
        const answer = gotTerminalEvent
          ? finalAnswerText || errorMessage || "The assistant didn't return an answer for this."
          : UNFINISHED_ANSWER;
        const savedId = await saveRun(resolvedScope, {
          id: newTurnId,
          threadId: effectiveThreadId,
          query: question,
          finalAnswer: answer,
          sources: finalSources,
          nodeResults: finalNodeStatuses,
        });

        // saveRun never throws — it returns null on failure instead, so
        if (!savedId) {
          setError(tx("chat:agentic.errors.saveFailed", "Couldn't save this answer locally — it'll be lost on refresh."));
        } else {
          await getConversationRepository()
            .saveMessages(effectiveThreadId, [
              { role: "user", text: question },
              { role: "assistant", text: answer },
            ])
            .catch(() => { });
          clearHistoryCache();
        }
      }
    } catch (err) {
      if (err.name === "AbortError") {
        // An explicit Stop: keep whatever text had already streamed in
        // rather than overwriting it with a generic failure sentence.
        if (resolvedScope) {
          const answer = streamedSoFar || "Stopped before answering.";
          await saveRun(resolvedScope, {
            id: newTurnId,
            threadId: effectiveThreadId,
            query: question,
            finalAnswer: answer,
            sources: [],
            nodeResults: finalNodeStatuses,
          }).catch(() => { });
          await getConversationRepository()
            .saveMessages(effectiveThreadId, [
              { role: "user", text: question },
              { role: "assistant", text: answer },
            ])
            .catch(() => { });
          clearHistoryCache();
        }
      } else {
        setError(err.message || tx("chat:agentic.errors.generic", "Something went wrong."));
        // Parity with the AbortError branch above: without this, a thrown
        // error left the optimistic placeholder row and conversation
        // message stuck exactly as saved before the fetch, never reconciled.
        if (resolvedScope) {
          await saveRun(resolvedScope, {
            id: newTurnId,
            threadId: effectiveThreadId,
            query: question,
            finalAnswer: UNFINISHED_ANSWER,
            sources: [],
            nodeResults: finalNodeStatuses,
          }).catch(() => { });
          await getConversationRepository()
            .saveMessages(effectiveThreadId, [
              { role: "user", text: question },
              { role: "assistant", text: UNFINISHED_ANSWER },
            ])
            .catch(() => { });
          clearHistoryCache();
        }
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }, [query, running, signedIn, requireSignIn, allowed, userApiKey, scope, router, threadId, completedTurns, askedQuery, finalAnswer, citations]);

  // The home page hero's message (lib/agentic-chat/hero-prompt.js), asked
  // once on a new chat (user, 2026-12-13). Same note v2 takes; this screen
  // renders when v2 is off. Taken only once this person can ask (signed in,
  // plan read and allowing it, scope resolved); a plan below this screen's
  // minimum never takes it, so it is not used up on a gate.
  const heroUsed = useRef(false);
  useEffect(() => {
    if (heroUsed.current || runId || !isClient || !signedIn || planStatus !== "ready" || !allowed || !scope || running) return;
    heroUsed.current = true;
    const text = takeHeroPrompt();
    if (text) run({ question: text });
  }, [runId, isClient, signedIn, planStatus, allowed, scope, running, run]);

  const onKeyDown = (e) => {
    // Mobile: Enter is a new line; the Send button sends (lib/ui/enter-sends.js).
    const sendNow = expanded ? e.key === "Enter" && (e.metaKey || e.ctrlKey) : e.key === "Enter" && !e.shiftKey && !enterInsertsNewline();
    if (sendNow) {
      e.preventDefault();
      run();
    }
  };

  /* Showing the run itself — the only state where the composer docks. */
  const dockComposer =
    signedIn && allowed && planStatus !== "loading" && Boolean(askedQuery);

  /**
   * ⚠️ ONE DEFINITION, TWO POSITIONS. Empty, this is centred with
   * the hero; once a question is asked it docks under the running
   * graph. Writing it twice would be eighty lines kept identical
   * by hand.
   */
  const composerBlock = (
        <div className="mx-auto w-full max-w-4xl px-4 pb-6">
          <ComposerShell expanded={expanded} onExpandedChange={setExpanded}>
            <div className="relative flex w-full flex-col">
              <div
                className={`absolute z-10 flex items-center gap-1 ${expanded ? "right-3 top-3" : "right-2.5 top-2.5"}`}
              >
                <ComposerExpandButton expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
              </div>

              <div className={expanded ? "px-4 pt-3.5" : "px-3 pt-3"}>
                <textarea
                  ref={inputRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onKeyDown}
                  rows={1}
                  disabled={!isClient || (signedIn && !allowed)}
                  placeholder={
                    !signedIn
                      ? t("agentic.composer.placeholder.signedOut", "Sign in to ask Agentic Chat")
                      : !allowed
                        ? t("agentic.composer.placeholder.notAllowed", "Agentic Chat requires a Pro plan")
                        : askedQuery
                          ? expanded
                            ? t("agentic.composer.placeholder.followUpExpanded", "Ask another question…  (Press Enter for a new line. Press Ctrl+Enter, or ⌘+Enter on Mac, to send.)")
                            : t("agentic.composer.placeholder.followUp", "Ask another question…")
                          : expanded
                            ? t("agentic.composer.placeholder.firstExpanded", "Ask a question that needs thorough research…  (Press Enter for a new line. Press Ctrl+Enter, or ⌘+Enter on Mac, to send.)")
                            : t("agentic.composer.placeholder.first", "Ask a question that needs thorough research…")
                  }
                  aria-label={t("agentic.composer.aria", "Ask Agentic Chat")}
                  className={`ethos-quiet-scroll w-full resize-none bg-transparent py-1 pl-1 pr-20 text-[15px] text-ink outline-none placeholder:text-faint disabled:cursor-not-allowed ${expanded ? "max-h-[70vh] min-h-[55vh]" : "max-h-40 min-h-[24px]"
                    }`}
                />
              </div>

              <div className="mt-2 border-t border-line" />

              <div className={`flex flex-wrap items-center gap-2 py-2 ${expanded ? "px-4" : "px-3"}`}>
                <span className="inline-flex items-center gap-1 rounded-full bg-sunken py-1 pl-2.5 pr-1 text-sm text-ink">
                  <AgenticChatIcon className="h-4 w-4" />
                  {t("agentic.chip", "Agentic Chat")}
                  <button
                    type="button"
                    onClick={() => router.push("/chat")}
                    aria-label={t("agentic.backToChat", "Back to standard chat")}
                    title={t("agentic.backToChat", "Back to standard chat")}
                    className="ml-0.5 grid h-5 w-5 place-items-center rounded-full text-faint transition hover:bg-selected hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>

                <span className="flex-1" />

                {/*
                  Absent, not disabled, where the browser has no
                  SpeechRecognition — a mic that cannot listen is worse
                  than no mic. The rule both other composers follow.
                */}
                {dictation.supported ? (
                  dictation.recording ? (
                    <button
                      type="button"
                      onClick={dictation.stop}
                      aria-label={t("agentic.dictate.stop", "Stop recording")}
                      title={t("agentic.dictate.stop", "Stop recording")}
                      className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-danger/15 text-danger transition hover:bg-danger/25"
                    >
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-danger/30"
                      />
                      <Square className="relative h-3 w-3 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={dictation.start}
                      disabled={!allowed}
                      aria-label={t("composer.dictate.start", "Voice input")}
                      title={t("composer.dictate.start", "Voice input")}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected disabled:opacity-40"
                    >
                      <Mic className="h-4 w-4" />
                    </button>
                  )
                ) : null}

                {running ? (
                  <button
                    type="button"
                    onClick={abort}
                    aria-label={t("agentic.stop", "Stop")}
                    title={t("agentic.stop", "Stop")}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition hover:bg-accent-hover"
                  >
                    <Square className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={run}
                    disabled={!allowed || !query.trim()}
                    aria-label={t("agentic.send", "Send")}
                    title={t("agentic.send", "Send")}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </ComposerShell>
        </div>
  );

  return (
    <AppShell>
      <div className="relative flex h-full min-h-0 flex-col bg-canvas">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col gap-6 px-4 py-6">
            {dockComposer ? (
              <>
                {/* Earlier turns of this thread — collapsed to question +
                    answer, no graph, same treatment chat gives past turns. */}
                {completedTurns.map((t) => (
                  <div key={t.id} className="flex flex-col gap-4">
                    <div className="flex flex-col items-end gap-1.5">
                      <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-request px-4 py-2.5 text-[15px] leading-relaxed text-ink">
                        {t.query}
                      </p>
                      <CopyRequest text={t.query} className="pr-1" />
                    </div>
                    <div>
                      <RenderedMarkdown text={t.finalAnswer} />
                      <CitationList citations={t.citations} />
                      {/*
                        ⚠️ COPY ONLY, NO REGENERATE, ON AN EARLIER TURN.
                        Classic offers Reload on every answer because
                        assistant-ui BRANCHES — the old answer is kept
                        and you can step back to it. Nothing here
                        branches, so re-running turn 2 of 5 would leave
                        turns 3-5 answering a question that no longer
                        has that answer. Council draws the same line
                        with canAct={isLast}.
                      */}
                      <AnswerActions>
                        <CopyAnswer text={t.finalAnswer} />
                      </AnswerActions>
                    </div>
                  </div>
                ))}

                <div className="flex flex-col items-end gap-1.5">
                  <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-request px-4 py-2.5 text-[15px] leading-relaxed text-ink">
                    {askedQuery}
                  </p>
                  <CopyRequest text={askedQuery} className="pr-1" />
                </div>

                {/**
                 * ⚠️ IT STANDS DOWN AT THE FIRST TOKEN, NOT AT THE LAST.
                 *
                 * Collapsing when the answer COMPLETED moved everything
                 * below it up by 160px — measured — at the one moment
                 * the reader is deep in the text. Collapsing when the
                 * text STARTS spends that same movement on an empty
                 * answer area, where it costs nothing, and the answer
                 * then grows downward from a fixed top edge and never
                 * moves again.
                 *
                 * It is also the rule the other two modes already
                 * follow: the loading UI steps aside the instant there
                 * is an answer to read.
                 */}
                <RunGraph
                  nodeStatuses={nodeStatuses}
                  collapsed={Boolean(finalAnswer || streamingText)}
                />

                {error && (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-raised px-4 py-3 text-sm text-ink">
                    <CircleAlert className="h-4 w-4 shrink-0 text-danger" aria-hidden />
                    {error}
                  </div>
                )}

                {finalAnswer ? (
                  <div>
                    <RenderedMarkdown text={finalAnswer} />
                    <CitationList citations={citations} />
                    <AnswerActions>
                      <CopyAnswer text={finalAnswer} />
                      {/* The latest answer is the only one that can be
                          re-run without orphaning the turns below it. */}
                      <RegenerateAnswer
                        disabled={running}
                        onClick={() => run({ question: askedQuery, replace: true })}
                      />
                    </AnswerActions>
                  </div>
                ) : streamingText ? (
                  <RenderedMarkdown text={streamingText} running />
                ) : running ? (
                  <AnswerPending nodeStatuses={nodeStatuses} />
                ) : null}
              </>
            ) : (
              /*
               * ⚠️ ONE CENTRED COLUMN FOR EVERY PRE-CONVERSATION STATE,
               * the shape Council already uses. The gates, the plan
               * check and the hero were siblings of a composer docked
               * at the bottom, so the words sat centred while the
               * composer sat low — and it jumped on the first ask.
               */
              <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col items-center justify-center gap-8 px-4 py-10">
            {!signedIn ? (
              <div className="flex items-center justify-center">
                <Gate
                  icon={Lock}
                  title={t("agentic.gate.signIn.title", "Sign in to use Agentic Chat")}
                  body={t("agentic.gate.signIn.body", "Agentic Chat is for signed-in {{appName}} members on Pro and above.", { appName: APP_NAME })}
                  action={
                    <button
                      type="button"
                      onClick={() => requireSignIn()}
                      className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
                    >
                      {t("agentic.gate.signIn.action", "Sign in")}
                    </button>
                  }
                />
              </div>
            ) : planStatus === "loading" || planStatus === "idle" ? (
              <div className="flex items-center justify-center">
                <p className="text-sm text-faint">{t("agentic.gate.checkingPlan", "Checking your plan…")}</p>
              </div>
            ) : planStatus === "error" ? (
              <div className="flex items-center justify-center">
                <PlanCheckFailed reload={reloadPlan} />
              </div>
            ) : !allowed ? (
              <div className="flex items-center justify-center">
                <Gate
                  icon={Lock}
                  title={t("agentic.gate.pro.title", "Agentic Chat is a Pro feature")}
                  body={t("agentic.gate.pro.body", "Agentic Chat is available to members on the Pro plan and above.")}
                  action={
                    <a
                      href={SUBSCRIPTION_PATH}
                      className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover"
                    >
                      {t("agentic.gate.pro.action", "View Plans")}
                    </a>
                  }
                />
              </div>
            ) : !askedQuery ? (
              <div className="flex flex-col items-center justify-center gap-6 text-center">
                <div className="flex flex-col items-center gap-3">
                  <AgenticChatIcon className="h-8 w-8 text-muted" />
                  <h1 className="font-display text-3xl font-medium tracking-tight text-ink sm:text-4xl">
                    {t("agentic.hero.title", "Ask a question. Watch the agents work together.")}
                  </h1>
                  <p className="mx-auto max-w-md text-balance text-[15px] leading-relaxed text-muted">
                    {t(
                      "agentic.hero.body",
                      "A router selects the specialist agents your question needs. They research in parallel, and their findings are combined into a single answer.",
                    )}
                  </p>
                </div>
              </div>
            ) : null}
                {composerBlock}
              </div>
            )}
          </div>
        </div>

        {dockComposer ? (
          <div className="shrink-0 bg-canvas">{composerBlock}</div>
        ) : null}
      </div>
    </AppShell>
  );
}

/**
 * The answer slot before the first delta.
 *
 * ⚠️ IT NAMES THE STEP; IT DOES NOT LIST THE STEPS. The graph above
 * already draws every node and its state, and a second list of the same
 * things underneath would be two descriptions of one wait. What was
 * missing was any WORD at all down here: this slot was four grey bars
 * while the graph said "Writing the answer", so the part of the screen
 * the reader was watching for the answer said nothing about it.
 *
 * The label comes from agenticStage, which reads the same node statuses
 * the graph does, so the line and the graph cannot disagree — and falls
 * back to Classic's own wording when no node is running yet.
 */
function AnswerPending({ nodeStatuses }) {
  const stage = agenticStage({ nodes: AGENTIC_CHAT_NODES, statuses: nodeStatuses });
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-raised px-4 py-4">
      <span className="inline-flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-hidden />
        {stage.label}
      </span>
      <SkeletonLines lines={4} />
    </div>
  );
}

function Gate({ icon: Icon, title, body, action }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-line bg-raised px-5 py-5">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 text-ink" />
        <h2 className="text-base font-medium text-ink">{title}</h2>
      </div>
      <p className="max-w-prose text-sm text-muted">{body}</p>
      {action}
    </div>
  );
}
