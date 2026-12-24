"use client";

/**
 * One survey, one question at a time (reusable; nothing here is billing).
 * ------------------------------------------------------------------
 * Shows the current question, a "Step 2 of 3" count that follows THIS
 * reader's path, Back and Continue (every question must be answered:
 * no Skip, user 2026-12-22), or
 * the finish button on the last question. The rules (which question is
 * next, when an answer is complete, the step count) are
 * lib/survey/engine.js.
 *
 * The caller owns the state, so it can keep it (sessionStorage) and send
 * partial answers when the reader leaves:
 *   answers     { [questionId]: { optionIds: [], text: "" } }
 *   currentId   the question on screen
 *   onChange({ answers, currentId })
 *   onFinish(answers)            Continue on the last question
 *
 * `labels` holds every piece of fixed text, already translated, so the
 * component reads no namespace and suits any survey.
 *
 * ⚠️ RENDER IT ON THE CLIENT ONLY. Shuffled options differ per visit, so a
 * server render would not match the first client render.
 */
import { useEffect, useId, useMemo, useRef } from "react";
import { BTN_INK } from "@/components/marketing/lp-kit";
import {
  displayOptions,
  isAnswered,
  nextQuestionId,
  pathOf,
  questionById,
  stepInfo,
} from "@/lib/survey/engine";
import { ChoiceQuestion } from "./choice-question";
import { TextQuestion } from "./text-question";
import {
  PROGRESS_DONE,
  PROGRESS_SEGMENT,
  PROGRESS_TODO,
  QUESTION_TITLE,
  STEP,
} from "./survey-styles";

const EMPTY = Object.freeze({ optionIds: [], text: "" });
/* Back is a quiet text button, so the one dark button is the way on. */
const TEXT_BUTTON =
  "h-11 cursor-pointer rounded-full px-3 text-[14.5px] font-medium text-[#55524E] hover:text-[#0B0B0C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F97316] disabled:opacity-50";

export function SurveyFlow({
  survey,
  answers,
  currentId,
  onChange,
  onFinish,
  labels,
  busy = false,
  error = null,
}) {
  const titleId = useId();
  const titleRef = useRef(null);
  const question =
    questionById(survey, currentId) || questionById(survey, survey.start);
  const answer = answers[question.id] || EMPTY;

  /* One shuffle per question per visit: an answer must not jump while the reader looks for it. */
  const order = useMemo(
    () =>
      Object.fromEntries(
        survey.questions
          .filter((q) => q.options)
          .map((q) => [q.id, displayOptions(q)]),
      ),
    [survey],
  );

  /* Each new question gets the focus, so a screen reader announces it. Not on the first one. */
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    titleRef.current?.focus();
  }, [question.id]);

  const path = pathOf(survey, answers);
  const at = path.indexOf(question.id);
  const previousId = at > 0 ? path[at - 1] : null;
  const ready = isAnswered(question, answer);
  const { index, total } = stepInfo(survey, answers, question.id);
  /* From the step count, not this question's own `next`: question 1 of the
     cancel survey has `next: null` until an answer picks the way on. */
  const last = index === total;

  const setAnswer = (value) =>
    onChange({
      answers: { ...answers, [question.id]: value },
      currentId: question.id,
    });
  const go = (id) => onChange({ answers, currentId: id });

  const advance = (nextAnswers) => {
    const target = nextQuestionId(question, nextAnswers[question.id] || EMPTY);
    if (target === null) onFinish(nextAnswers);
    else onChange({ answers: nextAnswers, currentId: target });
  };

  const submit = (event) => {
    event.preventDefault();
    if (!ready || busy) return;
    advance(answers);
  };

  return (
    <form onSubmit={submit} noValidate>
      {/* Progress: a segment per step (the survey is a real sequence), and the step in words. */}
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1.5" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={`${PROGRESS_SEGMENT} ${i < index ? PROGRESS_DONE : PROGRESS_TODO}`}
            />
          ))}
        </div>
        <p className={STEP}>{labels.step(index, total)}</p>
      </div>
      <h2
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className={`mt-5 ${QUESTION_TITLE}`}
      >
        {question.title}
      </h2>

      {question.type === "text" ? (
        <TextQuestion
          question={question}
          answer={answer}
          onChange={setAnswer}
          labels={labels}
          titleId={titleId}
        />
      ) : (
        <ChoiceQuestion
          question={question}
          options={order[question.id] || question.options}
          answer={answer}
          onChange={setAnswer}
          labels={labels}
          titleId={titleId}
        />
      )}

      {/* What went wrong on the way on (a failed cancel), next to the button that retries it. */}
      {error && (
        <p role="alert" className="mt-6 rounded-xl bg-[#FEF2F2] px-3.5 py-2.5 text-[14px] leading-snug text-[#B42318]">
          {error}
        </p>
      )}

      <div className="mt-7 flex flex-wrap items-center gap-3 border-t border-[rgba(11,11,12,.07)] pt-5">
        {previousId !== null && (
          <button
            type="button"
            onClick={() => go(previousId)}
            disabled={busy}
            className={`${TEXT_BUTTON} -ml-3`}
          >
            {labels.back}
          </button>
        )}
        <span className="flex-1" />
        <button
          type="submit"
          disabled={!ready || busy}
          className={`${BTN_INK} disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:shadow-none`}
        >
          {busy ? labels.sending : last ? labels.finish : labels.next}
        </button>
      </div>
    </form>
  );
}
