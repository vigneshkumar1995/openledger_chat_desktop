"use client";

/**
 * One document block in the Docs editor (R2 O1), and the read-only view
 * of a block (versions, before/after). Text is edited as the inline
 * markdown Studio renders (**bold**, *italic*, [text](https://…)); the
 * B / I / Link buttons wrap the selection. Nothing here renders HTML from
 * the spec: runs become React elements, links only http(s).
 */

import { memo, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Bold, ImagePlus, Italic, Link2, MessageSquare, Minus, Plus, Trash2 } from "lucide-react";
import { assetSrc } from "@/lib/agentic-v2/library";
import { BLOCK_KINDS, BLOCK_LABEL, LIMITS, addTableCol, addTableRow, changeBlockType, convertibleTypes, insertBlock, emptyBlock, moveBlock, parseInline, removeBlock, removeTableCol, removeTableRow, setTableCell, tableCols, toggleTableHeader, updateBlock, wrapSelection } from "./doc-model";

/** Inline markdown → React (bold, italic, http(s) links). */
export function InlineText({ text }) {
  return parseInline(text).map((r, i) => {
    if (r.link)
      return (
        <a key={i} href={r.link} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">
          {r.text}
        </a>
      );
    if (r.bold) return <strong key={i}>{r.text}</strong>;
    if (r.italic) return <em key={i}>{r.text}</em>;
    return <span key={i}>{r.text}</span>;
  });
}

const HEADING_CLASS = { 1: "text-2xl font-semibold", 2: "text-xl font-semibold", 3: "text-lg font-semibold" };

/** Block-type name in the reader's language (doc-model's BLOCK_LABEL translates when read). */
const blockLabel = (type) => BLOCK_LABEL[type];

