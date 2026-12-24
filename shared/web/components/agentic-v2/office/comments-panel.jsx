"use client";

/**
 * Comments (R2 O3): on a block (documents) or a slide; reply, resolve,
 * reopen, delete your own. Studio keeps them with the version they were
 * made on and carries them to the next version while their block exists,
 * so the list is reloaded whenever the open version changes.
 *
 * "Ask the agent to address comments" builds a message naming the
 * document and listing the open comments (doc-model addressCommentsMessage)
 * and hands it to `onAsk`.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";
import { CheckCircle2, Loader2, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { BUTTON } from "../cards/card-shell";
import { LIMITS, commentThreads, openCountByBlock } from "./doc-model";

/** The sentences that name the target, one whole sentence per noun so each language can word it. */
const NOUN_TEXT = {
  block: {
    thisOne: msg("agents:office.commentsPanel.block.thisOne", "this block"),
    pick: msg("agents:office.commentsPanel.block.pick", "Pick a block to comment on it."),
    onlyThis: msg("agents:office.commentsPanel.block.onlyThis", "Only this block"),
    noneHere: msg("agents:office.commentsPanel.block.noneHere", "No comments on this block yet."),
    removed: msg("agents:office.commentsPanel.block.removed", "A block that was removed"),
  },
  slide: {
    thisOne: msg("agents:office.commentsPanel.slide.thisOne", "this slide"),
    pick: msg("agents:office.commentsPanel.slide.pick", "Pick a slide to comment on it."),
    onlyThis: msg("agents:office.commentsPanel.slide.onlyThis", "Only this slide"),
    noneHere: msg("agents:office.commentsPanel.slide.noneHere", "No comments on this slide yet."),
    removed: msg("agents:office.commentsPanel.slide.removed", "A slide that was removed"),
  },
};

export function useComments(api, docId) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!docId) return undefined;
    let alive = true;
    api
      .listComments(docId)
      .then((l) => alive && (setList(l), setError(null)))
      .catch(() => alive && (setList([]), setError(tx("agents:office.commentsPanel.error.load", "Could not load the comments."))));
    return () => {
      alive = false;
    };
  }, [api, docId]);

  const run = useCallback(async (fn, fail) => {
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err?.status === 403 ? tx("agents:office.commentsPanel.error.notYours", "Only the person who wrote that comment can do that.") : fail);
      return null;
    }
  }, []);

  const add = useCallback(
    (blockId, body, parentId) =>
      run(async () => {
        const c = await api.addComment(docId, { block_id: blockId, body, ...(parentId ? { parent_comment_id: parentId } : {}) });
        if (c) setList((cur) => [...(cur || []), c]);
        return c;
      }, tx("agents:office.commentsPanel.error.add", "Could not add the comment. Try again.")),
    [api, docId, run],
  );
  const patch = useCallback(
    (id, body, fail) =>
      run(async () => {
        const c = await api.updateComment(id, body);
        if (c) setList((cur) => (cur || []).map((x) => (x.id === id ? { ...x, ...c } : x)));
        return c;
      }, fail),
    [api, run],
  );
  const resolve = useCallback((id) => patch(id, { resolved: true }, tx("agents:office.commentsPanel.error.resolve", "Could not resolve it. Try again.")), [patch]);
  const reopen = useCallback((id) => patch(id, { resolved: false }, tx("agents:office.commentsPanel.error.reopen", "Could not reopen it. Try again.")), [patch]);
  const remove = useCallback(
    (id) =>
      run(async () => {
        await api.deleteComment(id);
        setList((cur) => (cur || []).filter((x) => x.id !== id && x.parent_comment_id !== id));
        return true;
      }, tx("agents:office.commentsPanel.error.delete", "Could not delete it. Try again.")),
    [api, run],
  );

  const threads = useMemo(() => commentThreads(list || []), [list]);
  const counts = useMemo(() => openCountByBlock(threads), [threads]);
  const openTotal = threads.filter((t) => !t.resolved_at).length;
  return { loading: list === null, threads, counts, openTotal, error, add, resolve, reopen, remove };
}

const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

function CommentBody({ c, onDelete }) {
  const { t } = useTranslation("agents");
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-[11px] text-faint">
        <span className="font-medium text-muted">{c.author || (c.mine === false ? t("office.commentsPanel.someone", "Someone") : t("office.commentsPanel.you", "You"))}</span>
        <span>· {when(c.created_at)}</span>
        {c.mine !== false ? (
          <button type="button" onClick={() => onDelete(c.id)} aria-label={t("office.commentsPanel.deleteComment", "Delete comment")} className="ml-auto grid h-5 w-5 place-items-center rounded text-faint hover:bg-selected hover:text-danger">
            <Trash2 className="h-3 w-3" aria-hidden />
          </button>
        ) : null}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-ink">{c.body}</p>
    </div>
  );
}

function Composer({ placeholder, onSend, autoFocus, testId }) {
  const { t } = useTranslation("agents");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const ok = await onSend(body);
    setBusy(false);
    if (ok) setText("");
  }
  return (
    <form onSubmit={send} className="flex flex-col gap-1.5" data-testid={testId}>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, LIMITS.comment))}
        placeholder={placeholder}
        rows={2}
        autoFocus={autoFocus}
        aria-label={placeholder}
        className="w-full resize-y rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink outline-none focus:border-accent"
      />
      <div className="flex justify-end">
        <button type="submit" className={BUTTON.primary} disabled={busy || !text.trim()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} {t("office.commentsPanel.send", "Send")}
        </button>
      </div>
    </form>
  );
}

