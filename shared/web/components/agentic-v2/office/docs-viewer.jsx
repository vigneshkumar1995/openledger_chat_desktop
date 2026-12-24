"use client";

/**
 * The view-only Docs page (lib/agentic-v2/office-mode.js): /agentic-chat/docs/:id
 * while in-place editing is off. Shows the saved version only (a local
 * editor draft is never shown), with downloads, versions and "Ask for
 * changes", which hands the request to the agent.
 */

import { useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { BUTTON } from "../cards/card-shell";
import { CardActionsContext } from "../cards/card-actions";
import { DownloadButtons } from "../cards/document-card";
import { V2Page } from "../v2-page";
import { BlockView } from "./doc-block";
import { docProblems, normalizeDocSpec, prepareDocForSave } from "./doc-model";
import { EditorStatus, SidePanel } from "./editor-chrome";
import { editorHref, useOfficeDocument } from "./use-office-document";
import { VersionsPanel } from "./versions-panel";
import { AskChangesDialog, ViewerBar } from "./viewer-chrome";

function DocPreview({ spec }) {
  const s = normalizeDocSpec(spec);
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="font-display text-lg font-medium text-ink">{s.title}</p>
      {s.blocks.map((b) => (
        <BlockView key={b.id} block={b} />
      ))}
    </div>
  );
}

function Notice({ danger = false, children, testId }) {
  return (
    <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm text-ink ${danger ? "border-danger/40 bg-danger/10" : "border-line bg-raised"}`} role={danger ? "alert" : "status"} data-testid={testId}>
      {children}
    </div>
  );
}

export function DocsViewer({ id, api: injectedApi, skipGates = false, navigate, openTab }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const d = useOfficeDocument({ id, api, kind: "document", normalize: normalizeDocSpec, prepare: prepareDocForSave, problems: docProblems, navigate });
  const cardActions = useContext(CardActionsContext);
  const [panel, setPanel] = useState(null);
  const [asking, setAsking] = useState(false);
  const saved = d.base;

  const body =
    d.status !== "ready" || !saved ? (
      <EditorStatus d={d} otherHref={d.doc?.spec?.kind === "slides" ? editorHref("slides", id) : d.doc?.kind === "sheet" ? `/agentic-chat/sheets/${encodeURIComponent(id)}` : null} otherLabel={d.doc?.kind === "sheet" ? t("office.common.openInSheets", "Open in Sheets") : t("office.common.openInSlides", "Open in Slides")} />
    ) : (
      <>
        <ViewerBar title={saved.title} version={d.doc?.version} panel={panel} onPanel={setPanel} onAsk={() => setAsking(true)} />
        {d.newerVersion ? (
          <Notice testId="newer-version">
            <span className="flex-1">
              {t("office.common.olderVersion", "You’re looking at version {{version}}. There is a newer one (version {{newer}}).", { version: d.doc?.version, newer: d.newerVersion.version })}
            </span>
            <button type="button" className={BUTTON.secondary} onClick={() => d.openVersion(d.newerVersion.id)} data-testid="open-newer">
              {t("office.common.openNewest", "Open the newest")}
            </button>
          </Notice>
        ) : null}
        {d.saveError ? (
          <Notice danger testId="viewer-error">
            <span className="flex-1">{d.saveError}</span>
          </Notice>
        ) : null}
        {d.notice ? (
          <Notice testId="viewer-notice">
            <span className="flex-1">{d.notice}</span>
          </Notice>
        ) : null}
        <div className={`grid gap-4 ${panel ? "lg:grid-cols-[minmax(0,1fr)_20rem]" : ""}`}>
          <div className="min-w-0">
            <article className="rounded-2xl border border-line bg-raised px-5 py-6 sm:px-10" data-testid="doc-page">
              {saved.subtitle ? <p className="mb-3 text-sm text-muted">{saved.subtitle}</p> : null}
              <div className="flex flex-col gap-3" data-testid="doc-blocks">
                {saved.blocks.map((b) => (
                  <div key={b.id} data-block-id={b.id} data-testid="doc-view-block">
                    <BlockView block={b} />
                  </div>
                ))}
              </div>
              {saved.blocks.length === 0 ? <p className="py-6 text-center text-sm text-faint">{t("office.docs.empty", "This document is empty.")}</p> : null}
            </article>
            {d.doc?.files?.length ? (
              <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="doc-downloads">
                <CardActionsContext.Provider value={{ ...cardActions, getDocument: (docId) => api.getEditableDocument(docId) }}>
                  <DownloadButtons data={{ ...d.doc, title: saved.title || d.doc.title }} />
                </CardActionsContext.Provider>
              </div>
            ) : null}
          </div>
          {panel === "versions" ? (
            <SidePanel title={t("office.viewer.versions", "Versions")} onClose={() => setPanel(null)} testId="side-versions">
              <VersionsPanel api={api} versions={d.versions} current={d.doc?.version} dirty={false} onRestore={d.restore} renderPreview={(s) => <DocPreview spec={s} />} />
            </SidePanel>
          ) : null}
        </div>
      </>
    );

  return (
    <V2Page title={t("office.docs.title", "Docs")} skipGates={skipGates} testId="docs-viewer">
      {body}
      {asking && d.doc ? <AskChangesDialog kind="document" doc={d.doc} onClose={() => setAsking(false)} open={openTab} /> : null}
    </V2Page>
  );
}
