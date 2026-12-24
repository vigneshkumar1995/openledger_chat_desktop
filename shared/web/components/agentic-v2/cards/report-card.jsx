"use client";

/**
 * A research report (F7): a `deep_research` answer drawn as a report —
 * title, intro, collapsible sections, sources, Copy, Download (.md),
 * Download (.html: self-contained and styled, F24) and Print / save as PDF.
 * Used for `report` cards and, by TurnBody, for any turn whose answer is
 * a research report (see isResearchReport). The text itself is the
 * answer markdown, so nothing is lost if this card can't parse it.
 */

import { useState } from "react";
import { Check, Copy, Download, FileCode2, FileText, Printer } from "lucide-react";
import { RenderedMarkdown } from "@/components/chat/rendered-markdown";
import { CitationList, toCitation } from "@/components/chat/source-citations";
import { parseReport, reportFilename, reportMarkdown } from "@/lib/agentic-v2/answer-meta";
import { CARD_BUTTON, CardShell } from "./card-shell";
import { useTranslation } from "react-i18next";

function saveFile(text, type, filename) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Print the self-contained report from a hidden iframe (no popup to block). */
export function printHtml(html, doc = document) {
  const frame = doc.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  /* ⚠️ SANDBOXED, NO SCRIPTS. The report is model-written HTML; without a
     sandbox any script in it ran with this app's origin and cookies.
     allow-same-origin lets this page call print() on it, allow-modals
     lets that print dialog open. */
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  frame.srcdoc = html;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      setTimeout(() => frame.remove(), 60_000);
    }
  };
  doc.body.appendChild(frame);
  return frame;
}

export function ReportView({ markdown, exportMarkdown, sources = [], title: forcedTitle }) {
  const { t } = useTranslation("agents");
  const report = parseReport(markdown);
  const title = forcedTitle || report.title;
  const [copied, setCopied] = useState(false);
  const citations = (sources || []).map(toCitation).filter(Boolean);
  // Copies and downloads keep the plain "[n]" markers with the numbered source list, not the on-screen chips.
  const plain = typeof exportMarkdown === "string" ? exportMarkdown : markdown;
  const md = reportMarkdown(plain, sources);

  async function copy() {
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  function download() {
    saveFile(md, "text/markdown;charset=utf-8", reportFilename(title));
  }

  /* The HTML export (and the markdown parser it carries) loads on the
     first .html / Print click, not with every report on screen. */
  const loadExport = () => import("@/lib/agentic-v2/report-html");
  const html = (reportHtml) => reportHtml({ title, markdown: plain, sources: (sources || []).filter((x) => x?.url) });
  async function downloadHtml() {
    const { reportHtml, reportHtmlFilename } = await loadExport();
    saveFile(html(reportHtml), "text/html;charset=utf-8", reportHtmlFilename(title));
  }
  async function print() {
    const { reportHtml } = await loadExport();
    printHtml(html(reportHtml));
  }

  return (
    <CardShell kind="report" as="article" flush data-testid="report-card">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <FileText className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden />
          <h3 className="min-w-0 break-words text-base font-medium leading-snug text-ink" data-testid="report-title">
            {title}
          </h3>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1 sm:justify-end">
          <button type="button" onClick={copy} className={CARD_BUTTON.ghost}>
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />} {copied ? t("common:actions.copied", "Copied") : t("common:actions.copy", "Copy")}
          </button>
          <button type="button" onClick={download} title={t("cards.report.downloadMarkdown", "Download as Markdown")} className={CARD_BUTTON.ghost}>
            <Download className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.download", "Download")}
          </button>
          <button type="button" onClick={downloadHtml} title={t("cards.report.downloadHtml", "Download as a web page")} className={CARD_BUTTON.ghost}>
            <FileCode2 className="h-3.5 w-3.5" aria-hidden /> {".html"}
          </button>
          <button type="button" onClick={print} title={t("cards.report.printTitle", "Print or save as PDF")} className={CARD_BUTTON.ghost}>
            <Printer className="h-3.5 w-3.5" aria-hidden /> {t("cards.report.print", "Print / PDF")}
          </button>
        </div>
      </header>
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-6">
        {report.intro ? <RenderedMarkdown text={report.intro} /> : null}
        {report.sections.map((s, i) => (
          <details key={`${i}:${s.heading}`} open={i < 2} className="group rounded-xl border border-line px-4 py-3" data-testid="report-section">
            <summary className="cursor-pointer list-none text-sm font-medium text-ink marker:hidden">{s.heading}</summary>
            <div className="mt-2">
              <RenderedMarkdown text={s.body} />
            </div>
          </details>
        ))}
        {citations.length ? (
          <div className="pt-1">
            <p className="mb-1 text-sm font-medium text-muted">{t("cards.report.sources", "Sources ({{count}})", { count: citations.length })}</p>
            <CitationList citations={citations} />
          </div>
        ) : null}
      </div>
    </CardShell>
  );
}

/** A `report` card from the harness: {title?, markdown|text, sources?}. */
export function ReportCard({ card }) {
  const d = card.data || {};
  const md = typeof d.markdown === "string" ? d.markdown : typeof d.text === "string" ? d.text : "";
  if (!md.trim()) return null;
  return <ReportView markdown={md} sources={d.sources || []} title={d.title} />;
}
