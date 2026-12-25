/**
 * Share and export a chat, in a panel that hangs from the Share button: the
 * public link on top, the file formats in one row below. Same rules and calls
 * as the web's dialog: only synced, standard chats; a link is a copy of the
 * chat as it is now and can be turned off. A chat has one link at a time: while
 * it has one, there is nothing to create, only to copy or turn off.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, FileCode2, FileText, FileType2, Link2, Link2Off, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { EXPORT_FORMATS, exportFiles, shareUrl, shareability } from "@/lib/agentic-v2/share";
import { tm } from "@/lib/i18n/msg";
import { keepTabInside, useDialogFocus } from "@desktop/kit/dialog-focus";

const GLYPHS = { md: FileCode2, markdown: FileCode2, pdf: FileText, docx: FileType2 };
const place = () => {
  const box = document.querySelector('.wb-header [data-testid="share-link"]')?.getBoundingClientRect();
  return box?.width ? { top: box.bottom + 6, right: Math.max(8, window.innerWidth - box.right) } : { top: 48, right: 12 };
};

const activeShares = (api, threadId) => api.listShares(threadId).then((list) => (list || []).filter((s) => s && !s.revoked_at));
/** Links being made, by chat. Kept outside the panel, so closing and reopening it can't start a second one. */
const making = new Map();
/** The chat's links, made first if it has none. Asking again meanwhile, by a double click or a reopened panel, gets the same answer. */
function ensureShare(api, threadId) {
  if (!making.has(threadId)) {
    const work = activeShares(api, threadId).then(async (list) => (list.length ? list : [await api.createShare(threadId)]));
    making.set(threadId, work.finally(() => making.delete(threadId)));
  }
  return making.get(threadId);
}

export function ShareDialog({ api, threadId, mode, lane, onClose, origin = __WEB_ORIGIN__ }) {
  const { t } = useTranslation("agents");
  const panel = useRef(null);
  const can = shareability({ mode, lane, threadId });
  const [at, setAt] = useState(place);
  const [shares, setShares] = useState(can.ok ? null : []);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [exported, setExported] = useState({}); // format → files

  const onKeyDown = (e) => {
    keepTabInside(e, panel.current);
    if (e.key !== "Escape") return;
    e.preventDefault();
    onClose();
  };
  useDialogFocus(panel, undefined, onKeyDown);
  useLayoutEffect(() => {
    const follow = () => setAt(place());
    window.addEventListener("resize", follow);
    return () => window.removeEventListener("resize", follow);
  }, []);
  useEffect(() => {
    if (!can.ok) return;
    let gone = false;
    const show = (list) => gone || setShares(list);
    (making.get(threadId) ?? activeShares(api, threadId)).then(show, () => show([]));
    return () => {
      gone = true;
    };
  }, [api, threadId, can.ok]);

  const attempt = async (work, words) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(words(err));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (s) => {
    try {
      await navigator.clipboard.writeText(shareUrl(origin, s));
      setCopied(s.share_id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError(t("shareDialog.copyFallback", "Copy the link from the box."));
    }
  };
  const create = () => attempt(async () => {
    setShares(await ensureShare(api, threadId));
    panel.current?.focus(); // the button that had it is gone
  }, (err) => (err?.code === "uncensored_not_shareable" ? t("shareDialog.privateNotShareable", "Private chats can't be shared.") : t("shareDialog.createFailed", "Could not create the link. Try again.")));
  const revoke = (s) => attempt(async () => {
    await api.revokeShare(s.share_id);
    setShares((cur) => cur.filter((x) => x.share_id !== s.share_id));
  }, () => t("shareDialog.revokeFailed", "Could not turn off the link. Try again."));
  const runExport = async (format) => {
    setExporting(format);
    setError(null);
    try {
      const files = exportFiles(await api.exportChat(threadId, format));
      if (!files.length) throw new Error("no files");
      setExported((cur) => ({ ...cur, [format]: files }));
    } catch {
      setError(t("shareDialog.exportFailed", "Could not export the chat. Try again."));
    } finally {
      setExporting(null);
    }
  };

  return createPortal(
    <div className="kit-popover-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="share-dialog">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={t("shareDialog.title", "Share and export")}
        tabIndex={-1}
        className="kit-popover w-[372px]"
        style={at}
        onKeyDown={onKeyDown}
      >
        <section>
          <h3>{t("shareDialog.shareLink", "Share link")}</h3>
          {!can.ok ? <p data-testid="share-disabled">{tm(t, can.reason)}</p> : (
            <>
              <p>{t("shareDialog.explainer", "Anyone with the link can read this chat as it is now, without signing in. Your memory, files and account details are not included.")}</p>
              {shares === null ? <Loader2 className="mt-2 size-4 animate-spin" aria-label="Loading" /> : (
                <ul data-testid="share-list">
                  {shares.map((s) => (
                    <li key={s.share_id} className="kit-linkrow">
                      <input readOnly value={shareUrl(origin, s)} aria-label={t("shareDialog.shareLink", "Share link")} onFocus={(e) => e.target.select()} />
                      <button type="button" className="wb-icon" aria-label={t("shareDialog.copyLink", "Copy link")} title={t("shareDialog.copyLink", "Copy link")} onClick={() => copy(s)}>{copied === s.share_id ? <Check /> : <Copy />}</button>
                      <button type="button" className="wb-icon" data-danger aria-label={t("shareDialog.revoke", "Turn off link")} title={t("shareDialog.revoke", "Turn off link")} disabled={busy} onClick={() => revoke(s)} data-testid="share-revoke"><Link2Off /></button>
                    </li>
                  ))}
                </ul>
              )}
              {shares?.length ? null : (
                <button type="button" className="wb-button wb-primary mt-2.5 w-full" onClick={create} disabled={busy || shares === null} data-testid="share-create">
                  <span className="inline-flex items-center gap-2">{busy ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" aria-hidden />}{t("shareDialog.create", "Create link")}</span>
                </button>
              )}
            </>
          )}
        </section>
        <section>
          <h3>{t("shareDialog.export.title", "Export this chat")}</h3>
          {mode !== "synced" || !threadId ? <p>{t("shareDialog.export.syncedOnly", "Only synced chats can be exported.")}</p> : (
            <>
              <div className="kit-formats" data-testid="export-formats">
                {EXPORT_FORMATS.map((f) => {
                  const Glyph = GLYPHS[f.id] ?? FileText;
                  return <button key={f.id} type="button" disabled={Boolean(exporting)} onClick={() => runExport(f.id)} data-testid={`export-${f.id}`}>{exporting === f.id ? <Loader2 className="animate-spin" /> : <Glyph aria-hidden />}{tm(t, f.label)}</button>;
                })}
              </div>
              {Object.entries(exported).map(([format, files]) => files.map((file) => (
                <a key={file.url} href={file.url} rel="noopener noreferrer" className="wb-link mt-2 block" data-testid={`export-file-${format}`}>{t("shareDialog.export.download", "Download {{format}}", { format: file.format ? file.format.toUpperCase() : format })}</a>
              )))}
            </>
          )}
        </section>
        {error ? <p role="alert" className="!text-danger">{error}</p> : null}
      </div>
    </div>,
    document.body,
  );
}
