"use client";

/**
 * What the Docs and Slides editors share around the content: the save
 * bar, the notices (restored draft, "changed since you opened it", a newer
 * version, errors) and the side panel frame.
 */

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, History, Loader2, MessageSquare, Save, X } from "lucide-react";
import { BUTTON, StatusBadge } from "../cards/card-shell";
import { versionLabel } from "@/lib/agentic-v2/documents";

export function SaveState({ dirty, saving }) {
  const { t } = useTranslation("agents");
  const text = saving ? t("office.editorChrome.saving", "Saving…") : dirty ? t("office.editorChrome.unsaved", "Unsaved changes (kept on this device)") : t("office.editorChrome.allSaved", "All changes saved");
  return (
    <span className="text-xs text-faint" data-testid="save-state" aria-live="polite">
      {text}
    </span>
  );
}

/** Title field, version, save state and the panel buttons. */
export function EditorBar({ title, onTitle, titleLabel, version, dirty, saving, onSave, panel, onPanel, openComments = 0, children }) {
  const { t } = useTranslation("agents");
  // Ctrl/Cmd+S saves.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        onSave?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSave]);
  return (
    <div className="sticky top-0 z-20 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur" data-testid="editor-bar">
      <input
        value={title}
        onChange={(e) => onTitle(e.target.value)}
        aria-label={titleLabel}
        placeholder={t("office.editorChrome.untitled", "Untitled")}
        maxLength={200}
        className="min-w-[10rem] flex-1 rounded-lg bg-transparent px-1 py-1 font-display text-xl font-medium text-ink outline-none focus:bg-raised"
        data-testid="editor-title"
      />
      {versionLabel(version) ? <StatusBadge data-testid="editor-version">{versionLabel(version)}</StatusBadge> : null}
      <SaveState dirty={dirty} saving={saving} />
      {children}
      <button type="button" className={panel === "comments" ? BUTTON.secondary + " bg-selected" : BUTTON.secondary} onClick={() => onPanel(panel === "comments" ? null : "comments")} aria-pressed={panel === "comments"} data-testid="open-comments">
        <MessageSquare className="h-3.5 w-3.5" aria-hidden /> {openComments ? t("office.editorChrome.commentsCount", "Comments ({{n}})", { n: openComments }) : t("office.editorChrome.comments", "Comments")}
      </button>
      <button type="button" className={panel === "versions" ? BUTTON.secondary + " bg-selected" : BUTTON.secondary} onClick={() => onPanel(panel === "versions" ? null : "versions")} aria-pressed={panel === "versions"} data-testid="open-versions">
        <History className="h-3.5 w-3.5" aria-hidden /> {t("office.editorChrome.versions", "Versions")}
      </button>
      <button type="button" className={BUTTON.primary} onClick={onSave} disabled={saving || !dirty} data-testid="editor-save" title={t("office.editorChrome.saveTitle", "Save a new version (Ctrl+S)")}>
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />} {t("office.editorChrome.save", "Save")}
      </button>
    </div>
  );
}

