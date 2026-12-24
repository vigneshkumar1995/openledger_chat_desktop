"use client";

/**
 * A `radio` (pick one) or `checkbox` (pick several) survey question.
 * ------------------------------------------------------------------
 * Native inputs inside their labels, so the arrow keys move through a
 * radio group and Space ticks a checkbox, as in any form. An answer with
 * `freeText` ("Other") opens a multi-line text box under it while it is picked.
 *
 * Props: the question (lib/survey/engine.js), its options in display
 * order, the answer { optionIds, text }, and onChange(answer).
 */
import { useId } from "react";
import {
  CONTROL,
  COUNTER_OVER,
  FIELD,
  HINT,
  OPTION_ROW,
} from "./survey-styles";
import { DEFAULT_MAX_LENGTH } from "@/lib/survey/engine";

export function ChoiceQuestion({
  question,
  options,
  answer,
  onChange,
  labels,
  titleId,
}) {
  const name = useId();
  const multiple = question.type === "checkbox";
  const picked = new Set(answer.optionIds);

  const toggle = (id) => {
    if (!multiple) {
      onChange({ ...answer, optionIds: [id] });
      return;
    }
    const next = picked.has(id)
      ? answer.optionIds.filter((x) => x !== id)
      : [...answer.optionIds, id];
    if (question.max !== null && next.length > question.max) return;
    onChange({ ...answer, optionIds: next });
  };

  const hint = multiple
    ? question.max !== null
      ? labels.chooseUpTo(question.max)
      : labels.chooseAll
    : null;
  const over = answer.text.length > DEFAULT_MAX_LENGTH;
  const freeTextPicked = options.some((o) => o.freeText && picked.has(o.id));

  return (
    <div>
      {hint && <p className={HINT}>{hint}</p>}
      {/* Two columns from tablet width up: the whole question fits on one screen. */}
      <div
        role={multiple ? "group" : "radiogroup"}
        aria-labelledby={titleId}
        className="mt-5 grid gap-2 sm:grid-cols-2"
      >
        {options.map((option) => (
          <div key={option.id}>
            <label className={OPTION_ROW}>
              <input
                type={multiple ? "checkbox" : "radio"}
                name={name}
                value={String(option.id)}
                checked={picked.has(option.id)}
                onChange={() => toggle(option.id)}
                className={CONTROL}
              />
              <span>{option.label}</span>
            </label>
          </div>
        ))}
      </div>
      {/* "Other" opens its box under the grid, full width. A textarea, not a
          one-line input (user, 2026-12-22): a longer reason wraps. */}
      {freeTextPicked && (
        <div className="mt-2.5">
          <textarea
            value={answer.text}
            onChange={(e) => onChange({ ...answer, text: e.target.value })}
            maxLength={DEFAULT_MAX_LENGTH + 1}
            rows={4}
            placeholder={labels.otherPlaceholder}
            aria-label={labels.otherPlaceholder}
            className={`${FIELD} min-h-[96px] resize-y`}
            autoFocus
          />
          {over && (
            <p className={COUNTER_OVER}>{labels.tooLong(DEFAULT_MAX_LENGTH)}</p>
          )}
        </div>
      )}
    </div>
  );
}