/** A block as it reads (no editing). */
export function BlockView({ block: b }) {
  const { t } = useTranslation("agents");
  switch (b?.type) {
    case "heading":
      return (
        <p className={`${HEADING_CLASS[b.level] || HEADING_CLASS[1]} text-ink`}>
          <InlineText text={b.text} />
        </p>
      );
    case "paragraph":
      return (
        <p className="whitespace-pre-wrap text-ink">
          <InlineText text={b.text} />
        </p>
      );
    case "quote":
      return (
        <blockquote className="whitespace-pre-wrap border-l-4 border-line pl-3 italic text-muted">
          <InlineText text={b.text} />
        </blockquote>
      );
    case "bullets":
    case "numbers": {
      const Tag = b.type === "numbers" ? "ol" : "ul";
      return (
        <Tag className={`${b.type === "numbers" ? "list-decimal" : "list-disc"} pl-5 text-ink`}>
          {b.items.map((it, i) => (
            <li key={i}>
              <InlineText text={it} />
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            {b.header ? (
              <thead>
                <tr>
                  {b.header.map((h, i) => (
                    <th key={i} className="border border-line bg-selected px-2 py-1 text-left font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {b.rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, ci) => (
                    <td key={ci} className="border border-line px-2 py-1">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {b.caption ? <p className="mt-1 text-xs italic text-muted">{b.caption}</p> : null}
        </div>
      );
    case "image":
      return (
        <figure className="text-center">
          {b.asset_id ? (
            /* eslint-disable-next-line @next/next/no-img-element -- signed redirect */
            <img src={assetSrc(b.asset_id)} alt={b.caption || ""} loading="lazy" decoding="async" className="mx-auto max-h-60 rounded-lg" />
          ) : null}
          {b.caption ? <figcaption className="mt-1 text-xs italic text-muted">{b.caption}</figcaption> : null}
        </figure>
      );
    case "page_break":
      return <hr className="border-dashed border-line" aria-label={t("office.docBlock.type.pageBreak", "Page break")} />;
    case "callout":
      return (
        <aside className={`rounded-xl border-l-4 px-3 py-2 ${CALLOUT_CLASS[b.style] || CALLOUT_CLASS.note}`} data-callout={b.style}>
          {b.title ? (
            <p className="font-semibold text-ink">
              <InlineText text={b.title} />
            </p>
          ) : null}
          <p className="whitespace-pre-wrap text-ink">
            <InlineText text={b.text} />
          </p>
        </aside>
      );
    case "chart":
      return <ChartBlockView block={b} />;
    default:
      return null;
  }
}

const CALLOUT_CLASS = {
  note: "border-line bg-raised",
  tip: "border-accent bg-accent/10",
  warning: "border-danger bg-danger/10",
  key: "border-brand bg-selected",
};

/** A chart block's data as a table: the drawn chart is in the downloaded file. */
function ChartBlockView({ block: b }) {
  const { t } = useTranslation("agents");
  const c = b.chart;
  return (
    <figure className="flex flex-col gap-1" data-testid="doc-chart">
      {c.title ? <p className="font-semibold text-ink">{c.title}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr>
              <th className="border border-line bg-selected px-2 py-1 text-left font-semibold" />
              {c.series.map((s, i) => (
                <th key={i} className="border border-line bg-selected px-2 py-1 text-left font-semibold">
                  {s.name}
                  {c.unit ? ` (${c.unit})` : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {c.categories.map((label, ri) => (
              <tr key={ri}>
                <td className="border border-line px-2 py-1">{label}</td>
                {c.series.map((s, si) => (
                  <td key={si} className="border border-line px-2 py-1 tabular-nums">
                    {s.values[ri] ?? "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.insight ? <p className="text-xs text-muted">{c.insight}</p> : null}
      {b.caption || c.source ? <figcaption className="text-xs italic text-muted">{[b.caption, c.source && t("office.docBlock.chartSource", "Source: {{source}}", { source: c.source })].filter(Boolean).join(" · ")}</figcaption> : null}
    </figure>
  );
}

/** A textarea that grows with its text. */
export function AutoTextarea({ value, onChange, className = "", fieldRef, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight) el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={(el) => {
        ref.current = el;
        if (fieldRef) fieldRef.current = el;
      }}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-faint ${className}`}
      {...rest}
    />
  );
}

const iconBtn = "grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted hover:bg-selected hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent";
const smallSelect = "rounded-md border border-line bg-canvas px-1.5 py-0.5 text-xs text-ink";

/** B / I / Link for the last text field the block had focus in. */
function FormatButtons({ fieldRef, apply }) {
  const { t } = useTranslation("agents");
  const [linking, setLinking] = useState(null);
  const [url, setUrl] = useState("https://");
  const keep = (e) => e.preventDefault(); // keep the text selection
  function wrap(before, after) {
    const el = fieldRef.current;
    if (!el) return;
    const out = wrapSelection(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, before, after);
    apply(el, out);
  }
  return (
    <span className="flex items-center gap-0.5">
      <button type="button" className={iconBtn} onMouseDown={keep} onClick={() => wrap("**")} aria-label={t("office.docBlock.bold", "Bold")} title={t("office.docBlock.bold", "Bold")}>
        <Bold className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button type="button" className={iconBtn} onMouseDown={keep} onClick={() => wrap("*")} aria-label={t("office.docBlock.italic", "Italic")} title={t("office.docBlock.italic", "Italic")}>
        <Italic className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button
        type="button"
        className={iconBtn}
        onMouseDown={keep}
        onClick={() => {
          const el = fieldRef.current;
          if (el) setLinking({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
        }}
        aria-label={t("office.docBlock.link", "Link")}
        title={t("office.docBlock.link", "Link")}
      >
        <Link2 className="h-3.5 w-3.5" aria-hidden />
      </button>
      {linking ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const el = fieldRef.current;
            if (el && /^https?:\/\/\S+$/i.test(url.trim())) apply(el, wrapSelection(el.value, linking.start, linking.end, "[", `](${url.trim()})`));
            setLinking(null);
            setUrl("https://");
          }}
        >
          <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label={t("office.docBlock.linkAddress", "Link address")} className="w-40 rounded-md border border-line bg-canvas px-1.5 py-0.5 text-xs" autoFocus />
          <button type="submit" className="rounded-md bg-accent px-1.5 py-0.5 text-xs text-on-accent">
            {t("office.docBlock.addLink", "Add")}
          </button>
        </form>
      ) : null}
    </span>
  );
}

/**
 * @param {object} p
 * @param {object} p.block
 * @param {number} p.index
 * @param {number} p.total
 * @param {(fn:(spec)=>object)=>void} p.update  setSpec with a function
 * @param {boolean} p.selected  ticked for rewrite
 * @param {(id:string) => void} p.onToggleSelect  (all four get the block id, so the
 *   editor can pass the same function to every block and memo() holds)
 * @param {boolean} p.active  the comment target
 * @param {(id:string) => void} p.onActivate
 * @param {number} p.commentCount  open comments on it
 * @param {(id:string) => void} p.onComments
 * @param {(id:string) => void} p.onPickPicture
 * @param {boolean} p.problem  Studio refused this block
 */
export const DocBlock = memo(function DocBlock({ block: b, index, total, update, selected, onToggleSelect, active, onActivate, commentCount = 0, onComments, onPickPicture, problem = false }) {
  const { t } = useTranslation("agents");
  const fieldRef = useRef(null);
  const set = (patch) => update((s) => updateBlock(s, b.id, patch));
  const track = (e) => {
    if (e.target?.dataset?.field) fieldRef.current = e.target;
  };
  /** Write a formatted value back to the field it came from. */
  function applyFormat(el, out) {
    // The remembered field may be gone: the block changed type (list → text)
    // since it was focused. Formatting then does nothing rather than writing
    // into the wrong field.
    if (!el?.isConnected) {
      fieldRef.current = null;
      return;
    }
    const field = el.dataset.field;
    if (field === "text") set({ text: out.text });
    else if (field === "item") {
      if (!Array.isArray(b.items)) return;
      const i = Number(el.dataset.index);
      set({ items: b.items.map((x, j) => (j === i ? out.text : x)) });
    } else if (field === "caption") set({ caption: out.text });
    requestAnimationFrame(() => {
      try {
        el.focus();
        el.setSelectionRange(out.start, out.end);
      } catch {
        /* gone */
      }
    });
  }
  const types = convertibleTypes(b.type);
  const hasText = b.type === "paragraph" || b.type === "quote" || b.type === "heading" || b.type === "bullets" || b.type === "numbers" || b.type === "image";

  return (
    <div
      className={`group relative -mx-2 rounded-xl border px-2 py-1.5 transition-colors ${problem ? "border-danger" : active ? "border-accent/60" : selected ? "border-accent/40 bg-accent/5" : "border-transparent hover:border-line"}`}
      onFocusCapture={(e) => {
        track(e);
        onActivate(b.id);
      }}
      data-testid="doc-block"
      data-block-id={b.id}
      data-block-type={b.type}
    >
      <div className={`mb-1 flex flex-wrap items-center gap-1 ${active || selected ? "" : "opacity-0 focus-within:opacity-100 group-hover:opacity-100"}`} data-testid="block-tools">
        <label className="flex items-center gap-1 pr-1 text-[11px] text-muted">
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(b.id)} aria-label={t("office.docBlock.selectBlock", "Select {{block}} {{n}}", { block: blockLabel(b.type)?.toLowerCase() || t("office.docBlock.blockFallback", "block"), n: index + 1 })} data-testid="select-block" />
          {blockLabel(b.type)}
        </label>
        {types.length ? (
          <select className={smallSelect} value="" onChange={(e) => e.target.value && update((s) => changeBlockType(s, b.id, e.target.value))} aria-label={t("office.docBlock.changeTo", "Change to")} data-testid="change-type">
            <option value="">{t("office.docBlock.changeToOption", "Change to…")}</option>
            {types.map((ty) => (
              <option key={ty} value={ty}>
                {blockLabel(ty)}
              </option>
            ))}
          </select>
        ) : null}
        {b.type === "heading" ? (
          <select className={smallSelect} value={b.level} onChange={(e) => set({ level: Number(e.target.value) })} aria-label={t("office.docBlock.headingSize", "Heading size")}>
            <option value={1}>{t("office.docBlock.headingLarge", "Large")}</option>
            <option value={2}>{t("office.docBlock.headingMedium", "Medium")}</option>
            <option value={3}>{t("office.docBlock.headingSmall", "Small")}</option>
          </select>
        ) : null}
        {hasText ? <FormatButtons fieldRef={fieldRef} apply={applyFormat} /> : null}
        <span className="ml-auto flex items-center gap-0.5">
          <button type="button" className={iconBtn} onClick={() => onComments(b.id)} aria-label={commentCount ? t("office.docBlock.commentsCount", "Comments ({{n}})", { n: commentCount }) : t("office.docBlock.comment", "Comment")} title={t("office.docBlock.comment", "Comment")} data-testid="block-comment">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            {commentCount ? <span className="sr-only">{commentCount}</span> : null}
          </button>
          <button type="button" className={iconBtn} disabled={index === 0} onClick={() => update((s) => moveBlock(s, b.id, -1))} aria-label={t("office.docBlock.moveUp", "Move up")} data-testid="move-up">
            <ArrowUp className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button type="button" className={iconBtn} disabled={index === total - 1} onClick={() => update((s) => moveBlock(s, b.id, 1))} aria-label={t("office.docBlock.moveDown", "Move down")} data-testid="move-down">
            <ArrowDown className="h-3.5 w-3.5" aria-hidden />
          </button>
          <select
            className={smallSelect}
            value=""
            onChange={(e) => {
              const ty = e.target.value;
              if (ty) update((s) => insertBlock(s, s.blocks.findIndex((x) => x.id === b.id) + 1, emptyBlock(ty)));
            }}
            aria-label={t("office.docBlock.addBelow", "Add below")}
            data-testid="add-below"
          >
            <option value="">{t("office.docBlock.addBelowOption", "Add below…")}</option>
            {BLOCK_KINDS.map((k) => (
              <option key={k.type} value={k.type}>
                {k.label}
              </option>
            ))}
          </select>
          <button type="button" className={`${iconBtn} hover:text-danger`} onClick={() => update((s) => removeBlock(s, b.id))} aria-label={t("office.docBlock.deleteBlock", "Delete block")} data-testid="delete-block">
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </span>
      </div>
      {commentCount ? (
        <button type="button" onClick={() => onComments(b.id)} className="absolute -right-3 top-2 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-on-accent" aria-label={t("office.docBlock.openComments", { count: commentCount, defaultValue_one: "{{count}} open comment", defaultValue_other: "{{count}} open comments" })} data-testid="block-comment-count">
          {commentCount}
        </button>
      ) : null}
      <BlockFields block={b} set={set} update={update} onPickPicture={() => onPickPicture(b.id)} />
    </div>
  );
});

function BlockFields({ block: b, set, update, onPickPicture }) {
  const { t } = useTranslation("agents");
  switch (b.type) {
    case "heading":
      return <AutoTextarea value={b.text} onChange={(text) => set({ text })} data-field="text" placeholder={t("office.docBlock.type.heading", "Heading")} aria-label={t("office.docBlock.headingText", "Heading text")} maxLength={LIMITS.title * 2} className={`${HEADING_CLASS[b.level] || HEADING_CLASS[1]} text-ink`} />;
    case "paragraph":
      return <AutoTextarea value={b.text} onChange={(text) => set({ text })} data-field="text" placeholder={t("office.docBlock.writeSomething", "Write something")} aria-label={t("office.docBlock.type.paragraph", "Text")} maxLength={LIMITS.text} className="text-sm leading-relaxed text-ink" />;
    case "quote":
      return (
        <div className="border-l-4 border-line pl-3">
          <AutoTextarea value={b.text} onChange={(text) => set({ text })} data-field="text" placeholder={t("office.docBlock.type.quote", "Quote")} aria-label={t("office.docBlock.type.quote", "Quote")} maxLength={LIMITS.text} className="text-sm italic text-muted" />
        </div>
      );
    case "bullets":
    case "numbers":
      return <ListFields block={b} set={set} />;
    case "table":
      return <TableFields block={b} update={update} />;
    case "image":
      return (
        <figure className="flex flex-col items-center gap-1.5">
          {b.asset_id ? (
            /* eslint-disable-next-line @next/next/no-img-element -- signed redirect */
            <img src={assetSrc(b.asset_id)} alt={b.caption || ""} loading="lazy" decoding="async" className="max-h-72 rounded-lg" />
          ) : (
            <div className="grid h-24 w-full place-items-center rounded-lg border border-dashed border-line text-xs text-faint">{t("office.docBlock.noPicture", "No picture yet")}</div>
          )}
          <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-accent hover:bg-selected" onClick={onPickPicture} data-testid="pick-picture">
            <ImagePlus className="h-3.5 w-3.5" aria-hidden /> {b.asset_id ? t("office.docBlock.changePicture", "Change picture") : t("office.docBlock.pickPicture", "Pick a picture")}
          </button>
          <input value={b.caption || ""} onChange={(e) => set({ caption: e.target.value.slice(0, LIMITS.caption) })} data-field="caption" placeholder={t("office.docBlock.captionOptional", "Caption (optional)")} aria-label={t("office.docBlock.caption", "Caption")} className="w-full bg-transparent text-center text-xs italic text-muted outline-none placeholder:text-faint" />
        </figure>
      );
    case "page_break":
      return (
        <div className="flex items-center gap-2 py-1 text-[11px] uppercase tracking-wide text-faint" aria-label={t("office.docBlock.type.pageBreak", "Page break")}>
          <span className="h-px flex-1 border-t border-dashed border-line" /> {t("office.docBlock.type.pageBreak", "Page break")} <span className="h-px flex-1 border-t border-dashed border-line" />
        </div>
      );
    default:
      return <BlockView block={b} />;
  }
}

function ListFields({ block: b, set }) {
  const { t } = useTranslation("agents");
  const refs = useRef([]);
  const focusItem = (i) => requestAnimationFrame(() => refs.current[i]?.focus());
  const setItem = (i, v) => set({ items: b.items.map((x, j) => (j === i ? v : x)) });
  return (
    <ul className={`${b.type === "numbers" ? "list-decimal" : "list-disc"} flex flex-col gap-0.5 pl-6 text-sm text-ink`}>
      {b.items.map((it, i) => (
        <li key={i}>
          <input
            ref={(el) => (refs.current[i] = el)}
            value={it}
            onChange={(e) => setItem(i, e.target.value.slice(0, LIMITS.item))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (b.items.length >= LIMITS.listItems) return;
                const at = e.currentTarget.selectionStart ?? it.length;
                const items = [...b.items];
                items.splice(i, 1, it.slice(0, at), it.slice(at));
                set({ items });
                focusItem(i + 1);
              } else if (e.key === "Backspace" && !it && b.items.length > 1) {
                e.preventDefault();
                set({ items: b.items.filter((_, j) => j !== i) });
                focusItem(Math.max(0, i - 1));
              }
            }}
            data-field="item"
            data-index={i}
            placeholder={t("office.docBlock.listItem", "List item")}
            aria-label={t("office.docBlock.itemN", "Item {{n}}", { n: i + 1 })}
            className="w-full bg-transparent outline-none placeholder:text-faint"
          />
        </li>
      ))}
    </ul>
  );
}

function TableFields({ block: b, update }) {
  const { t } = useTranslation("agents");
  const cols = tableCols(b);
  const cell = "w-full min-w-[5rem] bg-transparent px-1.5 py-1 text-xs outline-none focus:bg-selected";
  return (
    <div className="flex flex-col gap-1" data-testid="table-editor">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} className="px-0.5 pb-0.5 text-right">
                  <button type="button" className="rounded px-1 text-[10px] text-faint hover:bg-selected hover:text-danger disabled:opacity-30" disabled={cols <= 1} onClick={() => update((s) => removeTableCol(s, b.id, c))} aria-label={t("office.docBlock.removeColumn", "Remove column {{n}}", { n: c + 1 })} data-testid="remove-col">
                    <Minus className="inline h-3 w-3" aria-hidden />
                  </button>
                </th>
              ))}
              <th />
            </tr>
            {b.header ? (
              <tr>
                {Array.from({ length: cols }, (_, c) => (
                  <th key={c} className="border border-line bg-selected p-0">
                    <input value={b.header[c] ?? ""} onChange={(e) => update((s) => setTableCell(s, b.id, -1, c, e.target.value))} aria-label={t("office.docBlock.headerN", "Header {{n}}", { n: c + 1 })} className={`${cell} font-semibold`} />
                  </th>
                ))}
                <th />
              </tr>
            ) : null}
          </thead>
          <tbody>
            {b.rows.map((r, ri) => (
              <tr key={ri}>
                {Array.from({ length: cols }, (_, c) => (
                  <td key={c} className="border border-line p-0">
                    <input value={r[c] ?? ""} onChange={(e) => update((s) => setTableCell(s, b.id, ri, c, e.target.value))} aria-label={t("office.docBlock.cellN", "Row {{row}}, column {{col}}", { row: ri + 1, col: c + 1 })} className={cell} />
                  </td>
                ))}
                <td className="pl-0.5">
                  <button type="button" className="rounded px-1 text-faint hover:bg-selected hover:text-danger disabled:opacity-30" disabled={b.rows.length <= 1} onClick={() => update((s) => removeTableRow(s, b.id, ri))} aria-label={t("office.docBlock.removeRow", "Remove row {{n}}", { n: ri + 1 })} data-testid="remove-row">
                    <Minus className="h-3 w-3" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-1 text-xs">
        <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-muted hover:bg-selected hover:text-ink disabled:opacity-40" disabled={b.rows.length >= LIMITS.tableRows} onClick={() => update((s) => addTableRow(s, b.id))} data-testid="add-row">
          <Plus className="h-3 w-3" aria-hidden /> {t("office.docBlock.addRow", "Row")}
        </button>
        <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-muted hover:bg-selected hover:text-ink disabled:opacity-40" disabled={cols >= LIMITS.tableCols} onClick={() => update((s) => addTableCol(s, b.id))} data-testid="add-col">
          <Plus className="h-3 w-3" aria-hidden /> {t("office.docBlock.addColumn", "Column")}
        </button>
        <label className="ml-auto flex items-center gap-1 text-muted">
          <input type="checkbox" checked={Boolean(b.header)} onChange={() => update((s) => toggleTableHeader(s, b.id))} /> {t("office.docBlock.headerRow", "Header row")}
        </label>
      </div>
    </div>
  );
}
