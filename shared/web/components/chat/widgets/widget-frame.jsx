/**
 * The card every response widget sits in.
 * ------------------------------------------------------------------
 * Same shell as the code widget — one border, one radius, a header with
 * a title on the left and controls on the right — so a table, a chart
 * and a code block read as the same family rather than three designs.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";

const FEEDBACK_MS = 1800;

/**
 * @param {object} props
 * @param {"card"|"plain"} [props.variant] - "card" is the shell every
 *   widget has always had: a border, a tinted ground and a small title
 *   in a bar. "plain" drops the border and the ground and promotes the
 *   title to a real heading, for content that IS the answer rather than
 *   an inset object — the table, whose own header band already gives it
 *   an edge, so a second one around it only boxes the answer in.
 */
export function WidgetFrame({ title, subtitle, copyText, actions, variant = "card", children }) {
  const { t } = useTranslation("chat");
  const plain = variant === "plain";
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(() => {
    if (!copyText) return;
    navigator.clipboard
      .writeText(copyText)
      .then(() => setCopied(true))
      .catch(() => {
        /* denied clipboard — the content is still selectable */
      })
      .finally(() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), FEEDBACK_MS);
      });
  }, [copyText]);

  return (
    <div
      className={
        plain
          ? "ethos-widget my-4"
          : "ethos-widget my-3 overflow-hidden rounded-xl border border-line bg-sunken"
      }
    >
      {(title || actions || copyText) && (
        <div
          className={
            plain
              ? "mb-3 flex items-start justify-between gap-3"
              : "flex items-center justify-between gap-3 border-b border-line px-4 py-2.5"
          }
        >
          <div className="min-w-0">
            {title ? (
              <div
                className={
                  plain
                    ? "text-xl font-bold tracking-tight text-ink sm:text-2xl"
                    : "truncate text-sm font-semibold text-ink"
                }
              >
                {title}
              </div>
            ) : null}
            {subtitle ? (
              <div className="truncate text-xs text-muted">{subtitle}</div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            {copyText ? (
              <button
                type="button"
                onClick={copy}
                aria-label={copied ? t("common:actions.copied", "Copied") : t("chat:widgets.frame.copyData", "Copy data")}
                title={copied ? t("common:actions.copied", "Copied") : t("chat:widgets.frame.copyData", "Copy data")}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition-colors hover:bg-selected hover:text-ink"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </button>
            ) : null}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}

/** A header control that toggles something on/off (e.g. the table view). */
export function WidgetToggle({ pressed, onClick, label, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 place-items-center rounded-lg transition-colors hover:bg-selected hover:text-ink ${
        pressed ? "bg-selected text-ink" : "text-muted"
      }`}
    >
      {children}
    </button>
  );
}
