"use client";

/**
 * The Slides editor (R2 O2–O4, plan §3.4): /agentic-chat/slides/:id.
 * ------------------------------------------------------------------
 * A strip of real slide previews (drawn from the spec with the PPTX
 * themes), the open slide large, and its fields: title, points, two
 * columns, quote, picture, speaker notes. Change layout, reorder (drag in
 * the strip or the arrows), add, duplicate, delete, change theme, present
 * full screen. Same draft / save / conflict / versions / comments as Docs;
 * AI rewrite works on the open slide or on its speaker notes.
 */

import { useCallback, useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { ArrowDown, ArrowUp, Copy, ImagePlus, MessageSquare, Play, Plus, Sparkles, Trash2, X } from "lucide-react";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { BUTTON } from "../cards/card-shell";
import { CardActionsContext } from "../cards/card-actions";
import { DownloadButtons } from "../cards/document-card";
import { V2Page } from "../v2-page";
import { AskAgentDialog } from "./ask-agent-dialog";
import { CommentsPanel, useComments } from "./comments-panel";
import { AutoTextarea } from "./doc-block";
import { REWRITE_PRESETS, addressCommentsMessage, rewriteRequest, sameJson } from "./doc-model";
import { EditorBar, EditorNotices, EditorStatus, SidePanel } from "./editor-chrome";
import { PicturePicker } from "./picture-picker";
import { PresentMode } from "./present-mode";
import { RewritePanel } from "./rewrite-panel";
import { SlidePreview, previewFor } from "./slide-preview";
import { LAYOUT_LABEL, SLIDE_LAYOUTS, SLIDE_LIMITS, SLIDE_ASPECTS, SLIDE_THEMES, cleanAspect, addSlide, applySlideRewrite, changeLayout, cleanColors, duplicateSlide, emptySlide, moveSlide, moveSlideTo, normalizeSlidesSpec, prepareSlidesForSave, removeSlide, slideProblems, slideRewritePairs, slideText, updateSlide } from "./slide-model";
import { editorHref, useOfficeDocument } from "./use-office-document";
import { VersionsPanel } from "./versions-panel";

/** The theme menu's entry for a deck with its own colours (not a theme name). */
const CUSTOM_THEME = "custom";
const field = "w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink outline-none focus:border-accent";
const iconBtn = "grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-selected hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";

/** Menu names in the reader's language (slide-model's labels are the English). */
const LAYOUT_NAME = {
  title: msg("agents:office.slidesEditor.layout.title", "Title"),
  section: msg("agents:office.slidesEditor.layout.section", "Section"),
  bullets: msg("agents:office.slidesEditor.layout.bullets", "Bullets"),
  two_column: msg("agents:office.slidesEditor.layout.twoColumn", "Two columns"),
  image: msg("agents:office.slidesEditor.layout.image", "Picture"),
  quote: msg("agents:office.slidesEditor.layout.quote", "Quote"),
};
const ASPECT_NAME = {
  "16:9": msg("agents:office.slidesEditor.aspect.wide", "Wide (16:9)"),
  "1:1": msg("agents:office.slidesEditor.aspect.square", "Square (1:1)"),
  "4:5": msg("agents:office.slidesEditor.aspect.portrait", "Portrait (4:5)"),
};
const THEME_NAME = {
  light: msg("agents:office.slidesEditor.theme.light", "Light theme"),
  dark: msg("agents:office.slidesEditor.theme.dark", "Dark theme"),
  brand: msg("agents:office.slidesEditor.theme.brand", "Brand theme"),
};

/** Points as one per line (blank lines are dropped when saving). */
function PointsField({ label, value, onChange, testId }) {
  const { t } = useTranslation("agents");
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <AutoTextarea
        value={(value || []).join("\n")}
        onChange={(v) => onChange(v.split("\n").slice(0, SLIDE_LIMITS.bullets).map((x) => x.slice(0, SLIDE_LIMITS.item)))}
        className={`${field} min-h-[4.5rem]`}
        placeholder={t("office.slidesEditor.onePointPerLine", "One point per line")}
        aria-label={label}
        data-testid={testId}
      />
    </label>
  );
}

