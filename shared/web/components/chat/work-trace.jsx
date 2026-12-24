/**
 * "Worked for 19s · 5 steps" — the collapsible trace of what a turn
 * actually did before it answered.
 *
 *     Worked for 19s · 5 steps  ⌄
 *      🔧 Calculated 8237 * 419
 *      ✎  Thought for 2s
 *         That lines up with the estimate…
 *      ✓  Done
 *
 * ⚠️ THERE IS NO SEARCH ROW ANY MORE. This used to render one, with a
 * card of the pages the client-side Brave tool returned. The gateway now
 * runs search itself and reports what it read as citations rather than
 * as a tool call, so the sources appear under the answer
 * (components/chat/source-citations.jsx) and never as a step here.
 *
 * ⚠️ WHERE THE STEP COUNT COMES FROM. assistant-ui declares
 * `metadata.steps`, but the AI SDK adapter NEVER populates it — a
 * finished message carries `"steps": []` every time, verified against the
 * running app. The count is derived from `timing.toolCallCount` instead:
 * the SDK closes a step per tool call and runs one more to write the
 * answer, which is why a plain reply is "1 step".
 *
 * `totalStreamTime` is MILLISECONDS despite the name reading like
 * seconds.
 *
 * ⚠️ NOT BUILT ON ChainOfThoughtPrimitive, though assistant-ui ships one.
 * It supplies an accordion and a part iterator; every row here needs its
 * own label, icon and body (a search row renders a result card, a tool
 * row renders its arguments), so the primitive would have contributed a
 * useState and nothing else, in exchange for its grouping rules deciding
 * what counts as a step.
 */

"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Sparkles, Wrench } from "lucide-react";
import { useAuiState } from "@assistant-ui/react";
import { StepRow as Row } from "./step-row";
import { useTranslation } from "react-i18next";

/** ms → "0.4s" / "19s" / "1m 4s". */
function formatDuration(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  // Below a tenth of a second `toFixed(1)` renders "0.0s", which reads
  // as a broken counter rather than a fast answer.
  if (ms < 100) return "<0.1s";
  if (ms < 1000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const mins = Math.floor(ms / 60_000);
  return `${mins}m ${Math.round((ms % 60_000) / 1000)}s`;
}

/**
 * A tool call as a line a reader can follow.
 *
 * Each tool whose ARGUMENT is worth reading gets its own phrasing —
 * "Calculated 2+2" says what happened, "Used calculator" says only that
 * something did. Anything unnamed falls back to the generic form, which
 * is what MCP tools get.
 */
function describe(t, part) {
  const name = part.toolName;
  const args = part.args || {};
  if (name === "calculator") {
    return { icon: Wrench, label: t("chat:workTrace.calculated", "Calculated {{expression}}", { expression: args.expression ?? "" }).trim() };
  }
  if (name === "getCurrentTime") return { icon: Wrench, label: t("chat:workTrace.checkedTime", "Checked the time") };
  return { icon: Wrench, label: t("chat:workTrace.used", "Used {{name}}", { name }) };
}

/**
 * One row: icon rail on the left, content on the right.
 *
 * ⚠️ MOVED TO components/chat/step-row.jsx, NOT COPIED. The live trail
 * shown WHILE a turn runs (response-steps.jsx) draws the same rail, and
 * the run ending is the one moment the reader sees one replace the
 * other — two copies of this markup and the rail would shift under them
 * at exactly that instant. Aliased to `Row` so the rows below read as
 * they always did.
 */

export function WorkTrace() {
  const { t } = useTranslation("chat");
  const message = useAuiState((s) => s.message);
  const [open, setOpen] = useState(false);

  const timing = message?.metadata?.timing;
  const duration = formatDuration(timing?.totalStreamTime);

  const parts = message?.content || [];
  const steps = parts.filter(
    (p) => p?.type === "tool-call" || (p?.type === "reasoning" && p.text?.trim()),
  );

  /**
   * Nothing worth opening. A turn that called no tool and did no visible
   * thinking has only "wrote the answer" to report, and a disclosure
   * triangle over one uninteresting row is noise — the model name and
   * duration already sit in the header above.
   *
   * This is most turns today: reasoning is dropped by the provider
   * adapter (see sendReasoning in app/api/chat/route.js) and the model
   * only searches when a question needs it.
   */
  if (steps.length === 0 || !duration) return null;

  // toolCallCount, not steps.length: the count should say what the RUN
  // did, and the run closes one final step to write the answer.
  const count = (timing.toolCallCount ?? steps.length) + 1;

  return (
    <div className="mb-3 text-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-muted transition-colors hover:text-ink"
      >
        {t("chat:workTrace.summary", {
          duration,
          count,
          defaultValue_one: "Worked for {{duration}} · {{count}} step",
          defaultValue_other: "Worked for {{duration}} · {{count}} steps",
        })}
        {open ? (
          <ChevronDown className="h-4 w-4" aria-hidden />
        ) : (
          <ChevronUp className="h-4 w-4" aria-hidden />
        )}
      </button>

      {open ? (
        <ul className="mt-3 flex flex-col">
          {steps.map((part, i) => {
            if (part.type === "reasoning") {
              return (
                <Row key={`r${i}`} icon={Sparkles} label={t("chat:workTrace.thought", "Thought")}>
                  <span className="mt-1 block whitespace-pre-wrap text-muted">{part.text}</span>
                </Row>
              );
            }
            const { icon, label } = describe(t, part);
            return (
              <Row key={part.toolCallId || `t${i}`} icon={icon} label={label} />
            );
          })}
          <Row icon={Check} label={t("common:actions.done", "Done")} last />
        </ul>
      ) : null}
    </div>
  );
}
