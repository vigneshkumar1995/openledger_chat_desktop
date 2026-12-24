"use client";

/**
 * The view-only Slides page (lib/agentic-v2/office-mode.js):
 * /agentic-chat/slides/:id. The saved version only, as Studio rendered it:
 * a strip of slides, the picked one large with its speaker notes, Present,
 * downloads, Versions and "Ask for changes". A local editor draft for the
 * deck is never shown here (and is left alone for the editor).
 */

import { useContext, useEffect, useMemo, useState } from "react";
import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { BUTTON } from "../cards/card-shell";
import { CardActionsContext } from "../cards/card-actions";
import { DownloadButtons } from "../cards/document-card";
import { V2Page } from "../v2-page";
import { EditorStatus, SidePanel } from "./editor-chrome";
import { PresentMode } from "./present-mode";
import { SlidePreview, previewFor } from "./slide-preview";
import { normalizeSlidesSpec, prepareSlidesForSave, slideProblems } from "./slide-model";
import { editorHref, useOfficeDocument } from "./use-office-document";
import { VersionsPanel } from "./versions-panel";
import { AskChangesDialog, ViewerBar } from "./viewer-chrome";

function DeckPreview({ spec }) {
  const { t } = useTranslation("agents");
  const s = normalizeSlidesSpec(spec);
  return (
    <ol className="grid grid-cols-2 gap-1.5">
      {s.slides.map((sl, i) => (
        <li key={sl.id}>
          <SlidePreview slide={sl} theme={s.theme} aspect={s.aspect} colors={s.colors} className="rounded border border-line" label={t("office.slides.slideN", "Slide {{number}}", { number: i + 1 })} />
        </li>
      ))}
    </ol>
  );
}

const isTyping = (el) => Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));

