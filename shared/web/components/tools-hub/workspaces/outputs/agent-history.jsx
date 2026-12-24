"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { assistantView, createThreadController } from "@/lib/agentic-v2/thread-controller";
import { Markdown } from "../parts/markdown";
import { GoneMedia } from "../parts/result-bits";
import { AgentOutput, threadHref } from "./agent-output";

const NO_STATE = { turns: [] };
const noSubscribe = () => () => {};
const noSnapshot = () => NO_STATE;

/**
 * The tool run's turn: the thread's first. Carrying on in the chat adds turns after it;
 * past one page of messages the first is not loaded, and the saved text stands in.
 */
const toolTurn = (state) => (Number.isInteger(state.nextBeforeSeq) ? null : (state.turns[0] ?? null));

/**
 * A saved agent-tool run. The thread Agentic Chat keeps is loaded again (read only here),
 * so its result shows with the chat's own cards, exactly as it finished. When the thread
 * is gone or cannot be loaded, the text saved with the entry shows instead.
 * `makeKit()` gives the chat's {client, repo} (agent-workspace.jsx).
 */
export function AgentHistoryView({ entry, makeKit }) {
  const { t } = useTranslation("tools");
  const [box, setBox] = useState(null);

  useEffect(() => {
    const { client, repo } = makeKit();
    const controller = createThreadController({ client, repo, mode: "synced", threadId: entry.threadId });
    let live = true;
    Promise.resolve().then(() => live && setBox({ controller, client }));
    controller.load(entry.threadId);
    return () => {
      live = false;
      controller.dispose();
    };
  }, [entry.threadId, makeKit]);

  const controller = box?.controller ?? null;
  const state = useSyncExternalStore(controller ? controller.subscribe : noSubscribe, controller ? controller.getSnapshot : noSnapshot, noSnapshot);

  // load() marks the state loading before its first await, so a box always starts out loading.
  if (!box || state.loading) {
    return (
      <p className="ws-working" role="status">
        <span className="ws-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        {t("tools:agent.opening", "Opening this run")}
      </p>
    );
  }

  const turn = state.error ? null : toolTurn(state);
  const view = turn && (turn.stored || turn.runIds?.length) ? assistantView(state, turn) : null;
  if (view && (view.text || view.cards?.length)) {
    return <AgentOutput view={view} turnId={turn.id} threadId={entry.threadId} controller={controller} client={box.client} />;
  }

  const gone = state.error?.code === "thread_not_found";
  const text = entry.run?.texts?.find((t) => t.trim()) ?? "";
  return (
    <div className="ws-result ws-agent">
      <GoneMedia>{gone ? t("tools:agent.chatDeleted", "This run’s chat was deleted, so only its saved text is shown.") : t("tools:agent.notLoaded", "The full result couldn’t be loaded, so its saved text is shown.")}</GoneMedia>
      {text ? <Markdown text={text} running={false} /> : null}
      {gone ? null : (
        <div className="ws-actions">
          <a className="ws-btn ws-btn-dk ws-btn-sm" href={threadHref(entry.threadId)}>
            <MessageSquare className="h-4 w-4" aria-hidden /> {t("tools:result.continue", "Continue in chat")}
          </a>
        </div>
      )}
    </div>
  );
}