function DeckPreview({ spec }) {
  const { t } = useTranslation("agents");
  const s = normalizeSlidesSpec(spec);
  return (
    <ol className="grid grid-cols-2 gap-1.5">
      {s.slides.map((sl, i) => (
        <li key={sl.id}>
          <SlidePreview slide={sl} theme={s.theme} aspect={s.aspect} colors={s.colors} className="rounded border border-line" label={t("office.slidesEditor.slideN", "Slide {{n}}", { n: i + 1 })} />
        </li>
      ))}
    </ol>
  );
}

export function SlidesEditor({ id, api: injectedApi, skipGates = false, navigate, openTab, draftDelayMs }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const d = useOfficeDocument({ id, api, kind: "slides", normalize: normalizeSlidesSpec, prepare: prepareSlidesForSave, problems: slideProblems, navigate, draftDelayMs });
  const comments = useComments(api, d.status === "ready" ? d.docId : null);
  const cardActions = useContext(CardActionsContext);
  const [panel, setPanel] = useState(null);
  const [currentId, setCurrentId] = useState(null);
  const [picker, setPicker] = useState(false);
  const [presenting, setPresenting] = useState(null);
  const [ask, setAsk] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [part, setPart] = useState("slide");
  const [rw, setRw] = useState({ busy: false, error: null, pairs: null, part: "slide" });

  const spec = d.spec;
  const update = d.setSpec;
  const slides = useMemo(() => spec?.slides || [], [spec]);
  const index = Math.max(0, slides.findIndex((s) => s.id === currentId));
  const slide = slides[index] || null;
  const savedById = useMemo(() => new Map((d.base?.slides || []).map((s) => [s.id, s])), [d.base]);
  const layoutName = (layout) => (LAYOUT_NAME[layout] ? tm(t, LAYOUT_NAME[layout]) : LAYOUT_LABEL[layout]);
  // English: it goes into the message the agent is asked to act on.
  const partLabel = useCallback(
    (sid) => {
      const i = slides.findIndex((s) => s.id === sid);
      const s = slides[i] || savedById.get(sid);
      if (!s) return "";
      return `${i >= 0 ? `Slide ${i + 1}: ` : ""}${s.title || LAYOUT_LABEL[s.layout]}`;
    },
    [slides, savedById],
  );
  // The same words in the reader's language, for the comments panel.
  const label = useCallback(
    (sid) => {
      const i = slides.findIndex((s) => s.id === sid);
      const s = slides[i] || savedById.get(sid);
      if (!s) return "";
      const what = s.title || (LAYOUT_NAME[s.layout] ? tm(t, LAYOUT_NAME[s.layout]) : LAYOUT_LABEL[s.layout]);
      return i >= 0 ? t("office.slidesEditor.slideNamed", "Slide {{n}}: {{name}}", { n: i + 1, name: what }) : what;
    },
    [slides, savedById, t],
  );
  const set = (patch) => slide && update((s) => updateSlide(s, slide.id, patch));

  // Rewrite: the open slide as saved.
  const saved = slide ? savedById.get(slide.id) : null;
  const canRewrite = Boolean(saved && (part === "notes" ? saved.notes : slideText(saved)));
  const rewriteNote = !slide
    ? null
    : !saved
      ? t("office.slidesEditor.rewriteSaveFirst", "Save first to rewrite a new slide.")
      : part === "notes" && !saved.notes
        ? t("office.slidesEditor.rewriteNoNotes", "This slide has no saved speaker notes yet.")
        : !sameJson(saved, slide)
          ? t("office.slidesEditor.rewriteChanged", "You changed this slide since your last save. The rewrite starts from the saved version; keeping it replaces your edits.")
          : null;

  async function runRewrite(choice) {
    const req = rewriteRequest({ blockIds: [slide.id], baseVersion: d.doc?.version, choice });
    if (req.error) return setRw({ busy: false, error: req.error, pairs: null, part });
    let body = req.body;
    if (part === "notes") {
      const how = body.instruction || REWRITE_PRESETS.find((p) => p.id === body.preset)?.instruction || "";
      body = { block_ids: body.block_ids, base_version: body.base_version, instruction: `Rewrite only the speaker notes, not the slide. ${how}`.slice(0, 500) };
    }
    setRw({ busy: true, error: null, pairs: null, part });
    try {
      const blocks = await api.rewriteBlocks(d.docId, body);
      setRw({ busy: false, error: null, pairs: slideRewritePairs(spec, blocks, [slide.id], part), part });
    } catch (err) {
      setRw({ busy: false, error: err?.message || t("office.slidesEditor.rewriteFailed", "The rewrite didn't work this time. Try again."), pairs: null, part });
    }
  }

  const strip = (
    <ol className="flex gap-2 overflow-x-auto pb-1 lg:max-h-[calc(100vh-10rem)] lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0 lg:pr-1" aria-label={t("office.slidesEditor.slides", "Slides")} data-testid="slide-strip">
      {slides.map((s, i) => (
        <li
          key={s.id}
          draggable
          onDragStart={() => setDragId(s.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (dragId && dragId !== s.id) update((sp) => moveSlideTo(sp, dragId, i));
            setDragId(null);
          }}
          className="relative w-36 shrink-0 lg:w-full"
          data-testid="strip-item"
          data-slide-id={s.id}
        >
          <button type="button" onClick={() => setCurrentId(s.id)} aria-current={s.id === slide?.id ? "true" : undefined} aria-label={s.title ? t("office.slidesEditor.slideNamed", "Slide {{n}}: {{name}}", { n: i + 1, name: s.title }) : t("office.slidesEditor.slideN", "Slide {{n}}", { n: i + 1 })} className={`block w-full overflow-hidden rounded-lg border-2 ${s.id === slide?.id ? "border-accent" : "border-line hover:border-faint"} ${d.problemId === s.id ? "ring-2 ring-danger" : ""}`}>
            <SlidePreview slide={s} image={d.dirty ? null : previewFor(d.doc?.previews, i)} theme={spec.theme} aspect={spec.aspect} colors={spec.colors} />
          </button>
          <span className="absolute left-1 top-1 rounded bg-black/50 px-1 text-[10px] tabular-nums text-white">{i + 1}</span>
          {comments.counts[s.id] ? (
            <span className="absolute right-1 top-1 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-on-accent" aria-label={t("office.slidesEditor.openComments", { count: comments.counts[s.id], defaultValue_one: "{{count}} open comment", defaultValue_other: "{{count}} open comments" })}>
              {comments.counts[s.id]}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );

  const customColors = Boolean(cleanColors(spec?.colors));
  const body =
    d.status !== "ready" ? (
      <EditorStatus d={d} otherHref={d.doc?.spec?.kind === "document" ? editorHref("document", id) : d.doc?.kind === "sheet" ? `/agentic-chat/sheets/${encodeURIComponent(id)}` : null} otherLabel={d.doc?.kind === "sheet" ? t("office.slidesEditor.openInSheets", "Open in Sheets") : t("office.slidesEditor.openInDocs", "Open in Docs")} />
    ) : (
      <>
        <EditorBar title={spec.title} onTitle={(v) => update((s) => ({ ...s, title: v }))} titleLabel={t("office.slidesEditor.presentationTitle", "Presentation title")} version={d.doc?.version} dirty={d.dirty} saving={d.saving} onSave={d.save} panel={panel} onPanel={setPanel} openComments={comments.openTotal}>
          <select value={cleanAspect(spec.aspect)} onChange={(e) => update((s) => ({ ...s, aspect: cleanAspect(e.target.value) }))} aria-label={t("office.slidesEditor.slideShape", "Slide shape")} className="rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink" data-testid="aspect-select">
            {Object.values(SLIDE_ASPECTS).map((a) => (
              <option key={a.id} value={a.id}>
                {ASPECT_NAME[a.id] ? tm(t, ASPECT_NAME[a.id]) : a.label}
              </option>
            ))}
          </select>
          {/* A deck with its own colours (e.g. yellow and black) says so; picking a theme replaces them. */}
          <select value={customColors ? CUSTOM_THEME : spec.theme} onChange={(e) => e.target.value !== CUSTOM_THEME && update(({ colors: _own, ...s }) => ({ ...s, theme: e.target.value }))} aria-label={t("office.slidesEditor.themeLabel", "Theme")} className="rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink" data-testid="theme-select">
            {customColors ? <option value={CUSTOM_THEME}>{t("office.slidesEditor.customColours", "Custom colours")}</option> : null}
            {Object.entries(SLIDE_THEMES).map(([k, th]) => (
              <option key={k} value={k}>
                {THEME_NAME[k] ? tm(t, THEME_NAME[k]) : t("office.slidesEditor.themeNamed", "{{name}} theme", { name: th.label })}
              </option>
            ))}
          </select>
          <button type="button" className={panel === "rewrite" ? `${BUTTON.secondary} bg-selected` : BUTTON.secondary} onClick={() => setPanel(panel === "rewrite" ? null : "rewrite")} aria-pressed={panel === "rewrite"} data-testid="open-rewrite">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t("office.slidesEditor.rewrite", "Rewrite")}
          </button>
          <button type="button" className={BUTTON.secondary} onClick={() => setPresenting(index)} data-testid="present">
            <Play className="h-3.5 w-3.5" aria-hidden /> {t("office.slidesEditor.present", "Present")}
          </button>
        </EditorBar>
        <EditorNotices doc={d} what="presentation" />
        <div className={`grid gap-4 lg:grid-cols-[10rem_minmax(0,1fr)] ${panel ? "xl:grid-cols-[10rem_minmax(0,1fr)_20rem]" : ""}`}>
          <div className="min-w-0">
            {strip}
            <button type="button" className={`${BUTTON.ghost} mt-2 w-full`} disabled={slides.length >= SLIDE_LIMITS.slides} onClick={() => {
                const ns = emptySlide("bullets");
                update((s) => addSlide(s, s.slides[s.slides.length - 1]?.id, "bullets", ns));
                setCurrentId(ns.id);
              }} data-testid="add-slide-end">
              <Plus className="h-3.5 w-3.5" aria-hidden /> {t("office.slidesEditor.addSlide", "Add slide")}
            </button>
          </div>
          {slide ? (
            <div className="min-w-0" data-testid="slide-editor" data-slide-id={slide.id}>
              <div className="mb-2 flex flex-wrap items-center gap-1">
                <span className="mr-1 text-xs tabular-nums text-faint">
                  {t("office.slidesEditor.slideOf", "Slide {{n}} of {{total}}", { n: index + 1, total: slides.length })}
                </span>
                <select value={slide.layout} onChange={(e) => update((s) => changeLayout(s, slide.id, e.target.value))} aria-label={t("office.slidesEditor.layoutLabel", "Layout")} className="rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink" data-testid="layout-select">
                  {SLIDE_LAYOUTS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {layoutName(l.id) || l.label}
                    </option>
                  ))}
                </select>
                <span className="ml-auto flex items-center gap-0.5">
                  <button type="button" className={iconBtn} onClick={() => update((s) => moveSlide(s, slide.id, -1))} disabled={index === 0} aria-label={t("office.slidesEditor.moveUp", "Move slide up")} data-testid="slide-up">
                    <ArrowUp className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" className={iconBtn} onClick={() => update((s) => moveSlide(s, slide.id, 1))} disabled={index === slides.length - 1} aria-label={t("office.slidesEditor.moveDown", "Move slide down")} data-testid="slide-down">
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" className={iconBtn} onClick={() => {
                      const ns = emptySlide("bullets");
                      update((s) => addSlide(s, slide.id, "bullets", ns));
                      setCurrentId(ns.id);
                    }} disabled={slides.length >= SLIDE_LIMITS.slides} aria-label={t("office.slidesEditor.addAfter", "Add slide after this one")} data-testid="slide-add">
                    <Plus className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" className={iconBtn} onClick={() => update((s) => duplicateSlide(s, slide.id))} disabled={slides.length >= SLIDE_LIMITS.slides} aria-label={t("office.slidesEditor.duplicate", "Duplicate slide")} data-testid="slide-duplicate">
                    <Copy className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() => {
                      setPanel("comments");
                    }}
                    aria-label={t("office.slidesEditor.commentsOnSlide", "Comments on this slide")}
                    data-testid="slide-comment"
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    className={`${iconBtn} hover:text-danger`}
                    onClick={() => {
                      const next = slides[index + 1] || slides[index - 1];
                      update((s) => removeSlide(s, slide.id));
                      if (next) setCurrentId(next.id);
                    }}
                    disabled={slides.length <= 1}
                    aria-label={t("office.slidesEditor.delete", "Delete slide")}
                    data-testid="slide-delete"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </span>
              </div>
              <SlidePreview slide={slide} image={d.dirty ? null : previewFor(d.doc?.previews, index)} theme={spec.theme} aspect={spec.aspect} colors={spec.colors} className={`rounded-xl border ${d.problemId === slide.id ? "border-danger" : "border-line"} shadow-sm`} label={t("office.slidesEditor.slidePreview", "Slide {{n}} preview", { n: index + 1 })} />
              <div className="mt-3 grid gap-3 rounded-2xl border border-line bg-raised p-3" data-testid="slide-fields">
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {slide.layout === "quote" ? t("office.slidesEditor.quoteWho", "Who said it (or the quote, if there are no lines below)") : slide.layout === "image" ? t("office.slidesEditor.titleOptional", "Title (optional)") : t("office.slidesEditor.title", "Title")}
                  <input value={slide.title} onChange={(e) => set({ title: e.target.value.slice(0, SLIDE_LIMITS.title) })} className={field} aria-label={t("office.slidesEditor.slideTitle", "Slide title")} data-testid="slide-title-input" />
                </label>
                {slide.layout === "bullets" ? <PointsField label={t("office.slidesEditor.points", "Points")} value={slide.bullets} onChange={(bullets) => set({ bullets })} testId="slide-bullets" /> : null}
                {slide.layout === "title" || slide.layout === "section" ? <PointsField label={t("office.slidesEditor.subtitleLines", "Subtitle lines (optional)")} value={slide.bullets} onChange={(bullets) => set({ bullets })} testId="slide-bullets" /> : null}
                {slide.layout === "quote" ? <PointsField label={t("office.slidesEditor.layout.quote", "Quote")} value={slide.bullets} onChange={(bullets) => set({ bullets })} testId="slide-bullets" /> : null}
                {slide.layout === "two_column" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <PointsField label={t("office.slidesEditor.leftColumn", "Left column")} value={slide.left} onChange={(left) => set({ left })} testId="slide-left" />
                    <PointsField label={t("office.slidesEditor.rightColumn", "Right column")} value={slide.right} onChange={(right) => set({ right })} testId="slide-right" />
                  </div>
                ) : null}
                {slide.layout === "image" || slide.layout === "bullets" ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span>{slide.layout === "image" ? t("office.slidesEditor.layout.image", "Picture") : t("office.slidesEditor.pictureBeside", "Picture beside the points (optional)")}</span>
                    <button type="button" className={BUTTON.secondary} onClick={() => setPicker(true)} data-testid="slide-pick-picture">
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden /> {slide.image_asset_id ? t("office.slidesEditor.changePicture", "Change picture") : t("office.slidesEditor.pickPicture", "Pick a picture")}
                    </button>
                    {slide.image_asset_id && slide.layout !== "image" ? (
                      <button type="button" className={BUTTON.ghost} onClick={() => set({ image_asset_id: undefined })} data-testid="slide-remove-picture">
                        <X className="h-3.5 w-3.5" aria-hidden /> {t("office.slidesEditor.removePicture", "Remove picture")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {t("office.slidesEditor.speakerNotes", "Speaker notes")}
                  <AutoTextarea value={slide.notes || ""} onChange={(v) => set({ notes: v.slice(0, SLIDE_LIMITS.notes) })} className={`${field} min-h-[3.5rem]`} placeholder={t("office.slidesEditor.notesPlaceholder", "What to say on this slide (only you see these)")} aria-label={t("office.slidesEditor.speakerNotes", "Speaker notes")} data-testid="slide-notes" />
                </label>
              </div>
              {d.doc?.files?.length ? (
                <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="doc-downloads">
                  <CardActionsContext.Provider value={{ ...cardActions, getDocument: (docId) => api.getEditableDocument(docId) }}>
                    <DownloadButtons data={{ ...d.doc, title: d.base?.title || d.doc.title }} />
                  </CardActionsContext.Provider>
                  {d.dirty ? <span className="text-xs text-faint">{t("office.slidesEditor.downloadsSaved", "Downloads are of the last saved version.")}</span> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {panel === "comments" ? (
            <SidePanel title={t("office.slidesEditor.comments", "Comments")} onClose={() => setPanel(null)} testId="side-comments">
              <CommentsPanel
                comments={comments}
                targetNoun="slide"
                targetId={slide && savedById.has(slide.id) ? slide.id : null}
                note={slide && !savedById.has(slide.id) ? t("office.slidesEditor.commentSaveFirst", "Save first to comment on a new slide.") : null}
                targetLabel={label}
                onSelectTarget={(sid) => setCurrentId(sid)}
                onAsk={() => setAsk(addressCommentsMessage({ kind: "slides", title: d.base?.title || spec.title, documentId: d.docId, version: d.doc?.version, threads: comments.threads, partText: partLabel }))}
              />
            </SidePanel>
          ) : null}
          {panel === "versions" ? (
            <SidePanel title={t("office.slidesEditor.versions", "Versions")} onClose={() => setPanel(null)} testId="side-versions">
              <VersionsPanel api={api} versions={d.versions} current={d.doc?.version} dirty={d.dirty} onRestore={d.restore} renderPreview={(s) => <DeckPreview spec={s} />} />
            </SidePanel>
          ) : null}
          {panel === "rewrite" ? (
            <SidePanel title={t("office.slidesEditor.rewriteWithAi", "Rewrite with AI")} onClose={() => setPanel(null)} testId="side-rewrite">
              <RewritePanel
                noun="slide"
                count={canRewrite ? 1 : 0}
                onRun={runRewrite}
                busy={rw.busy}
                error={rw.error}
                pairs={rw.pairs}
                note={rewriteNote}
                extra={
                  <div className="flex gap-1" role="radiogroup" aria-label={t("office.slidesEditor.whatToRewrite", "What to rewrite")}>
                    {[
                      ["slide", t("office.slidesEditor.partSlide", "The slide")],
                      ["notes", t("office.slidesEditor.partNotes", "Its speaker notes")],
                    ].map(([k, l]) => (
                      <button key={k} type="button" role="radio" aria-checked={part === k} onClick={() => setPart(k)} className={`rounded-lg px-2.5 py-1 text-xs ${part === k ? "bg-selected text-ink" : "text-muted hover:text-ink"}`} data-testid={`rewrite-part-${k}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                }
                renderBefore={(p) => (rw.part === "notes" ? <p className="whitespace-pre-wrap">{p.before.notes}</p> : <SlidePreview slide={p.before} theme={spec.theme} aspect={spec.aspect} colors={spec.colors} className="rounded" />)}
                renderAfter={(p) => (rw.part === "notes" ? <p className="whitespace-pre-wrap">{p.after.notes}</p> : <SlidePreview slide={p.after} theme={spec.theme} aspect={spec.aspect} colors={spec.colors} className="rounded" />)}
                onKeep={() => {
                  const pairs = rw.pairs || [];
                  update((s) => applySlideRewrite(s, pairs));
                  setRw({ busy: false, error: null, pairs: null, part });
                }}
                onDiscard={() => setRw({ busy: false, error: null, pairs: null, part })}
              />
            </SidePanel>
          ) : null}
        </div>
      </>
    );

  return (
    <V2Page title={t("office.slidesEditor.slides", "Slides")} skipGates={skipGates} testId="slides-editor">
      {body}
      {picker && slide ? (
        <PicturePicker
          api={api}
          onClose={() => setPicker(false)}
          onPick={(assetId) => {
            set({ image_asset_id: assetId });
            setPicker(false);
          }}
        />
      ) : null}
      {presenting !== null && slides.length ? <PresentMode slides={prepareSlidesForSave(spec).spec.slides} previews={d.dirty ? undefined : d.doc?.previews} theme={spec.theme} aspect={spec.aspect} colors={spec.colors} start={presenting} onClose={() => setPresenting(null)} /> : null}
      {ask ? <AskAgentDialog message={ask} onClose={() => setAsk(null)} open={openTab} /> : null}
    </V2Page>
  );
}
