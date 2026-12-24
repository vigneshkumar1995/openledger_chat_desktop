"use client";

/**
 * A `text` survey question: one comment box with a character counter.
 * The box takes one character over `maxLength` so the counter can turn
 * and say so, rather than the typing silently stopping.
 */
import { COUNTER, COUNTER_OVER, FIELD } from "./survey-styles";

export function TextQuestion({ question, answer, onChange, labels, titleId }) {
  const length = answer.text.length;
  const over = length > question.maxLength;
  return (
    <div className="mt-5">
      <textarea
        value={answer.text}
        onChange={(e) => onChange({ ...answer, text: e.target.value })}
        maxLength={question.maxLength + 1}
        rows={5}
        placeholder={question.placeholder || undefined}
        aria-labelledby={titleId}
        className={`${FIELD} min-h-[140px] resize-y`}
      />
      <p className={over ? COUNTER_OVER : COUNTER} aria-live="polite">
        {over ? labels.tooLong(question.maxLength) : labels.counter(length, question.maxLength)}
      </p>
    </div>
  );
}