function Banner({ tone = "neutral", children, testId }) {
  const cls = tone === "danger" ? "border-danger/40 bg-danger/10" : tone === "accent" ? "border-accent/40 bg-accent/10" : "border-line bg-raised";
  return (
    <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm text-ink ${cls}`} role={tone === "danger" ? "alert" : "status"} data-testid={testId}>
      {children}
    </div>
  );
}

/** The notices above the content, from the useOfficeDocument state. */
export function EditorNotices({ doc: d, what = "document" }) {
  const { t } = useTranslation("agents");
  const latest = d.conflict?.latest_version;
  // One whole sentence per kind of file, so each language can word it.
  const conflictText =
    what === "presentation"
      ? latest
        ? t("office.editorChrome.conflict.presentationVersion", "This presentation was changed since you opened it (it is now version {{version}}). Your changes are still here.", { version: latest })
        : t("office.editorChrome.conflict.presentation", "This presentation was changed since you opened it. Your changes are still here.")
      : latest
        ? t("office.editorChrome.conflict.documentVersion", "This document was changed since you opened it (it is now version {{version}}). Your changes are still here.", { version: latest })
        : t("office.editorChrome.conflict.document", "This document was changed since you opened it. Your changes are still here.");
  return (
    <>
      {d.conflict ? (
        <Banner tone="danger" testId="conflict-banner">
          <AlertTriangle className="h-4 w-4 text-danger" aria-hidden />
          <span className="flex-1">{conflictText}</span>
          <button type="button" className={BUTTON.secondary} onClick={d.reloadLatest} data-testid="conflict-reload">
            {t("office.editorChrome.reloadLatest", "Reload the latest")}
          </button>
          <button type="button" className={BUTTON.primary} onClick={d.saveAsCopy} disabled={d.saving} data-testid="conflict-save-copy">
            {t("office.editorChrome.saveAsCopy", "Save mine as a new copy")}
          </button>
        </Banner>
      ) : null}
      {d.restoredDraft && !d.conflict ? (
        <Banner tone="accent" testId="draft-restored">
          <span className="flex-1">{t("office.editorChrome.draftRestored", "We brought back the changes you hadn’t saved.")}</span>
          <button type="button" className={BUTTON.ghost} onClick={d.discardDraft} data-testid="discard-draft">
            {t("office.editorChrome.discardDraft", "Discard them")}
          </button>
        </Banner>
      ) : null}
      {d.newerVersion && !d.conflict ? (
        <Banner testId="newer-version">
          <span className="flex-1">{t("office.editorChrome.newerVersion", "You’re looking at version {{current}}. There is a newer one (version {{newer}}).", { current: d.doc?.version, newer: d.newerVersion.version })}</span>
          <button type="button" className={BUTTON.secondary} onClick={() => d.openVersion(d.newerVersion.id)} data-testid="open-newer">
            {t("office.editorChrome.openNewest", "Open the newest")}
          </button>
        </Banner>
      ) : null}
      {d.saveError ? (
        <Banner tone="danger" testId="save-error">
          <span className="flex-1">{d.saveError}</span>
        </Banner>
      ) : null}
      {d.notice ? (
        <Banner testId="editor-notice">
          <span className="flex-1">{d.notice}</span>
        </Banner>
      ) : null}
    </>
  );
}

/** The right-hand panel (comments, versions, rewrite). */
export function SidePanel({ title, onClose, children, testId }) {
  const { t } = useTranslation("agents");
  return (
    <aside className="flex max-h-[calc(100vh-8rem)] min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-raised lg:sticky lg:top-16" aria-label={title} data-testid={testId}>
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="text-sm font-medium text-ink">{title}</h2>
        <button type="button" aria-label={t("office.editorChrome.close", "Close")} onClick={onClose} className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-selected hover:text-ink">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
    </aside>
  );
}

/** Loading / error / wrong kind, before the editor can show anything. */
export function EditorStatus({ d, otherHref, otherLabel }) {
  const { t } = useTranslation("agents");
  if (d.status === "loading")
    return (
      <p className="py-16 text-center text-sm text-faint" data-testid="editor-loading">
        <Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden /> {t("office.editorChrome.opening", "Opening…")}
      </p>
    );
  if (d.status === "error")
    return (
      <div className="py-16 text-center" data-testid="editor-error">
        <p role="alert" className="mb-3 text-sm text-danger">
          {d.loadError}
        </p>
        <button type="button" className={BUTTON.secondary} onClick={d.reload}>
          {t("office.editorChrome.tryAgain", "Try again")}
        </button>
      </div>
    );
  if (d.status === "wrong_kind")
    return (
      <div className="py-16 text-center" data-testid="editor-wrong-kind">
        <p className="mb-3 text-sm text-muted">{t("office.editorChrome.wrongKind", "This file opens in another editor.")}</p>
        {otherHref ? (
          <a className={BUTTON.primary} href={otherHref}>
            {otherLabel}
          </a>
        ) : null}
      </div>
    );
  return null;
}
