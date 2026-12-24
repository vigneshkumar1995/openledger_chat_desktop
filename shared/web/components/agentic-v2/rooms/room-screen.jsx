"use client";

/**
 * A team room (plan §3.7): header with the team and the panel buttons,
 * pin bar, messages, one octopus line per working agent, system notices,
 * the composer, and the thread / members / board panels (a column beside
 * the messages on a wide screen, a sheet on a phone).
 * ------------------------------------------------------------------
 * Same gates as the rest of v2: signed in, Pro and above. The page hides
 * all of this unless NEXT_PUBLIC_AGENTIC_ROOMS=1.
 *
 * Accessibility: a polite live region reads each new message from an
 * agent (name and the start of the text); mentions are real links (they
 * open the member here, and work as links on a reload); the composer's
 * `@` list is a keyboard combobox; panels take and return focus.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { KanbanSquare, Lock, Pin, Users, WifiOff, X } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { AppShell } from "@/components/layout/app-shell";
import { useSendGate } from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { agenticPlanGate } from "@/lib/agentic-chat/eligibility";
import { PlanCheckFailed } from "../plan-check";
import { useIsClient } from "@/lib/use-is-client";
import { createRunClient } from "@/lib/agentic-v2/run-client";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { checkFile, checkImage, classifyFile, imageType, isImageFile, uploadErrorText } from "@/lib/agentic-v2/files";
import { hasActiveTurns, latestPins, memberForAuthor, workingAgents } from "@/lib/agentic-v2/rooms/room-state";
import { CardActionsContext } from "../cards/card-actions";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { Avatar } from "./avatar";
import { BoardPanel } from "./board-panel";
import { MembersPanel } from "./members-panel";
import { MessageList, WorkingLines } from "./message-list";
import { OctoMark } from "./octo";
import { RoomComposer } from "./room-composer";
import { ThreadPanel } from "./thread-panel";
import { useRoom } from "./use-room";
import { tx } from "@/lib/i18n/translate";

export function RoomScreen({ roomId }) {
  const { t } = useTranslation("agents");
  const isClient = useIsClient();
  const { signedIn, requireSignIn } = useSendGate();
  const { displayPlan, status, reload } = useUserPlan();
  const gate = agenticPlanGate(status, displayPlan);
  let body;
  if (!isClient) body = null;
  else if (!signedIn) body = <Gate title={t("rooms.gate.signInTitle", "Sign in to continue")} action={<button type="button" className={cta} onClick={() => requireSignIn()}>{t("rooms.gate.signIn", "Sign in")}</button>} />;
  else if (gate === "checking") body = <p className="py-16 text-center text-sm text-faint">{t("rooms.gate.checking", "Checking your plan…")}</p>;
  else if (gate === "error") body = <PlanCheckFailed reload={reload} />;
  else if (gate === "denied") body = <Gate title={t("rooms.gate.proTitle", "Team chats are a Pro feature")} action={<a className={cta} href={SUBSCRIPTION_PATH}>{t("rooms.gate.viewPlans", "View Plans")}</a>} />;
  else body = <RoomView key={roomId} roomId={roomId} />;
  return (
    <AppShell>
      <div className="relative flex h-full min-h-0 flex-col bg-canvas" data-testid="room-screen">
        {body}
      </div>
    </AppShell>
  );
}

const cta = "rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover";

function Gate({ title, action }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <Lock className="h-7 w-7 text-muted" aria-hidden />
      <h2 className="font-display text-xl font-medium text-ink">{title}</h2>
      {action}
    </div>
  );
}

const repo = createStudioRepository();

/** The room itself. `api` and `createEvents` are injectable for tests. */
export function RoomView({ roomId, api, createEvents, runClient: injectedRunClient }) {
  const { t } = useTranslation("agents");
  const router = useRouter();
  const params = useSearchParams();
  const room = useRoom(roomId, { api, createEvents });
  const { state, status, error, clearError, stopping, actions, dispatch } = room;
  const [panel, setPanel] = useState(null); // {kind:"thread", id} | {kind:"members", focus?} | {kind:"board"}
  const runClient = useMemo(() => injectedRunClient || createRunClient(), [injectedRunClient]);

  // A mention link opened on its own (`?member=handle`) opens that member.
  const memberParam = params?.get("member") || null;
  const [seenParam, setSeenParam] = useState(null);
  if (memberParam !== seenParam) {
    // Adjusting state to a new URL during render (no effect, no extra pass).
    setSeenParam(memberParam);
    if (memberParam) setPanel({ kind: "members", focus: memberParam.toLowerCase() });
  }

  const openMember = useCallback((handle) => setPanel({ kind: "members", focus: handle }), []);
  const openThread = useCallback((id) => setPanel({ kind: "thread", id }), []);
  const closePanel = useCallback(() => {
    setPanel(null);
    if (memberParam) router.replace(`${AGENTIC_CHAT_PATH}/rooms/${encodeURIComponent(roomId)}`);
  }, [memberParam, router, roomId]);

  const upload = useCallback(
    async (file) => {
      if (isImageFile(file)) {
        const problem = await checkImage(file, { synced: true });
        if (problem) throw new Error(problem);
        try {
          return await repo.uploadImage(file, { threadId: roomId, mime: imageType(file) });
        } catch (err) {
          throw new Error(uploadErrorText(err, { name: file.name, kind: "image" }));
        }
      }
      const problem = await checkFile(file);
      if (problem) throw new Error(problem);
      try {
        const out = await repo.uploadFile(file, { threadId: roomId, mime: classifyFile(file)?.mime });
        return { file_id: out?.id };
      } catch (err) {
        throw new Error(uploadErrorText(err, { name: file.name, kind: "file" }));
      }
    },
    [roomId],
  );

  // Approval cards render unchanged; a decision goes to the run that staged it.
  // The messages are read through a ref, so this value (and every card under
  // it) doesn't change on each new message.
  const messagesRef = useRef(state);
  useEffect(() => {
    messagesRef.current = state;
  }, [state]);
  const cardActions = useMemo(
    () => ({
      decide: async (runId, approvalId, decision, opts) => {
        try {
          await runClient.decide(runId, approvalId, decision, undefined, opts);
        } catch (err) {
          if (err?.code === "price_changed") return { price_changed: typeof err.body?.cost_usd === "number" ? err.body.cost_usd : null };
          if (err?.code === "invalid_edits") return { invalid_edits: err.message || null };
          // Expired while it waited: the card says so itself (as in a chat), no notice needed.
          if (err?.code === "expired" || err?.code === "approval_not_found") return { expired: err.code };
          dispatch({ type: "notice", text: err?.message || tx("agents:rooms.errors.decision", "Could not record your decision.") });
          return null;
        }
        const { top, byId, replies } = messagesRef.current;
        for (const id of [...top, ...Object.values(replies).flat()]) {
          const m = byId[id];
          const card = m?.cards?.find((c) => (c.data?.approval_id || c.id) === approvalId);
          if (card) dispatch({ type: "card.state", key: `${m.id}:${card.id}`, state: decision });
        }
        return null;
      },
      setApprovalLimit: (usd) => runClient.setPreferences({ approval_usd: usd }),
      // R1 media cards (job progress, own-confirm price, image versions).
      media: agenticApi(),
      mode: "synced",
      threadId: roomId,
    }),
    [runClient, roomId, dispatch],
  );

  const { turns, pins: pinMap } = state;
  const working = useMemo(() => workingAgents({ turns }), [turns]);
  const running = hasActiveTurns(state);
  const pins = useMemo(() => latestPins({ pins: pinMap }), [pinMap]);
  const agents = state.members.filter((m) => m.kind !== "user");

  // Live region: each new message from an agent (or a notice), read once.
  // What was already there when the room opened is not read out.
  const [announce, setAnnounce] = useState("");
  const lastAnnounced = useRef(undefined);
  const lastTop = state.top[state.top.length - 1];
  useEffect(() => {
    if (!state.loaded) return;
    const m = lastTop ? state.byId[lastTop] : null;
    if (lastAnnounced.current === undefined) {
      lastAnnounced.current = m?.id ?? null;
      return;
    }
    if (!m || m.author?.kind === "user" || lastAnnounced.current === m.id) return;
    lastAnnounced.current = m.id;
    const who = m.author?.kind === "system" ? t("rooms.messages.notice", "Notice") : memberForAuthor(state.members, m.author)?.name || m.author?.name || t("rooms.live.anAgent", "An agent");
    setAnnounce(t("rooms.live.announce", "{{who}}: {{text}}", { who, text: String(m.text || "").slice(0, 140) }));
  }, [state.loaded, lastTop, state.byId, state.members, t]);

  if (status === "gone") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center" data-testid="room-gone">
        <h2 className="font-display text-xl font-medium text-ink">{t("rooms.gone.title", "This team chat no longer exists")}</h2>
        <a className={cta} href={AGENTIC_CHAT_PATH}>
          {t("rooms.gone.back", "Back to Agentic Chat")}
        </a>
      </div>
    );
  }

  const offline = status === "reconnecting" || status === "unauthenticated";

  return (
    <CardActionsContext.Provider value={cardActions}>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 pl-4 pr-16" data-testid="room-header">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate font-display text-lg font-medium text-ink">{state.room?.title || t("rooms.header.fallbackTitle", "Team chat")}</h1>
              <div className="flex -space-x-1.5" aria-label={t("rooms.header.agentCount", { count: agents.length, defaultValue_one: "{{count}} agent", defaultValue_other: "{{count}} agents" })}>
                {agents.slice(0, 6).map((m) => (
                  <span key={m.id} className="rounded-full ring-2 ring-canvas" title={`${m.name} (@${m.handle})`}>
                    <Avatar size="sm" author={{ kind: "agent", is_octo: m.is_octo }} member={m} />
                  </span>
                ))}
              </div>
              {offline ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-selected px-2 py-0.5 text-[11px] text-muted" role="status">
                  <WifiOff className="h-3 w-3" aria-hidden /> {status === "unauthenticated" ? t("rooms.header.signInAgain", "Sign in again to see new messages") : t("rooms.header.reconnecting", "Reconnecting…")}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              <HeaderButton icon={KanbanSquare} label={t("rooms.board.title", "Board")} active={panel?.kind === "board"} onClick={() => setPanel(panel?.kind === "board" ? null : { kind: "board" })} />
              <HeaderButton icon={Users} label={t("rooms.members.title", "Members")} active={panel?.kind === "members"} onClick={() => setPanel(panel?.kind === "members" ? null : { kind: "members" })} />
            </div>
          </header>

          {pins.length ? (
            <div className="flex items-center gap-2 overflow-x-auto border-b border-line px-4 py-1.5" aria-label={t("rooms.header.pinnedMessages", "Pinned messages")} data-testid="pin-bar">
              <Pin className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
              {pins.map((p) => (
                <button key={p.id} type="button" onClick={() => openThread(p.id)} className="max-w-[16rem] shrink-0 truncate rounded-full border border-line px-2.5 py-0.5 text-xs text-muted hover:bg-selected hover:text-ink" title={p.text}>
                  {p.text || t("rooms.header.pinnedMessage", "Pinned message")}
                </button>
              ))}
            </div>
          ) : null}

          <MessageList
            state={state}
            roomId={roomId}
            onOpenThread={openThread}
            onPin={actions.pin}
            onRetry={actions.retry}
            onDiscard={actions.discard}
            onDelete={actions.removeMessage}
            onLoadOlder={actions.loadOlder}
            onJumpLatest={actions.loadLatest}
            onMention={openMember}
            followKey={working.length + state.notices.length}
            empty={<EmptyRoom agents={agents} />}
            footer={
              <>
                <WorkingLines turns={working} members={state.members} />
                {state.notices.map((n) => (
                  <div key={n.id} className="mx-4 my-1 flex items-start justify-between gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm text-ink" role="status" data-testid="room-live-notice">
                    <span>{n.text}</span>
                    <button type="button" aria-label={t("rooms.dismiss", "Dismiss")} onClick={() => dispatch({ type: "notice.dismiss", id: n.id })} className="text-muted hover:text-ink">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </>
            }
          />

          {error ? (
            <div role="alert" className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-2 text-sm" data-testid="room-error">
              <span className="text-ink">{error}</span>
              <button type="button" className="text-xs text-muted hover:text-ink" onClick={clearError}>
                {t("rooms.dismiss", "Dismiss")}
              </button>
            </div>
          ) : null}

          <RoomComposer members={state.members} onSend={actions.send} onStop={actions.stop} running={running} stopping={stopping} upload={upload} />
          <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="room-live-region">
            {announce}
          </div>
        </div>

        {panel?.kind === "thread" ? <ThreadPanel parentId={panel.id} state={state} roomId={roomId} actions={actions} upload={upload} onClose={closePanel} onMention={openMember} running={running} stopping={stopping} /> : null}
        {panel?.kind === "members" ? <MembersPanel roomId={roomId} members={state.members} api={room.api} focusHandle={panel.focus || null} onChanged={actions.loadMembers} onClose={closePanel} /> : null}
        {panel?.kind === "board" ? <BoardPanel roomId={roomId} state={state} api={room.api} dispatch={dispatch} reload={actions.loadTasks} onOpenThread={openThread} onClose={closePanel} /> : null}
      </div>
    </CardActionsContext.Provider>
  );
}

function HeaderButton({ icon: Icon, label, onClick, active }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition ${active ? "bg-selected text-ink" : "text-muted hover:bg-selected hover:text-ink"}`}>
      <Icon className="h-4 w-4" aria-hidden /> <span className="hidden sm:inline">{label}</span>
      <span className="sr-only sm:hidden">{label}</span>
    </button>
  );
}

/** The empty room: who's here and how to talk to them (the short user guide, plan §4). */
function EmptyRoom({ agents }) {
  const { t } = useTranslation("agents");
  const others = agents.filter((m) => !m.is_octo);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-3 px-4 py-12 text-center" data-testid="room-empty">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-[#ff5500]/10" aria-hidden>
        <OctoMark size={30} />
      </span>
      <h2 className="font-display text-2xl font-medium tracking-tight text-ink">{t("rooms.empty.title", "Your team is here")}</h2>
      <ul className="mt-1 flex flex-col gap-1.5 text-left text-sm text-muted">
        <li>
          <Trans t={t} i18nKey="rooms.empty.write" defaults="<b>Just write</b> and HeyOpen, the lead, answers — or plans a bigger job and shares it out on the board." components={{ b: <span className="text-ink" /> }} />
        </li>
        <li>
          {others[0]?.handle ? (
            <Trans t={t} i18nKey="rooms.empty.mentionExample" defaults="<b>Type @</b> to ask one agent (like @{{handle}}), or <b>@all</b> to ask everyone." values={{ handle: others[0].handle }} components={{ b: <span className="text-ink" /> }} />
          ) : (
            <Trans t={t} i18nKey="rooms.empty.mention" defaults="<b>Type @</b> to ask one agent, or <b>@all</b> to ask everyone." components={{ b: <span className="text-ink" /> }} />
          )}
        </li>
        <li>
          <Trans t={t} i18nKey="rooms.empty.anyone" defaults="Turn on <b>Anyone</b> to let the first free agent take a question." components={{ b: <span className="text-ink" /> }} />
        </li>
        <li>{t("rooms.empty.threads", "Replies to a message open a thread on the side. Pin decisions so every agent keeps them in mind.")}</li>
        <li>
          <Trans t={t} i18nKey="rooms.empty.stop" defaults="<b>Stop</b> halts every agent at once." components={{ b: <span className="text-ink" /> }} />
        </li>
      </ul>
    </div>
  );
}
