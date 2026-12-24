"use client";

/**
 * The Docs editor (R2 O1–O3, plan §3.4): /agentic-chat/docs/:id.
 * ------------------------------------------------------------------
 * The document as its blocks: edit text in place (inline markdown as
 * Studio renders it), add / delete / move / change blocks, tables with
 * rows and columns, pictures from the library. A local draft survives a
 * reload; Save makes a new version (409 → reload or save as a copy);
 * versions can be looked at and restored. Select blocks → AI rewrite with
 * before/after → Keep or Discard. Comments per block, and "Ask the agent
 * to address comments".
 */

import { useCallback, useContext, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { BUTTON } from "../cards/card-shell";
import { CardActionsContext } from "../cards/card-actions";
import { DownloadButtons } from "../cards/document-card";
import { V2Page } from "../v2-page";
import { AskAgentDialog } from "./ask-agent-dialog";
import { CommentsPanel, useComments } from "./comments-panel";
import { BlockView, DocBlock } from "./doc-block";
import { BLOCK_KINDS, BLOCK_LABEL, addressCommentsMessage, applyRewrite, blockText, docProblems, emptyBlock, insertBlock, normalizeDocSpec, prepareDocForSave, rewritable, rewritePairs, rewriteRequest, sameJson, updateBlock } from "./doc-model";
import { EditorBar, EditorNotices, EditorStatus, SidePanel } from "./editor-chrome";
import { PicturePicker } from "./picture-picker";
import { RewritePanel } from "./rewrite-panel";
import { editorHref, useOfficeDocument } from "./use-office-document";
import { VersionsPanel } from "./versions-panel";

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

export function DocsEditor({ id, api: injectedApi, skipGates = false, navigate, openTab, draftDelayMs }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const d = useOfficeDocument({ id, api, kind: "document", normalize: normalizeDocSpec, prepare: prepareDocForSave, problems: docProblems, navigate, draftDelayMs });
  const comments = useComments(api, d.status === "ready" ? d.docId : null);
  const cardActions = useContext(CardActionsContext);
  const [panel, setPanel] = useState(null);
  const [selected, setSelected] = useState([]);
  const [active, setActive] = useState(null);
  const [picker, setPicker] = useState(null);
  const [ask, setAsk] = useState(null);
  const [rw, setRw] = useState({ busy: false, error: null, pairs: null });

  const spec = d.spec;
  const update = d.setSpec;
  const savedById = useMemo(() => new Map((d.base?.blocks || []).map((b) => [b.id, b])), [d.base]);
  const blockById = useMemo(() => new Map((spec?.blocks || []).map((b) => [b.id, b])), [spec]);
  const label = useCallback((bid) => {
    const b = blockById.get(bid) || savedById.get(bid);
    if (!b) return "";
    return blockText(b).replace(/\s+/g, " ").slice(0, 90) || BLOCK_LABEL[b.type];
  }, [blockById, savedById]);

  // Rewrite works on saved blocks (Studio reads them from the open version).
  const selectedLive = selected.filter((bid) => blockById.has(bid));
  const eligible = selectedLive.filter((bid) => savedById.has(bid) && rewritable(savedById.get(bid)));
  const changedSinceSave = eligible.filter((bid) => !sameJson(savedById.get(bid), blockById.get(bid)));
  const rewriteNote = [
    selectedLive.length > eligible.length ? t("office.docs.rewriteNeedsSave", "New or empty blocks can't be rewritten until they are saved.") : null,
    changedSinceSave.length ? t("office.docs.rewriteChangedSinceSave", "You changed some of these since your last save. The rewrite starts from the saved words; keeping it replaces your edits to them.") : null,
  ]
    .filter(Boolean)
    .join(" ");

  async function runRewrite(choice) {
    const req = rewriteRequest({ blockIds: eligible, baseVersion: d.doc?.version, choice });
    if (req.error) return setRw({ busy: false, error: req.error, pairs: null });
    setRw({ busy: true, error: null, pairs: null });
    try {
      const blocks = await api.rewriteBlocks(d.docId, req.body);
      setRw({ busy: false, error: null, pairs: rewritePairs(spec, blocks, req.body.block_ids) });
    } catch (err) {
      setRw({ busy: false, error: err?.message || t("office.docs.rewriteFailed", "The rewrite didn't work this time. Try again."), pairs: null });
    }
  }
  function keepRewrite() {
    const pairs = rw.pairs || [];
    update((s) => applyRewrite(s, pairs));
    setRw({ busy: false, error: null, pairs: null });
    setSelected([]);
  }

  // Stable, so a keystroke re-renders only the block it changed (DocBlock is memo'd).
  const toggle = useCallback((bid) => setSelected((cur) => (cur.includes(bid) ? cur.filter((x) => x !== bid) : [...cur, bid])), []);
  const openComments = useCallback((bid) => {
    setActive(bid);
    setPanel("comments");
  }, []);
  const pickPicture = useCallback((bid) => setPicker({ blockId: bid }), []);

  const body =
    d.status !== "ready" ? (
      <EditorStatus d={d} otherHref={d.doc?.spec?.kind === "slides" ? editorHref("slides", id) : d.doc?.kind === "sheet" ? `/agentic-chat/sheets/${encodeURIComponent(id)}` : null} otherLabel={d.doc?.kind === "sheet" ? t("office.common.openInSheets", "Open in Sheets") : t("office.common.openInSlides", "Open in Slides")} />
    ) : (
      <>
        <EditorBar title={spec.title} onTitle={(value) => update((s) => ({ ...s, title: value }))} titleLabel={t("office.docs.titleLabel", "Document title")} version={d.doc?.version} dirty={d.dirty} saving={d.saving} onSave={d.save} panel={panel} onPanel={setPanel} openComments={comments.openTotal}>
          <button type="button" className={panel === "rewrite" ? `${BUTTON.secondary} bg-selected` : BUTTON.secondary} onClick={() => setPanel(panel === "rewrite" ? null : "rewrite")} aria-pressed={panel === "rewrite"} data-testid="open-rewrite">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> {selectedLive.length ? t("office.docs.rewriteCount", "Rewrite ({{count}})", { count: selectedLive.length }) : t("office.docs.rewrite", "Rewrite")}
          </button>
        </EditorBar>
        <EditorNotices doc={d} what="document" />
        <div className={`grid gap-4 ${panel ? "lg:grid-cols-[minmax(0,1fr)_20rem]" : ""}`}>
          <div className="min-w-0">
            <article className="rounded-2xl border border-line bg-raised px-5 py-6 sm:px-10" data-testid="doc-page">
              {spec.subtitle !== undefined ? (
                <input value={spec.subtitle} onChange={(e) => update((s) => ({ ...s, subtitle: e.target.value }))} placeholder={t("office.docs.subtitle", "Subtitle")} aria-label={t("office.docs.subtitle", "Subtitle")} className="mb-3 w-full bg-transparent text-sm text-muted outline-none" />
              ) : null}
              <div className="flex flex-col gap-1" data-testid="doc-blocks">
                {spec.blocks.map((b, i) => (
                  <DocBlock
                    key={b.id}
                    block={b}
                    index={i}
                    total={spec.blocks.length}
                    update={update}
                    selected={selected.includes(b.id)}
                    onToggleSelect={toggle}
                    active={active === b.id}
                    onActivate={setActive}
                    commentCount={comments.counts[b.id] || 0}
                    onComments={openComments}
                    onPickPicture={pickPicture}
                    problem={d.problemId === b.id}
                  />
                ))}
              </div>
              {spec.blocks.length === 0 ? <p className="py-6 text-center text-sm text-faint">{t("office.docs.emptyEditable", "This document is empty. Add a block to start.")}</p> : null}
              <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-dashed border-line pt-3" data-testid="add-block-row">
                <span className="mr-1 text-xs text-faint">{t("office.docs.addLabel", "Add:")}</span>
                {BLOCK_KINDS.map((k) => (
                  <button
                    key={k.type}
                    type="button"
                    className={BUTTON.ghost}
                    onClick={() => {
                      const nb = emptyBlock(k.type);
                      update((s) => insertBlock(s, s.blocks.length, nb));
                      if (k.type === "image") setPicker({ blockId: nb.id });
                    }}
                    data-testid={`add-${k.type}`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </article>
            {d.doc?.files?.length ? (
              <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="doc-downloads">
                <CardActionsContext.Provider value={{ ...cardActions, getDocument: (docId) => api.getEditableDocument(docId) }}>
                  <DownloadButtons data={{ ...d.doc, title: d.base?.title || d.doc.title }} />
                </CardActionsContext.Provider>
                {d.dirty ? <span className="text-xs text-faint">{t("office.docs.downloadsLastSaved", "Downloads are of the last saved version.")}</span> : null}
              </div>
            ) : null}
          </div>
          {panel === "comments" ? (
            <SidePanel title={t("office.docs.comments", "Comments")} onClose={() => setPanel(null)} testId="side-comments">
              <CommentsPanel
                comments={comments}
                targetId={active && savedById.has(active) ? active : null}
                note={active && !savedById.has(active) ? t("office.docs.saveFirstToComment", "Save first to comment on a new block.") : null}
                targetLabel={label}
                onSelectTarget={(bid) => setActive(bid)}
                onAsk={() =>
                  setAsk(addressCommentsMessage({ kind: "document", title: d.base?.title || spec.title, documentId: d.docId, version: d.doc?.version, threads: comments.threads, partText: label }))
                }
              />
            </SidePanel>
          ) : null}
          {panel === "versions" ? (
            <SidePanel title={t("office.viewer.versions", "Versions")} onClose={() => setPanel(null)} testId="side-versions">
              <VersionsPanel api={api} versions={d.versions} current={d.doc?.version} dirty={d.dirty} onRestore={d.restore} renderPreview={(s) => <DocPreview spec={s} />} />
            </SidePanel>
          ) : null}
          {panel === "rewrite" ? (
            <SidePanel title={t("office.docs.rewriteWithAi", "Rewrite with AI")} onClose={() => setPanel(null)} testId="side-rewrite">
              <RewritePanel
                count={eligible.length}
                onRun={runRewrite}
                busy={rw.busy}
                error={rw.error}
                pairs={rw.pairs}
                note={rewriteNote || null}
                renderBefore={(p) => <BlockView block={p.before} />}
                renderAfter={(p) => <BlockView block={p.after} />}
                onKeep={keepRewrite}
                onDiscard={() => setRw({ busy: false, error: null, pairs: null })}
              />
            </SidePanel>
          ) : null}
        </div>
      </>
    );

  return (
    <V2Page title={t("office.docs.title", "Docs")} skipGates={skipGates} testId="docs-editor">
      {body}
      {picker ? (
        <PicturePicker
          api={api}
          onClose={() => setPicker(null)}
          onPick={(assetId) => {
            update((s) => updateBlock(s, picker.blockId, { asset_id: assetId }));
            setPicker(null);
          }}
        />
      ) : null}
      {ask ? <AskAgentDialog message={ask} onClose={() => setAsk(null)} open={openTab} /> : null}
    </V2Page>
  );
}
