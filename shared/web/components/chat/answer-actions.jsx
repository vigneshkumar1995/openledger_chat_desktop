/**
 * Copy and Regenerate, for answers that have no message runtime.
 * ------------------------------------------------------------------
 * ⚠️ CLASSIC'S ROW CANNOT BE REUSED, WHICH IS WHY THIS EXISTS. That one
 * is built from assistant-ui primitives — ActionBarPrimitive.Copy and
 * .Reload — and those read the MESSAGE context. Agentic Chat renders
 * its answer through RenderedMarkdown, which supplies a TextMessagePart
 * context and nothing more, so the primitives would throw there. The
 * same wall is why Council grew its own buttons.
 *
 * So the behaviour is rebuilt and the APPEARANCE is shared: ACTION_BUTTON
 * lives here and Classic imports it, which is what stops the two rows
 * drifting into two designs for one gesture.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";

/** The shape of every action button under an answer, in every mode. */
export const ACTION_BUTTON =
  "rounded-md p-1.5 transition-colors hover:bg-selected hover:text-ink";

/**
 * How long a copy button stays ticked.
 *
 * Matches code-block.jsx and widget-frame.jsx, which each define the
 * same 1800ms — a reader who copies a code block and then an answer
 * should not get two different confirmations for one gesture.
 */
export const FEEDBACK_MS = 1800;

/**
 * Copy an answer to the clipboard.
 *
 * ⚠️ THE LABEL CONFIRMS, NOT JUST THE ICON. An icon-only button whose
 * accessible name never changes tells a screen-reader user nothing
 * happened — the same reasoning as Classic's CopyAction, which flips
 * its aria-label for exactly this.
 *
 * @param {object} props
 * @param {string} props.text the answer, as markdown
 * @param {string} [props.what] names it for assistive tech ("Copy answer")
 */
export function CopyAnswer({ text, what = "answer" }) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(() => {
    if (!text) return;
    navigator.clipboard
      .writeText(text)
      .then(() => setCopied(true))
      .catch(() => {
        /* denied clipboard — the answer is still selectable on screen */
      })
      .finally(() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
      });
  }, [text]);

  if (!text) return null;
  const label = copied
    ? t("common:actions.copied", "Copied")
    : what === "answer"
      ? t("answer.copy", "Copy answer")
      : t("answer.copyWhat", "Copy {{what}}", { what });
  return (
    <button type="button" onClick={copy} aria-label={label} title={label} className={ACTION_BUTTON}>
      {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

/**
 * Ask for this answer again.
 *
 * ⚠️ `disabled` IS A GUARD, NOT THE USUAL PATH, and the distinction is
 * worth stating because the obvious reading is wrong. In Agentic Chat
 * the whole row goes away the moment a regenerate starts — the answer
 * it acts on is cleared and the streaming view takes its place — so
 * there is normally no button left to grey out. Measured: querying for
 * it mid-run finds nothing. It stays because `run()` guards on the same
 * flag and a caller that keeps this mounted during a run should not be
 * able to fire a second one.
 */
export function RegenerateAnswer({ onClick, disabled = false }) {
  const { t } = useTranslation("chat");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={t("thread.regenerate", "Regenerate")}
      title={t("thread.regenerate", "Regenerate")}
      className={`${ACTION_BUTTON} disabled:cursor-not-allowed disabled:opacity-40`}
    >
      <RotateCcw className="h-4 w-4" />
    </button>
  );
}

/** The row itself, so every caller spaces its buttons the same way. */
export function AnswerActions({ children }) {
  if (!children) return null;
  return <div className="flex items-center gap-1 text-muted">{children}</div>;
}
