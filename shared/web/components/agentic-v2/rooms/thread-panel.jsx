"use client";

/**
 * A reply thread (plan §3.7, R3): the first message, its replies (live),
 * and a composer that replies in the thread. An agent asked here answers
 * here. Closing the panel lets the room forget the replies (memory).
 */

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { memberForAuthor } from "@/lib/agentic-v2/rooms/room-state";
import { MessageRow, useMentionClicks } from "./message-list";
import { RoomComposer } from "./room-composer";
import { SidePanel } from "./side-panel";

export function ThreadPanel({ parentId, state, roomId, actions, upload, onClose, onMention, running, stopping }) {
  const { t } = useTranslation("agents");
  const { openThread, closeThread } = actions;
  useEffect(() => {
    openThread(parentId);
    return () => closeThread(parentId);
  }, [parentId, openThread, closeThread]);

  const parent = state.byId[parentId];
  const replies = state.replies[parentId] || [];
  const { members, cardStates } = state;
  const onClick = useMentionClicks(onMention);
  const rowProps = { members, roomId, inThread: true, onPin: actions.pin, onRetry: actions.retry, onDiscard: actions.discard, onDelete: actions.removeMessage };

  return (
    <SidePanel title={t("rooms.thread.title", "Thread")} onClose={onClose} testId="thread-panel">
      <div className="flex-1 px-1 py-2" onClick={onClick}>
        {parent ? (
          <ol className="border-b border-line pb-2">
            <MessageRow message={parent} member={memberForAuthor(members, parent.author)} cardStates={cardStates} {...rowProps} />
          </ol>
        ) : null}
        <p className="px-4 py-2 text-xs text-faint">{t("rooms.thread.replyCount", { count: replies.length, defaultValue_one: "{{count}} reply", defaultValue_other: "{{count}} replies" })}</p>
        <ol className="flex flex-col" aria-label={t("rooms.thread.repliesLabel", "Replies")} aria-live="polite">
          {replies.map((id) => {
            const m = state.byId[id];
            return m ? <MessageRow key={id} message={m} member={memberForAuthor(members, m.author)} cardStates={m.cards?.length ? cardStates : undefined} {...rowProps} /> : null;
          })}
        </ol>
      </div>
      <div className="sticky bottom-0 border-t border-line bg-raised pt-3">
        <RoomComposer compact members={members} upload={upload} running={running} stopping={stopping} onStop={actions.stop} placeholder={t("rooms.thread.placeholder", "Reply in the thread…")} onSend={(text, opts) => actions.send(text, { ...opts, parent_message_id: parentId })} />
      </div>
    </SidePanel>
  );
}
