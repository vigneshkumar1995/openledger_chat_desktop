"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * Quiet suggestions under the main input: one link per example, named by its
 * label (`tags`, same order). Choosing one fills the input.
 */
export function Examples({ examples, tags = [], onPick, disabled }) {
  const { t } = useTranslation("tools");
  if (!examples?.length) return null;
  return (
    <div className="ws-examples" role="group" aria-label={t("tools:form.examples.aria", "Try an example")}>
      <span aria-hidden="true">{t("tools:form.examples.try", "Try:")}</span>
      {examples.map((text, i) => (
        <button key={text} type="button" onClick={() => onPick(text)} disabled={disabled} title={text}>
          {tags[i] ?? t("tools:form.examples.fallback", "Example {{n}}", { n: i + 1 })}
        </button>
      ))}
    </div>
  );
}

/**
 * Disabled until hydrated: before that a click would submit the form as a GET and reload the page, losing the typed text.
 * `blocked` disables it while the form cannot run as typed (a text field over its limit, whose error is already showing).
 */
export function RunButton({ label, running, hydrated = true, blocked = false }) {
  const { t } = useTranslation("tools");
  return (
    <button type="submit" className="ws-btn ws-btn-dk ws-btn-w" disabled={running || !hydrated || blocked} aria-keyshortcuts="Control+Enter Meta+Enter">
      {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {running ? t("tools:workspace.working", "Working…") : label}
      {!running ? <ArrowRight className="h-4 w-4" aria-hidden /> : null}
    </button>
  );
}
