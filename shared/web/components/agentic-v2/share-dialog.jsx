"use client";

/**
 * Share and export a chat (M4, plan §3.4).
 *   Share link: a read-only snapshot of the chat as it is now (later
 *   messages are not added). Copy, or revoke to turn the link off. Only
 *   synced, standard chats; private chats can't be shared.
 *   Export: Markdown / PDF / Word, rendered as a document.
 */

import { useEffect, useState } from "react";
import { Check, Copy, Download, Link2, Loader2, Trash2 } from "lucide-react";
import { EXPORT_FORMATS, exportFiles, shareUrl, shareability } from "@/lib/agentic-v2/share";
import { Modal, btn, btnDanger, btnPrimary, input } from "./modal";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";

export function ShareDialog({ api, threadId, mode, lane, onClose, origin }) {
  const { t } = useTranslation("agents");
  const can = shareability({ mode, lane, threadId });
  const base = origin || (typeof window !== "undefined" ? window.location.origin : "");
  const [shares, setShares] = useState(can.ok ? null : []);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null);
  const [exporting, setExporting] = useState(null); // format
  const [exported, setExported] = useState({}); // format -> files

  useEffect(() => {
    if (!can.ok) return;
    api
      .listShares(threadId)
      .then((list) => setShares((list || []).filter((s) => s && !s.revoked_at)))
      .catch(() => setShares([]));
  }, [api, threadId, can.ok]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const s = await api.createShare(threadId);
      setShares((cur) => [s, ...(cur || [])]);
    } catch (err) {
      setError(err?.code === "uncensored_not_shareable" ? t("shareDialog.privateNotShareable", "Private chats can't be shared.") : t("shareDialog.createFailed", "Could not create the link. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(s) {
    setBusy(true);
    setError(null);
    try {
      await api.revokeShare(s.share_id);
      setShares((cur) => cur.filter((x) => x.share_id !== s.share_id));
    } catch {
      setError(t("shareDialog.revokeFailed", "Could not turn off the link. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function copy(s) {
    const url = shareUrl(base, s);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(s.share_id);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setError(t("shareDialog.copyFallback", "Copy the link from the box."));
    }
  }

  async function runExport(format) {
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
  }

  return (
    <Modal title={t("shareDialog.title", "Share and export")} onClose={onClose} testId="share-dialog">
      <section className="mb-4">
        <h3 className="mb-1 text-sm font-semibold text-ink">{t("shareDialog.shareLink", "Share link")}</h3>
        {!can.ok ? (
          <p className="text-sm text-muted" data-testid="share-disabled">
            {tm(t, can.reason)}
          </p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted">{t("shareDialog.explainer", "Anyone with the link can read this chat as it is now, without signing in. Your memory, files and account details are not included.")}</p>
            {shares === null ? (
              <Loader2 className="h-4 w-4 animate-spin text-faint" />
            ) : (
              <ul className="mb-2 flex flex-col gap-2" data-testid="share-list">
                {shares.map((s) => (
                  <li key={s.share_id} className="flex items-center gap-2">
                    <input readOnly className={input} value={shareUrl(base, s)} aria-label={t("shareDialog.shareLink", "Share link")} onFocus={(e) => e.target.select()} />
                    <button type="button" className={btn} onClick={() => copy(s)} aria-label={t("shareDialog.copyLink", "Copy link")}>
                      {copied === s.share_id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" className={btnDanger} onClick={() => revoke(s)} disabled={busy} aria-label={t("shareDialog.revoke", "Turn off link")} data-testid="share-revoke">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className={btnPrimary} onClick={create} disabled={busy || shares === null} data-testid="share-create">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" aria-hidden />}
              {shares?.length ? t("shareDialog.createNew", "Create a new link") : t("shareDialog.create", "Create link")}
            </button>
          </>
        )}
      </section>

      <section className="border-t border-line pt-3">
        <h3 className="mb-1 text-sm font-semibold text-ink">{t("shareDialog.export.title", "Export this chat")}</h3>
        {mode !== "synced" || !threadId ? (
          <p className="text-sm text-muted">{t("shareDialog.export.syncedOnly", "Only synced chats can be exported.")}</p>
        ) : (
          <div className="flex flex-col gap-2" data-testid="export-formats">
            {EXPORT_FORMATS.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-2">
                <button type="button" className={btn} disabled={Boolean(exporting)} onClick={() => runExport(f.id)} data-testid={`export-${f.id}`}>
                  {exporting === f.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" aria-hidden />} {tm(t, f.label)}
                </button>
                {(exported[f.id] || []).map((file) => (
                  <a key={file.url} href={file.url} rel="noopener noreferrer" className="text-xs text-accent underline" data-testid={`export-file-${f.id}`}>
                    {t("shareDialog.export.download", "Download {{format}}", { format: file.format ? file.format.toUpperCase() : tm(t, f.label) })}
                  </a>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {error ? (
        <p role="alert" className="mt-3 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}
