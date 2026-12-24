"use client";

/**
 * AI rewrite (R2 O2): the selected blocks (or a slide / its notes) → a
 * preset or your own instruction → before and after → Keep (into the
 * draft; save to make it a version) or Discard. Nothing is saved here.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { Loader2, Sparkles } from "lucide-react";
import { BUTTON } from "../cards/card-shell";
import { LIMITS, REWRITE_PRESETS } from "./doc-model";

/** Preset button names in the reader's language (doc-model's labels are the English). */
const PRESET_LABEL = {
  shorter: msg("agents:office.rewritePanel.preset.shorter", "Shorter"),
  longer: msg("agents:office.rewritePanel.preset.longer", "Longer"),
  simpler: msg("agents:office.rewritePanel.preset.simpler", "Simpler"),
  formal: msg("agents:office.rewritePanel.preset.formal", "More formal"),
  grammar: msg("agents:office.rewritePanel.preset.grammar", "Fix grammar"),
};

/**
 * @param {object} p
 * @param {number} p.count selected parts
 * @param {(choice: {preset?:string, instruction?:string, translate?:string}) => void} p.onRun
 * @param {boolean} p.busy
 * @param {string|null} p.error
 * @param {{before:object, after:object}[]|null} p.pairs the proposal, when there is one
 * @param {(pair) => import("react").ReactNode} p.renderBefore
 * @param {(pair) => import("react").ReactNode} p.renderAfter
 * @param {string|null} [p.note] e.g. "these changed since your last save"
 * @param {import("react").ReactNode} [p.extra] e.g. the slide / notes switch
 */
export function RewritePanel({ count, onRun, busy, error, pairs, renderBefore, renderAfter, onKeep, onDiscard, note, extra, noun = "block" }) {
  const { t } = useTranslation("agents");
  const [own, setOwn] = useState("");
  const [lang, setLang] = useState("");
  const [mode, setMode] = useState(null);

  if (pairs) {
    return (
      <div className="flex flex-col gap-3" data-testid="rewrite-result">
        {pairs.length === 0 ? <p className="text-sm text-muted">{t("office.rewritePanel.noChange", "The rewrite didn’t change anything that could be used.")}</p> : null}
        {pairs.map((p) => (
          <div key={p.after.id} className="grid gap-2 rounded-xl border border-line p-2" data-testid="rewrite-pair">
            <div>
              <p className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-faint">{t("office.rewritePanel.before", "Before")}</p>
              <div className="rounded-lg bg-canvas px-2 py-1.5 text-sm text-muted line-through decoration-faint/50" data-testid="rewrite-before">
                {renderBefore(p)}
              </div>
            </div>
            <div>
              <p className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-accent">{t("office.rewritePanel.after", "After")}</p>
              <div className="rounded-lg bg-accent/10 px-2 py-1.5 text-sm text-ink" data-testid="rewrite-after">
                {renderAfter(p)}
              </div>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {pairs.length ? (
            <button type="button" className={BUTTON.primary} onClick={onKeep} data-testid="rewrite-keep">
              {t("office.rewritePanel.keep", "Keep")}
            </button>
          ) : null}
          <button type="button" className={BUTTON.secondary} onClick={onDiscard} data-testid="rewrite-discard">
            {t("office.rewritePanel.discard", "Discard")}
          </button>
        </div>
        {pairs.length ? <p className="text-xs text-faint">{t("office.rewritePanel.keepHint", "Keep puts it in your draft. Save to make it a new version.")}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="rewrite-panel">
      <p className="text-sm text-muted">{noun === "slide"
          ? count
            ? t("office.rewritePanel.intro.slide", { count, defaultValue_one: "Rewrite the selected slide:", defaultValue_other: "Rewrite {{count}} selected slides:" })
            : t("office.rewritePanel.intro.slideNone", "Select slides to rewrite them.")
          : count
            ? t("office.rewritePanel.intro.block", { count, defaultValue_one: "Rewrite the selected block:", defaultValue_other: "Rewrite {{count}} selected blocks:" })
            : t("office.rewritePanel.intro.blockNone", "Select blocks to rewrite them.")}</p>
      {extra}
      {note ? <p className="rounded-lg bg-canvas px-2 py-1.5 text-xs text-muted">{note}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        {REWRITE_PRESETS.map((p) => (
          <button key={p.id} type="button" className={BUTTON.secondary} disabled={!count || busy} onClick={() => onRun({ preset: p.id })} data-testid={`preset-${p.id}`}>
            {PRESET_LABEL[p.id] ? tm(t, PRESET_LABEL[p.id]) : p.label}
          </button>
        ))}
        <button type="button" className={`${BUTTON.secondary} ${mode === "translate" ? "bg-selected" : ""}`} disabled={!count || busy} onClick={() => setMode(mode === "translate" ? null : "translate")} data-testid="preset-translate">
          {t("office.rewritePanel.translate", "Translate")}
        </button>
      </div>
      {mode === "translate" ? (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            onRun({ translate: lang });
          }}
        >
          <input value={lang} onChange={(e) => setLang(e.target.value.slice(0, 40))} placeholder={t("office.rewritePanel.intoLanguage", "Into which language?")} aria-label={t("office.rewritePanel.language", "Language")} className="min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2 py-1 text-sm outline-none focus:border-accent" data-testid="translate-language" />
          <button type="submit" className={BUTTON.primary} disabled={!count || busy || !lang.trim()}>
            {t("office.rewritePanel.translate", "Translate")}
          </button>
        </form>
      ) : null}
      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          onRun({ instruction: own });
        }}
      >
        <textarea value={own} onChange={(e) => setOwn(e.target.value.slice(0, LIMITS.instruction))} rows={2} placeholder={t("office.rewritePanel.ownPlaceholder", "Or say how, e.g. “make it friendlier”")} aria-label={t("office.rewritePanel.ownInstruction", "Your own instruction")} className="w-full resize-y rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm outline-none focus:border-accent" data-testid="rewrite-instruction" />
        <div className="flex justify-end">
          <button type="submit" className={BUTTON.primary} disabled={!count || busy || !own.trim()} data-testid="rewrite-run">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />} {t("office.rewritePanel.rewrite", "Rewrite")}
          </button>
        </div>
      </form>
      {busy ? (
        <p className="text-xs text-faint" aria-live="polite">
          <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden /> {t("office.rewritePanel.rewriting", "Rewriting…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      <p className="text-[11px] text-faint">{t("office.rewritePanel.creditsHint", "Rewriting uses your plan’s AI credits.")}</p>
    </div>
  );
}
