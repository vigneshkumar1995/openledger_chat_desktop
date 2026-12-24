"use client";

/**
 * A team room's messages (plan §3.7): author avatar, name and colour,
 * mentions as links, attachments, cards (approval cards render with the
 * v2 card registry, unchanged), reply counts that open the thread panel,
 * pins, and the person's own unsent messages with Retry.
 * ------------------------------------------------------------------
 * ⚠️ WINDOWED. The reducer keeps at most 400 top-level messages; this
 * renders only the newest RENDER_STEP of them until "Show earlier" asks
 * for more, and each row is memoised on its own message object (which
 * keeps its identity until that message changes), so a live event or a
 * working-line update redraws one row, not the list. Rows also use
 * `content-visibility: auto`, so off-screen rows cost no layout.
 */

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Hash, MessageSquare, Pin, PinOff, RotateCw, Trash2, TriangleAlert, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { RenderedMarkdown } from "@/components/chat/rendered-markdown";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { linkMentionsMarkdown, splitMentions } from "@/lib/agentic-v2/rooms/mentions";
import { isLocalId, memberForAuthor } from "@/lib/agentic-v2/rooms/room-state";
import { CardView } from "../cards/registry";
import { FileChip } from "../composer";
import { Avatar } from "./avatar";
import { OctoLoader } from "./octo";

export const RENDER_STEP = 80;

export const memberHref = (roomId, handle) => `${AGENTIC_CHAT_PATH}/rooms/${encodeURIComponent(roomId)}?member=${encodeURIComponent(handle)}`;

const timeOf = (iso, locale) => {
  const d = iso ? new Date(iso) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) : "";
};

/** Clicks on a mention link open the member instead of reloading the page. */
export function useMentionClicks(onMention) {
  return useCallback(
    (e) => {
      const a = e.target?.closest?.("a[href]");
      if (!a) return;
      let url;
      try {
        url = new URL(a.getAttribute("href"), window.location.href);
      } catch {
        return;
      }
      const handle = url.searchParams.get("member");
      if (url.origin === window.location.origin && url.pathname.startsWith(`${AGENTIC_CHAT_PATH}/rooms/`) && handle) {
        e.preventDefault();
        onMention?.(handle);
      }
    },
    [onMention],
  );
}

