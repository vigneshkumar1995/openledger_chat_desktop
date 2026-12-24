"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { Markdown } from "../parts/markdown";
import { CopyButton, DownloadTextButton, copyText } from "../parts/actions";
import { SourceList } from "../parts/result-bits";
import { ResultBar } from "../parts/result-bar";

const DOWNLOAD = Object.freeze({
  srt: { ext: "srt", mime: "application/x-subrip", label: msg("tools:result.downloadSrt", "Download .srt") },
  transcript: { ext: "txt", mime: "text/plain", label: msg("tools:result.downloadTxt", "Download .txt") },
});
const MARKDOWN_DOWNLOAD = Object.freeze({ ext: "md", mime: "text/markdown", label: msg("common:actions.download", "Download") });

/** `stacked`: one option per row, full width (the `cards` output), instead of side by side. */
function Variants({ texts, running, toast, stacked = false }) {
  const { t } = useTranslation("tools");
  const [chosen, setChosen] = useState(null);
  return (
    <div className={stacked ? "ws-variants ws-variants-stack" : "ws-variants"} role="group" aria-label={t("tools:result.versionsAria", "Versions")}>
      {texts.map((text, i) => (
        <article key={i} className={`ws-variant ${chosen === i ? "ws-variant-on" : ""}`} aria-label={t("tools:result.version", "Version {{n}}", { n: i + 1 })}>
          <p className="ws-lbl">{t("tools:result.version", "Version {{n}}", { n: i + 1 })}</p>
          <Markdown text={text} running={running} />
          {/* Stacked options (wishes) are each ready to send, so each just copies; side-by-side versions are a choice. */}
          {stacked ? (
            <button
              type="button"
              className="ws-btn ws-btn-sm"
              aria-pressed={chosen === i}
              disabled={running || !text.trim()}
              onClick={() => {
                setChosen(i);
                copyText(text.trim(), toast);
              }}
            >
              <Copy className="h-4 w-4" aria-hidden /> {t("common:actions.copy", "Copy")}
            </button>
          ) : (
            <button
              type="button"
              className="ws-btn ws-btn-sm"
              aria-pressed={chosen === i}
              disabled={!text.trim()}
              onClick={() => {
                setChosen(i);
                copyText(text.trim(), toast);
              }}
            >
              {chosen === i ? <Check className="h-4 w-4" aria-hidden /> : null}
              {chosen === i ? t("tools:result.usingThis", "Using this one") : t("tools:result.useThis", "Use this one")}
            </button>
          )}
        </article>
      ))}
    </div>
  );
}

/** A line holding only "---" (a Markdown rule) separates the options of a `cards` answer. */
const CARD_BREAK = /^[ \t]*-{3,}[ \t]*$/m;

/** One `cards` answer as its options; while it streams, the last option grows in place. */
export const splitCards = (text) =>
  text
    .split(CARD_BREAK)
    .map((part) => part.trim())
    .filter(Boolean);

/** Streamed Markdown (or side-by-side versions) with sources and copy / download. */
export function TextOutput({ run, tool, toast }) {
  const { t } = useTranslation("tools");
  const cards = tool.config.output === "cards";
  const texts = cards ? splitCards(run.texts.join("\n\n---\n\n")) : run.texts.filter((t, i) => t.trim() || i === 0);
  if (!texts.some((t) => t.trim())) return run.sources.length ? <SourceList items={run.sources} /> : null;
  const running = run.phase === "running";
  const multi = tool.config.output === "variants" || texts.length > 1;
  const all = texts.map((t) => t.trim()).join(cards ? "\n\n---\n\n" : "\n\n");
  const download = DOWNLOAD[tool.config.output] ?? MARKDOWN_DOWNLOAD;
  const downloadLabel = tm(t, download.label);
  const serverFile = run.files.find((f) => f.mime === download.mime) ?? null;
  return (
    <div className="ws-result">
      {multi ? <Variants texts={texts} running={running} toast={toast} stacked={cards} /> : <Markdown text={texts[0]} running={running} />}
      <SourceList items={run.sources} />
      <ResultBar>
        {!running ? (
          <>
            <CopyButton text={all} toast={toast} label={multi ? t("tools:result.copyAll", "Copy all") : t("common:actions.copy", "Copy")} />
            {serverFile ? (
              <a className="ws-btn ws-btn-sm" href={serverFile.url} download={serverFile.name || `${tool.slug}.${download.ext}`}>
                {downloadLabel}
              </a>
            ) : (
              <DownloadTextButton text={all} name={`${tool.slug}.${download.ext}`} mime={download.mime} label={downloadLabel} />
            )}
          </>
        ) : null}
      </ResultBar>
    </div>
  );
}