export function SlidesViewer({ id, api: injectedApi, skipGates = false, navigate, openTab }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const d = useOfficeDocument({ id, api, kind: "slides", normalize: normalizeSlidesSpec, prepare: prepareSlidesForSave, problems: slideProblems, navigate });
  const cardActions = useContext(CardActionsContext);
  const [panel, setPanel] = useState(null);
  const [currentId, setCurrentId] = useState(null);
  const [presenting, setPresenting] = useState(null);
  const [asking, setAsking] = useState(false);

  const deck = d.base;
  const slides = useMemo(() => deck?.slides || [], [deck]);
  const index = Math.max(0, slides.findIndex((s) => s.id === currentId));
  const slide = slides[index] || null;
  const previews = d.doc?.previews;

  useEffect(() => {
    if (presenting !== null || asking || slides.length < 2) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = slides[Math.max(0, Math.min(slides.length - 1, index + step))];
      setCurrentId(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presenting, asking, slides, index]);

  const wrongKindHref = d.doc?.spec?.kind === "document" ? editorHref("document", id) : d.doc?.kind === "sheet" ? `/agentic-chat/sheets/${encodeURIComponent(id)}` : null;

  const body =
    d.status !== "ready" || !deck ? (
      <EditorStatus d={d} otherHref={wrongKindHref} otherLabel={d.doc?.kind === "sheet" ? t("office.common.openInSheets", "Open in Sheets") : t("office.common.openInDocs", "Open in Docs")} />
    ) : (
      <>
        <ViewerBar title={deck.title} version={d.doc?.version} panel={panel} onPanel={setPanel} onAsk={() => setAsking(true)}>
          <button type="button" className={BUTTON.secondary} onClick={() => setPresenting(index)} disabled={!slides.length} data-testid="present">
            <Play className="h-3.5 w-3.5" aria-hidden /> {t("office.slides.present", "Present")}
          </button>
        </ViewerBar>
        {d.newerVersion ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2 text-sm text-ink" role="status" data-testid="newer-version">
            <span className="flex-1">
              {t("office.common.olderVersion", "You’re looking at version {{version}}. There is a newer one (version {{newer}}).", { version: d.doc?.version, newer: d.newerVersion.version })}
            </span>
            <button type="button" className={BUTTON.secondary} onClick={() => d.openVersion(d.newerVersion.id)} data-testid="open-newer">
              {t("office.common.openNewest", "Open the newest")}
            </button>
          </div>
        ) : null}
        {d.saveError ? (
          <p role="alert" className="mb-3 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-ink" data-testid="viewer-error">
            {d.saveError}
          </p>
        ) : null}
        {d.notice ? (
          <p role="status" className="mb-3 rounded-xl border border-line bg-raised px-3 py-2 text-sm text-ink" data-testid="viewer-notice">
            {d.notice}
          </p>
        ) : null}
        <div className={`grid gap-4 lg:grid-cols-[10rem_minmax(0,1fr)] ${panel ? "xl:grid-cols-[10rem_minmax(0,1fr)_20rem]" : ""}`}>
          <ol className="flex gap-2 overflow-x-auto pb-1 lg:max-h-[calc(100vh-10rem)] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0 lg:pr-1" aria-label={t("office.slides.title", "Slides")} data-testid="slide-strip">
            {slides.map((s, i) => (
              <li key={s.id} className="relative w-36 shrink-0 lg:w-full" data-testid="strip-item" data-slide-id={s.id}>
                <button type="button" onClick={() => setCurrentId(s.id)} aria-current={s.id === slide?.id ? "true" : undefined} aria-label={s.title ? t("office.slides.slideNTitled", "Slide {{number}}: {{title}}", { number: i + 1, title: s.title }) : t("office.slides.slideN", "Slide {{number}}", { number: i + 1 })} className={`block w-full overflow-hidden rounded-lg border-2 ${s.id === slide?.id ? "border-accent" : "border-line hover:border-faint"}`}>
                  <SlidePreview slide={s} image={previewFor(previews, i)} theme={deck.theme} aspect={deck.aspect} colors={deck.colors} />
                </button>
                <span className="absolute left-1 top-1 rounded bg-black/50 px-1 text-[10px] tabular-nums text-white">{i + 1}</span>
              </li>
            ))}
          </ol>
          {slide ? (
            <div className="min-w-0" data-testid="slide-view" data-slide-id={slide.id}>
              <p className="mb-2 text-xs tabular-nums text-faint">
                {t("office.slides.slideOf", "Slide {{number}} of {{total}}", { number: index + 1, total: slides.length })}
              </p>
              <SlidePreview slide={slide} image={previewFor(previews, index)} theme={deck.theme} aspect={deck.aspect} colors={deck.colors} className="rounded-xl border border-line shadow-sm" label={t("office.slides.slidePreview", "Slide {{number}} preview", { number: index + 1 })} />
              {slide.notes ? (
                <section className="mt-3 rounded-2xl border border-line bg-raised p-3" aria-label={t("office.slides.speakerNotes", "Speaker notes")} data-testid="slide-notes-view">
                  <h2 className="mb-1 text-xs text-muted">{t("office.slides.speakerNotes", "Speaker notes")}</h2>
                  <p className="whitespace-pre-wrap text-sm text-ink">{slide.notes}</p>
                </section>
              ) : null}
              {d.doc?.files?.length ? (
                <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="doc-downloads">
                  <CardActionsContext.Provider value={{ ...cardActions, getDocument: (docId) => api.getEditableDocument(docId) }}>
                    <DownloadButtons data={{ ...d.doc, title: deck.title || d.doc.title }} />
                  </CardActionsContext.Provider>
                </div>
              ) : null}
            </div>
          ) : null}
          {panel === "versions" ? (
            <SidePanel title={t("office.viewer.versions", "Versions")} onClose={() => setPanel(null)} testId="side-versions">
              <VersionsPanel api={api} versions={d.versions} current={d.doc?.version} dirty={false} onRestore={d.restore} renderPreview={(s) => <DeckPreview spec={s} />} />
            </SidePanel>
          ) : null}
        </div>
      </>
    );

  return (
    <V2Page title={t("office.slides.title", "Slides")} skipGates={skipGates} testId="slides-viewer">
      {body}
      {presenting !== null && slides.length ? <PresentMode slides={slides} previews={previews} theme={deck.theme} aspect={deck.aspect} colors={deck.colors} start={presenting} onClose={() => setPresenting(null)} /> : null}
      {asking && d.doc ? <AskChangesDialog kind="slides" doc={d.doc} onClose={() => setAsking(false)} open={openTab} /> : null}
    </V2Page>
  );
}