function PersonText({ text, members, roomId }) {
  return (
    <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
      {splitMentions(text, members).map((seg, i) =>
        seg.type === "mention" ? (
          <a key={i} href={memberHref(roomId, seg.handle)} className="rounded px-0.5 font-medium text-accent hover:underline" data-mention={seg.handle}>
            {seg.text}
          </a>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </p>
  );
}

function Attachments({ items }) {
  const { t } = useTranslation("agents");
  if (!items?.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-2">
      {items.map((a, i) =>
        a.asset_id ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not a static asset
          <img key={a.asset_id} src={`/api/agentic/v2/assets/${encodeURIComponent(a.asset_id)}`} alt={a.name || t("rooms.messages.attachedImage", "Attached image")} loading="lazy" decoding="async" className="h-24 w-24 rounded-lg border border-line object-cover" />
        ) : a.file_id || a.name ? (
          <FileChip key={a.file_id || i} compact file={{ id: a.file_id, name: a.name || t("rooms.messages.file", "File"), kind: a.kind || null, status: a.status || "ready" }} />
        ) : a.preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview of an image being sent
          <img key={i} src={a.preview} alt={t("rooms.messages.sendingImage", "Image being sent")} className="h-24 w-24 rounded-lg border border-line object-cover opacity-70" />
        ) : null,
      )}
    </div>
  );
}

/**
 * One message. Memoised: it redraws only when its own message, member or
 * the handlers change.
 */
export const MessageRow = memo(function MessageRow({ message: m, member, members, roomId, inThread = false, cardStates, onOpenThread, onPin, onRetry, onDiscard, onDelete }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const author = m.author || {};
  const isPerson = author.kind === "user";
  const isSystem = author.kind === "system";
  const local = isLocalId(m.id);
  const name = isSystem ? t("rooms.messages.notice", "Notice") : isPerson ? t("rooms.messages.you", "You") : member?.name || author.name || t("rooms.messages.agent", "Agent");
  const handle = member?.handle || author.handle;
  const nameColor = !isPerson && !isSystem && member?.color ? { color: member.color } : undefined;

  if (isSystem) {
    return (
      <li className="flex justify-center px-4 py-1.5" data-testid="room-notice" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 40px" }}>
        <p className="max-w-xl rounded-full border border-line bg-raised px-3 py-1 text-center text-xs text-muted">{m.text}</p>
      </li>
    );
  }

  return (
    <li
      className={`group relative flex gap-3 rounded-xl px-3 py-2 transition hover:bg-selected/40 ${m.pending ? "opacity-60" : ""}`}
      data-testid="room-message"
      data-message-id={m.id}
      data-author={author.kind}
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 72px" }}
    >
      <Avatar author={author} member={member} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-semibold text-ink" style={nameColor}>
            {name}
          </span>
          {handle && !isPerson ? <span className="text-xs text-faint">@{handle}</span> : null}
          {m.created_at && !local ? <time className="text-xs text-faint" dateTime={m.created_at}>{timeOf(m.created_at, locale)}</time> : null}
          {m.shared_request ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-px text-[11px] font-medium text-accent" title={t("rooms.messages.sharedRequest", "Asked to anyone in the team")}>
              <Users className="h-3 w-3" aria-hidden /> {t("rooms.anyone", "Anyone")}
            </span>
          ) : null}
          {m.claimed_by?.handle ? <span className="text-[11px] text-faint">{t("rooms.messages.takenBy", "taken by @{{handle}}", { handle: m.claimed_by.handle })}</span> : null}
          {m.pinned ? <Pin className="h-3 w-3 text-accent" aria-label={t("rooms.messages.pinned", "Pinned")} /> : null}
          {m.edited_at ? <span className="text-[11px] text-faint">{t("rooms.messages.edited", "(edited)")}</span> : null}
        </div>
        {m.text ? (
          isPerson ? (
            <PersonText text={m.text} members={members} roomId={roomId} />
          ) : (
            <div className="text-[15px] leading-relaxed text-ink">
              <RenderedMarkdown text={linkMentionsMarkdown(m.text, members, (h) => memberHref(roomId, h))} />
            </div>
          )
        ) : null}
        <Attachments items={m.attachments} />
        {m.cards?.length ? (
          <div className="mt-2 flex flex-col gap-2">
            {m.cards.map((card, i) => {
              const decided = cardStates?.[`${m.id}:${card.id ?? i}`];
              const shown = decided ? { ...card, state: decided } : card;
              return <CardView key={card.id ?? i} card={shown} turnId={m.id} streaming={false} />;
            })}
          </div>
        ) : null}
        {m.failed ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" role="alert">
            <span className="inline-flex items-center gap-1 text-danger">
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> {m.failed}
            </span>
            <button type="button" className="inline-flex items-center gap-1 font-medium text-accent hover:underline" onClick={() => onRetry?.(m.idem_key)}>
              <RotateCw className="h-3 w-3" aria-hidden /> {t("common:actions.retry", "Retry")}
            </button>
            <button type="button" className="text-muted hover:text-ink" onClick={() => onDiscard?.(m.idem_key)}>
              {t("rooms.messages.discard", "Discard")}
            </button>
          </div>
        ) : null}
        {!inThread && !local && m.reply_count > 0 ? (
          <button type="button" onClick={() => onOpenThread?.(m.id)} className="mt-1 inline-flex items-center gap-1 rounded-md px-1 text-xs font-medium text-accent hover:bg-selected" data-testid="reply-count">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden /> {t("rooms.thread.replyCount", { count: m.reply_count, defaultValue_one: "{{count}} reply", defaultValue_other: "{{count}} replies" })}
          </button>
        ) : null}
      </div>
      {!local ? (
        <div className="absolute right-2 top-1 flex gap-0.5 rounded-lg border border-line bg-raised p-0.5 opacity-0 shadow-sm transition focus-within:opacity-100 group-hover:opacity-100">
          {!inThread ? (
            <RowAction label={t("rooms.messages.replyInThread", "Reply in thread")} onClick={() => onOpenThread?.(m.id)}>
              <Hash className="h-3.5 w-3.5" />
            </RowAction>
          ) : null}
          <RowAction label={m.pinned ? t("rooms.messages.unpin", "Unpin") : t("rooms.messages.pin", "Pin")} onClick={() => onPin?.(m.id, !m.pinned)}>
            {m.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </RowAction>
          {isPerson ? (
            <RowAction label={t("common:actions.delete", "Delete")} onClick={() => onDelete?.(m.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </RowAction>
          ) : null}
        </div>
      ) : null}
    </li>
  );
});

function RowAction({ label, onClick, children }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-selected hover:text-ink">
      {children}
    </button>
  );
}

/** One octopus line per working agent: "Researcher  Reading 3 pages…". */
export const WorkingLines = memo(function WorkingLines({ turns, members }) {
  const { t } = useTranslation("agents");
  if (!turns.length) return null;
  return (
    <ul className="flex flex-col gap-1 px-4 py-1" aria-label={t("rooms.messages.working", "Agents at work")} data-testid="working-lines">
      {turns.map((turn) => {
        const member = (turn.assistant_id ? members.find((m) => m.assistant_id === turn.assistant_id) : null) || (turn.handle ? members.find((m) => m.handle === turn.handle) : null) || (!turn.assistant_id ? members.find((m) => m.is_octo) : null);
        const name = member?.name || (turn.handle ? `@${turn.handle}` : "HeyOpen");
        const label = turn.status === "queued" ? t("rooms.messages.queued", "Waiting for its turn") : turn.label || t("rooms.messages.thinking", "Thinking");
        return (
          <li key={turn.id} className="flex items-center gap-2 text-sm" data-testid="working-line" data-status={turn.status}>
            <OctoLoader size={16} />
            <span className="font-medium text-ink" style={member?.color && !member.is_octo ? { color: member.color } : undefined}>
              {name}
            </span>
            <span className="truncate text-muted">{label.replace(/[.…]+$/, "")}…</span>
          </li>
        );
      })}
    </ul>
  );
});

/**
 * The scrolling list. Sticks to the bottom while the reader is there;
 * keeps their place when they've scrolled up (and when older messages
 * are added above).
 */
export function MessageList({ state, roomId, onOpenThread, onPin, onRetry, onDiscard, onDelete, onLoadOlder, onJumpLatest, onMention, footer, followKey = 0, empty }) {
  const { t } = useTranslation("agents");
  const { top, byId, members, hasOlder, hasNewer, unseen, cardStates } = state;
  const [shown, setShown] = useState(RENDER_STEP);
  const scroller = useRef(null);
  const atBottom = useRef(true);
  const anchor = useRef(null); // {id, offset} kept across a prepend
  const onClick = useMentionClicks(onMention);

  const visible = top.slice(Math.max(0, top.length - shown));
  const hiddenLocal = top.length - visible.length;

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);

  // New rows at the end: follow them if the reader was at the bottom.
  const lastId = top[top.length - 1];
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current) {
      const row = el.querySelector(`[data-message-id="${CSS.escape(anchor.current.id)}"]`);
      if (row) el.scrollTop = row.offsetTop - anchor.current.offset;
      anchor.current = null;
      return;
    }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastId, top.length, followKey, shown]);

  // Opening the room: start at the bottom.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.loaded]);

  function keepPlace() {
    const el = scroller.current;
    const firstId = visible[0];
    const row = firstId && el?.querySelector(`[data-message-id="${CSS.escape(firstId)}"]`);
    if (row) anchor.current = { id: firstId, offset: row.offsetTop - el.scrollTop };
  }

  async function showEarlier() {
    keepPlace();
    if (hiddenLocal > 0) setShown((n) => n + RENDER_STEP);
    else {
      await onLoadOlder?.();
      setShown((n) => n + RENDER_STEP);
    }
  }

  return (
    <div ref={scroller} onScroll={onScroll} onClick={onClick} className="min-h-0 flex-1 overflow-y-auto" data-testid="room-scroller">
      <div className="mx-auto flex w-full max-w-3xl flex-col py-3">
        {hiddenLocal > 0 || hasOlder ? (
          <button type="button" onClick={showEarlier} className="mx-auto mb-2 rounded-full border border-line px-3 py-1 text-xs text-muted hover:bg-selected hover:text-ink" data-testid="show-earlier">
            {t("rooms.messages.showEarlier", "Show earlier messages")}
          </button>
        ) : null}
        {state.loaded && !top.length ? empty : null}
        <ol className="flex flex-col" aria-label={t("rooms.messages.listLabel", "Messages")}>
          {visible.map((id) => {
            const m = byId[id];
            if (!m) return null;
            return (
              <MessageRow
                key={id}
                message={m}
                member={memberForAuthor(members, m.author)}
                members={members}
                roomId={roomId}
                cardStates={m.cards?.length ? cardStates : undefined}
                onOpenThread={onOpenThread}
                onPin={onPin}
                onRetry={onRetry}
                onDiscard={onDiscard}
                onDelete={onDelete}
              />
            );
          })}
        </ol>
        {hasNewer ? (
          <button type="button" onClick={onJumpLatest} className="mx-auto mt-2 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-on-accent" data-testid="jump-latest">
            {unseen ? t("rooms.messages.jumpNew", { count: unseen, defaultValue_one: "{{count}} new — jump to latest", defaultValue_other: "{{count}} new — jump to latest" }) : t("rooms.messages.jumpLatest", "Jump to latest")}
          </button>
        ) : null}
        {footer}
      </div>
    </div>
  );
}
