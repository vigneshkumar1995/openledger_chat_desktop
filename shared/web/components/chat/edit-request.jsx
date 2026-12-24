"use client";

/**
 * Editing a sent request — one look for Quick Chat, Agentic Chat and
 * Compare (user, 2026-12-17).
 * ------------------------------------------------------------------
 * A pencil beside the request's Copy icon turns the bubble into an
 * editor (Cancel / Send). Send replaces that turn's answer with a new
 * one for the edited words.
 *
 * ⚠️ THE LATEST REQUEST ONLY. Editing an earlier one would have to throw
 * away (or branch) every turn after it, and the three modes keep their
 * history in three different places. Each caller decides "latest" and
 * "nothing running"; this file only draws.
 *
 * Quick Chat drives the editor through assistant-ui's own edit composer
 * (it owns the message), so it uses the class constants below rather
 * than <RequestEditor>; the other two use <RequestEditor>.
 */
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { enterInsertsNewline } from "@/lib/ui/enter-sends";

import { ACTION_BUTTON } from "./answer-actions";

/* The open editor IS the request bubble (user, 2026-12-17): the bubble's
   fill, no border, large round corners; pill Cancel (outline) and Send
   (inverse fill — light on dark in dark mode, dark on light in light). */
export const EDITOR_FRAME = "flex w-full flex-col gap-3 rounded-3xl bg-request px-5 pb-3 pt-4";
export const EDITOR_INPUT = "min-h-[3rem] w-full resize-none bg-transparent text-[15px] leading-relaxed text-ink outline-none";
export const EDITOR_CANCEL =
  "rounded-full border border-line-strong px-4 py-2 text-sm font-medium text-ink transition hover:bg-selected";
export const EDITOR_SEND =
  "rounded-full bg-inverse px-4 py-2 text-sm font-medium text-on-inverse transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

/** The pencil. Sits left of CopyRequest in the request's action row. */
export function EditRequestButton({ onClick }) {
  const { t } = useTranslation("chat");
  const label = t("chat:request.editRequest", "Edit message");
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} data-edit-request="true" className={ACTION_BUTTON}>
      <Pencil className="h-4 w-4" />
    </button>
  );
}

/** Its label and icon, for Quick Chat's ActionBarPrimitive.Edit. */
export function EditRequestIcon() {
  return <Pencil className="h-4 w-4" />;
}

/** Is `id` the last user message in `list`? A boolean, so it is safe inside a store selector. */
export function isLatestUserMessage(list, id) {
  if (!Array.isArray(list) || !id) return false;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i]?.role === "user") return list[i].id === id;
  }
  return false;
}

/**
 * The editor for Agentic Chat and Compare.
 *
 * Send is off while the text is empty or unchanged: an unchanged "edit"
 * would bill a second answer to the same question, which ↻/Retry
 * already offers on purpose. Enter sends, Shift+Enter is a new line,
 * Escape cancels — the composer's own keys.
 *
 * @param {object} props
 * @param {string} props.initialText
 * @param {() => void} props.onCancel
 * @param {(text: string) => void} props.onSubmit  called with the trimmed text
 */
export function RequestEditor({ initialText = "", onCancel, onSubmit }) {
  const { t } = useTranslation("chat");
  const [text, setText] = useState(initialText);
  const input = useRef(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const trimmed = text.trim();
  const canSend = trimmed.length > 0 && trimmed !== initialText.trim();
  const submit = () => {
    if (canSend) onSubmit?.(trimmed);
  };
  return (
    <div className={EDITOR_FRAME} data-request-editor="true">
      <textarea
        ref={input}
        value={text}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel?.();
            // On mobile Enter is left alone (a new line); Save saves (lib/ui/enter-sends.js).
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing && !enterInsertsNewline()) {
            e.preventDefault();
            submit();
          }
        }}
        aria-label={t("chat:request.editInput", "Edit your message")}
        className={EDITOR_INPUT}
      />
      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className={EDITOR_CANCEL} data-request-editor-cancel="true">
          {t("common:actions.cancel", "Cancel")}
        </button>
        <button type="button" onClick={submit} disabled={!canSend} className={EDITOR_SEND} data-request-editor-send="true">
          {t("chat:request.editSend", "Send")}
        </button>
      </div>
    </div>
  );
}