/**
 * @param {object} p
 * @param {ReturnType<typeof useComments>} p.comments
 * @param {string|null} p.targetId the selected block or slide (new comments go there)
 * @param {(id:string)=>string} p.targetLabel short words for a block/slide
 * @param {(id:string)=>void} p.onSelectTarget
 * @param {() => void} p.onAsk
 */
export function CommentsPanel({ comments, targetId, targetLabel, onSelectTarget, onAsk, targetNoun = "block", note = null }) {
  const { t } = useTranslation("agents");
  const nounText = NOUN_TEXT[targetNoun] || NOUN_TEXT.block;
  const [showResolved, setShowResolved] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [onlyTarget, setOnlyTarget] = useState(true);
  const visible = comments.threads.filter((t) => (showResolved || !t.resolved_at) && (!onlyTarget || !targetId || t.block_id === targetId));
  const resolvedCount = comments.threads.filter((t) => t.resolved_at).length;

  return (
    <div className="flex flex-col gap-3" data-testid="comments-panel">
      {comments.error ? (
        <p role="alert" className="text-xs text-danger">
          {comments.error}
        </p>
      ) : null}
      {targetId ? (
        <div className="rounded-xl border border-line bg-canvas p-2">
          <p className="mb-1.5 line-clamp-2 text-xs text-muted">
            {t("office.commentsPanel.on", "On:")} <span className="text-ink">{targetLabel(targetId) || tm(t, nounText.thisOne)}</span>
          </p>
          <Composer placeholder={t("office.commentsPanel.addComment", "Add a comment")} onSend={(body) => comments.add(targetId, body)} testId="new-comment" />
        </div>
      ) : (
        <p className="text-xs text-muted" data-testid="comment-hint">
          {note || tm(t, nounText.pick)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {targetId ? (
          <label className="flex items-center gap-1 text-muted">
            <input type="checkbox" checked={onlyTarget} onChange={(e) => setOnlyTarget(e.target.checked)} /> {tm(t, nounText.onlyThis)}
          </label>
        ) : null}
        {resolvedCount ? (
          <label className="flex items-center gap-1 text-muted">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} data-testid="show-resolved" /> {t("office.commentsPanel.showResolved", "Show resolved ({{n}})", { n: resolvedCount })}
          </label>
        ) : null}
      </div>
      {comments.loading ? (
        <p className="text-xs text-faint">
          <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden /> {t("office.commentsPanel.loading", "Loading…")}
        </p>
      ) : visible.length === 0 ? (
        <p className="text-xs text-faint" data-testid="no-comments">
          {targetId && onlyTarget ? tm(t, nounText.noneHere) : t("office.commentsPanel.none", "No comments yet.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {visible.map((th) => (
            <li key={th.id} className={`rounded-xl border border-line p-2 ${th.resolved_at ? "opacity-70" : ""}`} data-testid="comment-thread" data-resolved={th.resolved_at ? "true" : "false"}>
              {th.block_id && th.block_id !== targetId ? (
                <button type="button" onClick={() => onSelectTarget(th.block_id)} className="mb-1 line-clamp-1 text-left text-[11px] text-accent hover:underline">
                  {targetLabel(th.block_id) || tm(t, nounText.removed)}
                </button>
              ) : null}
              <CommentBody c={th} onDelete={comments.remove} />
              {th.replies.map((r) => (
                <div key={r.id} className="mt-1.5 border-l-2 border-line pl-2">
                  <CommentBody c={r} onDelete={comments.remove} />
                </div>
              ))}
              <div className="mt-1.5 flex flex-wrap gap-1">
                {!th.resolved_at ? (
                  <>
                    <button type="button" className={BUTTON.ghost} onClick={() => setReplyTo(replyTo === th.id ? null : th.id)}>
                      {t("office.commentsPanel.reply", "Reply")}
                    </button>
                    <button type="button" className={BUTTON.ghost} onClick={() => comments.resolve(th.id)} data-testid="resolve-comment">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {t("office.commentsPanel.resolve", "Resolve")}
                    </button>
                  </>
                ) : (
                  <button type="button" className={BUTTON.ghost} onClick={() => comments.reopen(th.id)} data-testid="reopen-comment">
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("office.commentsPanel.reopen", "Reopen")}
                  </button>
                )}
              </div>
              {replyTo === th.id ? (
                <div className="mt-1.5">
                  <Composer
                    placeholder={t("office.commentsPanel.reply", "Reply")}
                    autoFocus
                    testId="reply-comment"
                    onSend={async (body) => {
                      const c = await comments.add(th.block_id, body, th.id);
                      if (c) setReplyTo(null);
                      return Boolean(c);
                    }}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {comments.openTotal ? (
        <button type="button" className={BUTTON.secondary} onClick={onAsk} data-testid="ask-agent-comments">
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t("office.commentsPanel.askAgent", "Ask the agent to address comments")}
        </button>
      ) : null}
    </div>
  );
}
