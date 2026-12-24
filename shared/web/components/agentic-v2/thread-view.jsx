"use client";

/**
 * The message list: assistant-ui's thread primitives over the v2 runtime.
 * User bubbles show the question (and attached images); assistant
 * messages draw TurnBody from the `data-turn` part.
 */

import { useCallback, useMemo, useState } from "react";
import { MessagePrimitive, ThreadPrimitive, useAuiState } from "@assistant-ui/react";
import { AtSign, Globe, PencilLine } from "lucide-react";
import { pageChipLabel } from "@/lib/agentic-v2/embed";
import { presetMessageLabel } from "@/lib/agentic-v2/photo-styles";
import { MarkdownText } from "@/components/chat/markdown-text";
import { CopyRequest } from "@/components/chat/copy-request";
import { EditRequestButton, RequestEditor } from "@/components/chat/edit-request";
import { RequestImage } from "@/components/chat/request-image";
import { VideoSuggestionHandoff } from "@/components/chat/widgets/video-suggestion-widget";
import { useCardActions, useCardSend, useImageLabeler, useIsLastTurn } from "./cards/card-actions";
import { FileChip } from "./composer";
import { OpenAsSheet } from "./office/open-as-sheet";
import { useAgenticTurns, useControllerSelector, useThreadController } from "./runtime-provider";

const sameAttachmentSlice = (a, b) => a.turn === b.turn && a.allFiles === b.allFiles;
import { TurnBody } from "./turn-body";
import { useTranslation } from "react-i18next";

function TurnPart({ data }) {
  const { views, state } = useAgenticTurns();
  const view = views.get(data?.turnId);
  return <TurnBody view={view} turnId={data?.turnId} connection={state?.connection} />;
}

const Nothing = () => null;

function UserMessage() {
  // A gallery / photo-menu preset reads as words, not "@img2 animate: slow_zoom".
  const text = useAuiState((s) => (s.message?.content || []).map((p) => (p?.type === "text" ? p.text : "")).join(""));
  const preset = presetMessageLabel(text);
  /* Quick Chat's renderer, so a request is formatted exactly as it is
     there (bold, lists, code, widgets). No whitespace-pre-wrap: markdown
     (remark-breaks) already keeps single line breaks, and pre-wrap would
     add the source's blank lines on top of the block spacing. */
  const messageId = useAuiState((s) => s.message?.id);
  const turnId = typeof messageId === "string" ? messageId.replace(/:u$/, "") : null;
  const { editTurn } = useCardActions();
  const controller = useThreadController();
  const local = useControllerSelector(controller, (s) => Boolean(s.turns?.find((tr) => tr.id === turnId)?.local));
  const last = useIsLastTurn(turnId);
  const [editing, setEditing] = useState(false);
  /* Edit (user, 2026-12-17): the latest request, nothing running, words to
     edit (a gallery preset is a machine string, not the reader's words). */
  const canEdit = typeof editTurn === "function" && last && !local && !preset && Boolean(text.trim());
  if (editing && canEdit) {
    return (
      <MessagePrimitive.Root className="flex flex-col items-end gap-1.5" data-testid="user-message">
        <UserAttachments />
        <RequestEditor
          initialText={text}
          onCancel={() => setEditing(false)}
          onSubmit={(next) => {
            setEditing(false);
            editTurn(turnId, next);
          }}
        />
      </MessagePrimitive.Root>
    );
  }
  return (
    <MessagePrimitive.Root className="flex flex-col items-end gap-1.5" data-testid="user-message">
      <UserAttachments />
      <div className="max-w-[85%] break-words rounded-2xl bg-selected px-4 py-2.5 text-[15px] text-ink">
        {preset ? <span data-testid="preset-message">{preset}</span> : <MessagePrimitive.Parts components={{ Text: MarkdownText }} />}
      </div>
      <div className="flex items-center justify-end gap-0.5 pr-1">
        {canEdit ? <EditRequestButton onClick={() => setEditing(true)} /> : null}
        <UserMessageCopy text={preset || text} />
      </div>
    </MessagePrimitive.Root>
  );
}

