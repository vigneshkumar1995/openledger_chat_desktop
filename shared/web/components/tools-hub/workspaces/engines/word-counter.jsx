"use client";

import { useDeferredValue, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { textStats } from "@/lib/tools-hub/client/wordcount";

const n = (value) => value.toLocaleString("en-US");

/* PLATFORM_LIMITS' labels (lib/tools-hub/client/wordcount.js), by id. */
const LIMIT_LABELS = Object.freeze({
  x: msg("tools:wordCounter.limits.x", "X post"),
  instagram: msg("tools:wordCounter.limits.instagram", "Instagram caption"),
  linkedin: msg("tools:wordCounter.limits.linkedin", "LinkedIn post"),
  meta: msg("tools:wordCounter.limits.meta", "Meta description"),
});

/** "45 sec" or "3 min 20 s" (formatDuration's English), in the reader's language. */
function duration(t, seconds) {
  if (seconds < 60) return t("tools:wordCounter.duration.sec", "{{s}} sec", { s: seconds });
  const min = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? t("tools:wordCounter.duration.minSec", "{{m}} min {{s}} s", { m: min, s: rest }) : t("tools:wordCounter.duration.min", "{{m}} min", { m: min });
}

/** Free, browser-only counter: nothing is sent anywhere. */
export function WordCounter({ tool }) {
  const { t } = useTranslation("tools");
  const id = useId();
  const field = tool.inputs.find((f) => f.type === "textarea");
  const [text, setText] = useState("");
  const deferred = useDeferredValue(text);
  const stats = useMemo(() => textStats(deferred), [deferred]);
  const tiles = [
    [t("tools:wordCounter.words", "Words"), n(stats.words)],
    [t("tools:wordCounter.characters", "Characters"), n(stats.characters)],
    [t("tools:wordCounter.noSpaces", "Without spaces"), n(stats.charactersNoSpaces)],
    [t("tools:wordCounter.sentences", "Sentences"), n(stats.sentences)],
    [t("tools:wordCounter.paragraphs", "Paragraphs"), n(stats.paragraphs)],
    [t("tools:wordCounter.reading", "Reading time"), duration(t, stats.readingSeconds)],
    [t("tools:wordCounter.speaking", "Speaking time"), duration(t, stats.speakingSeconds)],
  ];
  return (
    <div className="ws-cols">
      <div className="ws-card ws-pad ws-form">
        <div className="ws-row-between">
          <label htmlFor={id} className="ws-lbl">
            {field?.label ?? t("tools:wordCounter.yourText", "Your text")}
          </label>
          <button type="button" className="ws-pill ws-pill-s" onClick={() => setText("")} disabled={!text}>
            {t("tools:wordCounter.clear", "Clear")}
          </button>
        </div>
        <textarea id={id} className="ws-fld ws-ta ws-ta-tall" rows={14} value={text} maxLength={field?.max_length} onChange={(e) => setText(e.target.value)} placeholder={field?.placeholder ?? t("tools:wordCounter.placeholder", "Start typing or paste your text here.")} />
        <p className="ws-note">
          {tool.summary} {t("tools:wordCounter.private", "Counted in your browser. Nothing is sent or stored.")}
        </p>
      </div>
      <section className="ws-card ws-pad ws-out ws-out-auto" aria-label={t("tools:wordCounter.countsAria", "Counts")} aria-live="polite">
        <dl className="ws-stats">
          {tiles.map(([label, value]) => (
            <div key={label} className="ws-stat">
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <h3 className="ws-lbl">{t("tools:wordCounter.fits", "Does it fit?")}</h3>
        <ul className="ws-limits">
          {stats.limits.map((l) => (
            <li key={l.id} className={l.over ? "ws-over" : ""}>
              <span className="ws-limit-head">
                <span>{LIMIT_LABELS[l.id] ? tm(t, LIMIT_LABELS[l.id]) : l.label}</span>
                <span>{t("tools:wordCounter.used", "{{used}} / {{max}} characters", { used: n(l.used), max: n(l.max) })}</span>
              </span>
              <span className="ws-meter" aria-hidden>
                <span style={{ width: `${Math.min(100, (l.used / l.max) * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
        <h3 className="ws-lbl">{t("tools:wordCounter.repeated", "Most repeated words")}</h3>
        {stats.topWords.length ? (
          <ul className="ws-kw">
            {stats.topWords.map((w) => (
              <li key={w.word}>
                {w.word} <span>x{w.count}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ws-note">{t("tools:wordCounter.noRepeats", "No repeated words yet.")}</p>
        )}
      </section>
    </div>
  );
}
