"use client";

import { useMemo } from "react";
import { MessageSquare, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StepTimeline } from "@/components/agentic-v2/step-timeline";
import { CardView } from "@/components/agentic-v2/cards/registry";
import { CardActionsContext, useCardActions } from "@/components/agentic-v2/cards/card-actions";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { Markdown } from "../parts/markdown";
import { ErrorBanner } from "../parts/result-bits";

export const threadHref = (threadId) => `/agentic-chat/${encodeURIComponent(threadId)}`;

/** Cancels the run with the chat's cancel endpoint. */
export function StopButton({ controller }) {
  const { t } = useTranslation("tools");
  return (
    <button type="button" className="ws-btn ws-btn-sm" onClick={() => controller.cancel()}>
      <Square className="h-3.5 w-3.5" aria-hidden /> {t("tools:agent.stop", "Stop")}
    </button>
  );
}

/** One Agentic Chat run on the tool page: steps, the streamed answer, the chat's own result cards, Stop and Continue. */
export function AgentOutput({ view, turnId, threadId, controller, client }) {
  const { t } = useTranslation("tools");
  const base = useCardActions();
  const running = Boolean(view.running);
  const actions = useMemo(
    () => ({
      ...base,
      decide: (runId, approvalId, decision, opts) => controller.decide(runId, approvalId, decision, opts),
      getDocument: client.getDocument ? (id) => client.getDocument(id) : null,
      mode: "synced",
      running,
      threadId,
    }),
    [base, controller, client, running, threadId],
  );
  const cards = (view.cards || []).filter((c) => c.kind !== "error");
  const failed = !running && Boolean(view.error) && !view.cancelled;

  return (
    <div className="ws-result ws-agent">
      {view.timeline?.length ? (
        <StepTimeline items={view.timeline} running={running} usage={view.usage} progress={view.progress} startedAt={view.startedAt} endedAt={view.endedAt} />
      ) : null}
      {view.text ? <Markdown text={view.text} running={running} /> : null}
      {cards.length ? (
        <CardActionsContext.Provider value={actions}>
          <div className="ws-agent-cards">
            {cards.map((card) => (
              <CardView key={`${card.kind}:${card.id}`} card={card} turnId={turnId} streaming={running} />
            ))}
          </div>
        </CardActionsContext.Provider>
      ) : null}
      {failed ? <ErrorBanner message={friendlyError(view.error, t("tools:agent.runFailed", "This run couldn't finish. Try again, or continue in the chat."))} /> : null}
      {view.cancelled ? (
        <p className="ws-note" role="status">
          {t("tools:agent.stopped", "Stopped.")}
        </p>
      ) : null}
      <div className="ws-actions">
        {running ? <StopButton controller={controller} /> : null}
        {!running && threadId ? (
          <a className="ws-btn ws-btn-dk ws-btn-sm" href={threadHref(threadId)}>
            <MessageSquare className="h-4 w-4" aria-hidden /> {t("tools:result.continue", "Continue in chat")}
          </a>
        ) : null}
      </div>
    </div>
  );
}