/**
 * Quick Chat's copy control for a sent request: the words, or the
 * picture when there are no words. Attached pictures live on the turn,
 * not in the message (see UserAttachments).
 */
function UserMessageCopy({ text }) {
  const messageId = useAuiState((s) => s.message?.id);
  const turnId = typeof messageId === "string" ? messageId.replace(/:u$/, "") : null;
  const controller = useThreadController();
  const attachments = useControllerSelector(controller, (s) => s.turns?.find((tr) => tr.id === turnId)?.user?.attachments || NO_ATTACHMENTS);
  const images = useMemo(
    () => attachments.filter((a) => typeof a?.preview === "string" && a.preview).map((a) => ({ url: a.preview, mediaType: "image/png", name: a.name })),
    [attachments],
  );
  return <CopyRequest text={text} attachments={images} />;
}

const NO_ATTACHMENTS = [];

/** Attached images and files live on the turn, not in the message parts. */
function UserAttachments() {
  const { t } = useTranslation("agents");
  const { tagImage, mode } = useCardActions();
  const imageLabel = useImageLabeler();
  const messageId = useAuiState((s) => s.message?.id);
  const turnId = typeof messageId === "string" ? messageId.replace(/:u$/, "") : null;
  /* Only this turn and the file list: a streamed token in another turn
     changes neither, so this bubble does not redraw on every frame. */
  const controller = useThreadController();
  const { turn, allFiles } = useControllerSelector(controller, (s) => ({ turn: s.turns?.find((tr) => tr.id === turnId), allFiles: s.files }), sameAttachmentSlice);
  const state = { files: allFiles };
  const previews = (turn?.user?.attachments || []).filter((a) => a.preview);
  const files = turn?.user?.files || [];
  const docs = turn?.user?.docs || [];
  const page = turn?.user?.page || null;
  if (!previews.length && !files.length && !docs.length && !page) return null;
  const liveFiles = new Map((state?.files || []).map((f) => [f.id, f]));
  return (
    <div className="flex flex-wrap justify-end gap-2" data-testid="user-attachments">
      {previews.map((a, i) => {
        const label = a.asset_id ? imageLabel?.({ data: { asset_id: a.asset_id } }) : null;
        const taggable = mode === "synced" && a.asset_id && label && typeof tagImage === "function";
        const img = { asset_id: a.asset_id, label, src: a.preview };
        return (
          <figure key={a.asset_id || i} className="group relative" data-label={label || undefined}>
            {/* RequestImage: Quick Chat's sent picture, which opens the shared image viewer on click. */}
            <RequestImage src={a.preview} alt={a.name || t("threadView.attachedImage", "Attached image")} className="h-20 w-20 cursor-zoom-in rounded-xl border border-line object-cover" />
            {label ? <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium text-white">@{label}</span> : null}
            {taggable ? (
              <span className="absolute right-1 top-1 hidden gap-0.5 group-focus-within:flex group-hover:flex">
                <button type="button" aria-label={t("threadView.editImage", "Edit @{{label}}", { label })} title={t("threadView.editImage", "Edit @{{label}}", { label })} onClick={() => tagImage(img, { edit: true })} className="grid h-6 w-6 place-items-center rounded-md bg-black/60 text-white">
                  <PencilLine className="h-3 w-3" />
                </button>
                <button type="button" aria-label={t("threadView.useImage", "Use @{{label}}", { label })} title={t("threadView.useImage", "Use @{{label}}", { label })} onClick={() => tagImage(img, { edit: false })} className="grid h-6 w-6 place-items-center rounded-md bg-black/60 text-white">
                  <AtSign className="h-3 w-3" />
                </button>
              </span>
            ) : null}
          </figure>
        );
      })}
      {files.map((f) => {
        const file = { ...f, ...(liveFiles.get(f.id) || {}) };
        return (
          <span key={f.id} className="inline-flex flex-wrap items-center gap-1">
            <FileChip file={file} />
            {mode === "synced" ? <OpenAsSheet file={file} /> : null}
          </span>
        );
      })}
      {docs.map((d, i) => (
        <FileChip key={`doc:${i}`} file={{ id: `doc:${i}`, name: d.name, kind: "document", status: "ready" }} compact />
      ))}
      {page ? (
        <span className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-lg border border-line bg-raised px-2 py-1 text-xs text-ink" data-testid="user-page" title={page.url}>
          <Globe className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
          <span className="truncate">{pageChipLabel(page)}</span>
        </span>
      ) : null}
    </div>
  );
}

/** min-w-0: a wide table must not widen the message column (F20, see ANSWER_CLASS). */
export const ASSISTANT_ROOT_CLASS = "group flex w-full min-w-0 max-w-full flex-col gap-1.5";

function AssistantMessage() {
  return (
    <MessagePrimitive.Root className={ASSISTANT_ROOT_CLASS} data-testid="assistant-message">
      <MessagePrimitive.Parts components={{ Text: Nothing, data: { by_name: { turn: TurnPart } } }} />
    </MessagePrimitive.Root>
  );
}

const sameEarlier = (a, b) => a.more === b.more && a.busy === b.busy;

/** RW2-1: a long synced chat opens on its newest messages; this loads the page before them. */
function LoadEarlier() {
  const controller = useThreadController();
  const { more, busy } = useControllerSelector(controller, (s) => ({ more: Number.isInteger(s.nextBeforeSeq), busy: s.loadingEarlier === true }), sameEarlier);
  if (!more || typeof controller?.loadEarlier !== "function") return null;
  return (
    <div className="flex justify-center">
      <button type="button" disabled={busy} aria-busy={busy} onClick={() => controller.loadEarlier()} className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:bg-selected hover:text-ink disabled:opacity-60" data-testid="load-earlier">
        {busy ? "Loading…" : "Load earlier messages"}
      </button>
    </div>
  );
}

/**
 * `lead` renders above the messages (a Soul's opening line).
 * `fill` (the default) makes the thread take the screen's height and scroll.
 * `fill={false}` sizes it to its content, so the empty chat's welcome can sit
 * in the middle of the screen with the message box (agentic-v2-screen.jsx).
 * Only the classes change between the two: nothing remounts on the first send.
 */
export function ThreadView({ empty, fill = true, lead = null }) {
  const hasMessages = useControllerSelector(useThreadController(), (s) => (s.turns?.length ?? 0) > 0);
  return (
    <VideoHandoff>
    <ThreadPrimitive.Root className={fill ? "flex min-h-0 flex-1 flex-col" : "flex shrink-0 flex-col"}>
      <ThreadPrimitive.Viewport className={fill ? "min-h-0 flex-1 overflow-y-auto" : "shrink-0"} data-testid="thread-viewport">
        {hasMessages ? (
          <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 py-8">
            <LoadEarlier />
            {lead}
            <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage }} />
          </div>
        ) : (
          empty
        )}
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
    </VideoHandoff>
  );
}

/** What a `videosuggestion` card's Generate sends here (an ordinary message). */
export function videoRequestText(prompt) {
  return `Make a video: ${prompt}`;
}

/**
 * A `videosuggestion` card in an answer hands its prompt to this chat as a
 * message, instead of starting a Quick Chat media job this screen never
 * shows (see VideoSuggestionHandoff). The agent's own video flow then
 * proposes it, with its price, before anything is spent.
 *
 * A guest or a Free account gets no hand-off: the card then shows its own
 * Sign In (guest) or Upgrade (the video model is above Free) button.
 */
function VideoHandoff({ children }) {
  /* A function wherever a video can be made, even where this screen cannot
     send: trySend resolves false there, so the button simply stays as it is. */
  const { trySend } = useCardSend();
  const { videoGated } = useCardActions();
  const handoff = useCallback((prompt) => trySend(videoRequestText(prompt)), [trySend]);
  return <VideoSuggestionHandoff.Provider value={videoGated === true ? null : handoff}>{children}</VideoSuggestionHandoff.Provider>;
}
