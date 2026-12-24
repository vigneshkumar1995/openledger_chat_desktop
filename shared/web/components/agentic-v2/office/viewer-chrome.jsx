"use client";

/**
 * What the view-only Docs, Slides and Sheets pages share (lib/agentic-v2/
 * office-mode.js): the top bar (title, version, Versions, Ask for changes)
 * and the "Ask for changes" dialog. The dialog hands the request to the
 * chat the file was made in (its message box, never sent for the person)
 * and the agent saves a new version there.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Eye, History, Sparkles } from "lucide-react";
import { versionLabel } from "@/lib/agentic-v2/documents";
import { changeRequestHref, changeRequestMessage, MAX_CHANGE_REQUEST_CHARS } from "@/lib/agentic-v2/office-changes";
import { OFFICE_ASK_PARAM, putOfficeAsk } from "@/lib/agentic-v2/office-ask";
import { BUTTON, StatusBadge } from "../cards/card-shell";
import { Modal } from "../modal";

const openInNewTab = (href) => window.open(href, "_blank", "noopener");

/** Title, version, "View only", the page's own buttons, Versions and Ask for changes. */
export function ViewerBar({ title, version, panel, onPanel, onAsk, children }) {
  const { t } = useTranslation("agents");
  return (
    <div className="sticky top-0 z-20 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-b border-line bg-canvas/95 px-4 py-2 backdrop-blur" data-testid="viewer-bar">
      <h1 className="min-w-[10rem] flex-1 truncate font-display text-xl font-medium text-ink" data-testid="viewer-title">
        {title || t("office.viewer.untitled", "Untitled")}
      </h1>
      {versionLabel(version) ? <StatusBadge data-testid="viewer-version">{versionLabel(version)}</StatusBadge> : null}
      <span className="inline-flex items-center gap-1 text-xs text-faint" data-testid="viewer-view-only">
        <Eye className="h-3.5 w-3.5" aria-hidden /> {t("office.viewer.viewOnly", "View only")}
      </span>
      {children}
      {onPanel ? (
        <button type="button" className={panel === "versions" ? `${BUTTON.secondary} bg-selected` : BUTTON.secondary} onClick={() => onPanel(panel === "versions" ? null : "versions")} aria-pressed={panel === "versions"} data-testid="viewer-versions">
          <History className="h-3.5 w-3.5" aria-hidden /> {t("office.viewer.versions", "Versions")}
        </button>
      ) : null}
      <button type="button" className={BUTTON.primary} onClick={onAsk} data-testid="viewer-ask">
        <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t("office.viewer.askForChanges", "Ask for changes")}
      </button>
    </div>
  );
}


/**
 * @param {object} p
 * @param {"document"|"slides"|"sheet"} p.kind
 * @param {{document_id?:string, id?:string, title?:string, version?:number, thread_id?:string}} p.doc  the open version
 * @param {() => void} p.onClose
 * @param {(href:string) => void} [p.open]  opens the chat (a new tab by default; injected in tests)
 */
export function AskChangesDialog({ kind, doc, onClose, open = openInNewTab }) {
  const { t } = useTranslation("agents");
  const [request, setRequest] = useState("");
  const [sent, setSent] = useState(null);
  const message = changeRequestMessage({ kind, title: doc?.title, documentId: doc?.document_id || doc?.id, version: doc?.version, request });
  const href = changeRequestHref(doc?.thread_id);

  async function send() {
    if (!message) return;
    const handedOff = putOfficeAsk(message);
    let copied = false;
    try {
      await navigator.clipboard.writeText(message);
      copied = true;
    } catch {
      copied = false;
    }
    setSent(handedOff ? "opened" : copied ? "copied" : "failed");
    open(handedOff ? `${href}?ask=${OFFICE_ASK_PARAM}` : href);
  }

  return (
    <Modal title={t("office.viewer.askForChanges", "Ask for changes")} onClose={onClose} testId="ask-changes-dialog" wide>
      <p className="mb-2 text-sm text-muted">
        {kind === "slides" ? t("office.askChanges.introSlides", "Say what to change in this presentation.") : kind === "sheet" ? t("office.askChanges.introSheet", "Say what to change in this spreadsheet.") : t("office.askChanges.introDocument", "Say what to change in this document.")}{" "}
        {href === changeRequestHref(null) ? t("office.askChanges.opensNewChat", "It opens a new chat with your request ready to send.") : t("office.askChanges.opensMadeInChat", "It opens the chat it was made in with your request ready to send.")}{" "}
        {t("office.askChanges.outcome", "The agent makes the change and saves a new version, and this one stays in Versions.")}
      </p>
      <textarea
        value={request}
        onChange={(e) => setRequest(e.target.value.slice(0, MAX_CHANGE_REQUEST_CHARS))}
        rows={5}
        placeholder={kind === "slides" ? t("office.askChanges.placeholderSlides", "For example: make slide 3's title shorter and add a chart of revenue by region") : kind === "sheet" ? t("office.askChanges.placeholderSheet", "For example: add a column with the growth from last month") : t("office.askChanges.placeholderDocument", "For example: make the summary shorter and add a section on risks")}
        aria-label={t("office.askChanges.inputLabel", "What should change")}
        className="mb-3 w-full resize-y rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent"
        data-testid="ask-changes-input"
        autoFocus
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON.primary} onClick={send} disabled={!message} data-testid="ask-changes-send">
          <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t("office.askChanges.openInChat", "Open in chat")}
        </button>
        <button type="button" className={BUTTON.ghost} onClick={onClose}>
          {t("office.common.cancel", "Cancel")}
        </button>
        {sent === "opened" ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted" data-testid="ask-changes-opened">
            <Check className="h-3.5 w-3.5" aria-hidden /> {t("office.askChanges.opened", "The chat opened with your request in its message box. Check it and send.")}
          </span>
        ) : null}
        {sent === "copied" ? <span className="text-xs text-muted">{t("office.askChanges.copied", "The chat opened. Paste your request there (it is copied) and send.")}</span> : null}
        {sent === "failed" ? <span className="text-xs text-danger">{t("office.askChanges.failed", "Couldn’t hand the request over. Copy it from the box and paste it in the chat.")}</span> : null}
      </div>
    </Modal>
  );
}
