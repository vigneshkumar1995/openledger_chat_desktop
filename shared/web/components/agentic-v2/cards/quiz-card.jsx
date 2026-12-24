"use client";

/**
 * A practice quiz (G6, plan §3.3 `quiz`): one question at a time.
 * Multiple choice and true/false are checked the moment you answer, from
 * the card's own data, with the explanation. Short answers are collected
 * and sent back in one follow-up message for the agent to check. At the
 * end: the score, the concepts you missed, and "Practise my weak areas"
 * (a follow-up naming them). The result is saved on the card's message
 * (`done` + score), so a reload shows it as taken.
 */

import { useState } from "react";
import { Check, CircleHelp, RotateCcw, Send, Target, X } from "lucide-react";
import { answerText, isAutoChecked, isCorrect, missedConcepts, quizQuestions, quizResultState, quizScore, shortAnswersMessage, weakAreasMessage } from "@/lib/agentic-v2/quiz";
import { CardSendNotice, useCardActions, useCardSend } from "./card-actions";
import { CARD_BUTTON, CardShell, StatusBadge } from "./card-shell";
import { useTranslation } from "react-i18next";

const primary = CARD_BUTTON.primary;
const secondary = CARD_BUTTON.secondary;

function savedScore(card) {
  const s = card?.state_entry?.score;
  return s && Number.isFinite(Number(s.correct)) && Number.isFinite(Number(s.total)) ? { correct: Number(s.correct), total: Number(s.total) } : null;
}

export function QuizCard({ card }) {
  const { t } = useTranslation("agents");
  const { setCardState } = useCardActions();
  const { canSend, trySend, notice } = useCardSend();
  const d = card.data || {};
  const questions = quizQuestions(d);
  const [index, setIndex] = useState(0);
  const [responses, setResponses] = useState({});
  const [checked, setChecked] = useState({}); // id -> true once answered
  const [draft, setDraft] = useState("");
  const [finished, setFinished] = useState(false);
  const [stored, setStored] = useState(() => (card.state === "done" ? savedScore(card) || { correct: null, total: null } : null));
  const [sent, setSent] = useState({}); // which follow-ups went out
  if (!questions.length) return null;

  const q = questions[Math.min(index, questions.length - 1)];
  const answered = Boolean(checked[q.id]);
  const last = index >= questions.length - 1;

  function answer(response) {
    if (answered) return;
    setResponses((r) => ({ ...r, [q.id]: response }));
    setChecked((c) => ({ ...c, [q.id]: true }));
  }

  function finish(finalResponses) {
    setFinished(true);
    setCardState?.(card, quizResultState(quizScore(questions, finalResponses)));
  }

  function next() {
    let all = responses;
    if (q.type === "short" && !answered) {
      all = { ...responses, [q.id]: draft.trim() };
      setResponses(all);
      setChecked((c) => ({ ...c, [q.id]: true }));
    }
    setDraft("");
    if (last) finish(all);
    else setIndex((i) => i + 1);
  }

  function restart() {
    setIndex(0);
    setResponses({});
    setChecked({});
    setDraft("");
    setFinished(false);
    setStored(null);
    setSent({});
  }

  // Marked sent only once a run really started; during a run nothing goes
  // out, so the answers stay and the card says to wait.
  async function followUp(kind, text) {
    if (!canSend || !text || sent[kind]) return;
    if (await trySend(text)) setSent((s) => ({ ...s, [kind]: true }));
  }

  const shell = { kind: "quiz", className: "w-full max-w-xl", icon: CircleHelp, title: <span className="block truncate">{d.title || t("cards.quiz.title", "Practice quiz")}</span>, badge: d.level ? <StatusBadge>{d.level}</StatusBadge> : null };

  if (stored && !finished) {
    return (
      <CardShell {...shell} data-quiz-phase="taken">
        <p className="text-sm text-muted" data-testid="quiz-saved-score">
          {stored.total ? t("cards.quiz.savedScore", "You scored {{correct}} of {{total}}.", { correct: stored.correct, total: stored.total }) : t("cards.quiz.taken", "You took this quiz.")}
        </p>
        <button type="button" onClick={restart} className={`${secondary} mt-5`}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("cards.quiz.takeAgain", "Take it again")}
        </button>
      </CardShell>
    );
  }

  if (finished) {
    const score = quizScore(questions, responses);
    const missed = missedConcepts(questions, responses);
    const shortMsg = shortAnswersMessage(d, questions, responses);
    return (
      <CardShell {...shell} data-quiz-phase="finished">
        <p className="text-base font-medium text-ink" data-testid="quiz-score">
          {score.total ? t("cards.quiz.score", "You got {{correct}} of {{total}} right.", { correct: score.correct, total: score.total }) : t("cards.quiz.allDone", "All done.")}
        </p>
        {score.short ? (
          <p className="mt-1 text-sm text-muted">
            {t("cards.quiz.shortPending", { count: score.short, defaultValue_one: "{{count}} written answer still to check.", defaultValue_other: "{{count}} written answers still to check." })}
          </p>
        ) : null}
        {missed.length ? (
          <div className="mt-2">
            <p className="text-xs text-faint">{t("cards.quiz.toPractise", "To practise:")}</p>
            <ul className="mt-1 list-disc pl-5 text-sm text-ink" data-testid="quiz-missed">
              {missed.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2 sm:gap-3">
          {missed.length && canSend ? (
            <button type="button" className={primary} disabled={sent.weak} onClick={() => followUp("weak", weakAreasMessage(d, missed))}>
              <Target className="h-3.5 w-3.5" aria-hidden /> {t("cards.quiz.practiseWeak", "Practise my weak areas")}
            </button>
          ) : null}
          {shortMsg && canSend ? (
            <button type="button" className={missed.length ? secondary : primary} disabled={sent.short} onClick={() => followUp("short", shortMsg)}>
              <Send className="h-3.5 w-3.5" aria-hidden /> {t("cards.quiz.checkWritten", "Check my written answers")}
            </button>
          ) : null}
          <button type="button" className={secondary} onClick={restart}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t("cards.quiz.tryAgain", "Try again")}
          </button>
        </div>
        <CardSendNotice notice={notice} />
      </CardShell>
    );
  }

  const response = responses[q.id];
  const right = answered ? isCorrect(q, response) : null;
  return (
    <CardShell {...shell} data-quiz-phase="answering" data-question={index + 1}>
      <p className="text-xs text-faint" data-testid="quiz-progress">
        {t("cards.quiz.progress", "Question {{n}} of {{total}}", { n: index + 1, total: questions.length })}
      </p>
      <p className="mt-2 text-[15px] text-ink" data-testid="quiz-question">
        {q.prompt}
      </p>

      {q.type === "mcq" ? (
        <ul className="mt-3 flex flex-col gap-1.5" aria-label={t("cards.quiz.choices", "Choices")}>
          {q.choices.map((c, i) => {
            const chosen = answered && response === i;
            const isAnswer = answered && isCorrect(q, i);
            const tone = isAnswer ? "border-success bg-success/10" : chosen ? "border-danger bg-danger/10" : "border-line bg-canvas hover:border-accent";
            return (
              <li key={i}>
                <button type="button" disabled={answered} onClick={() => answer(i)} data-choice={i} className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm text-ink transition ${tone}`}>
                  <span className="w-4 shrink-0 text-xs font-semibold text-muted">{String.fromCharCode(65 + i)}</span>
                  <span className="min-w-0 flex-1">{c}</span>
                  {isAnswer ? <Check className="h-4 w-4 shrink-0 text-success" aria-hidden /> : chosen ? <X className="h-4 w-4 shrink-0 text-danger" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : q.type === "true_false" ? (
        <div className="mt-5 flex gap-2 sm:gap-3">
          {[true, false].map((v) => {
            const chosen = answered && response === v;
            const isAnswer = answered && isCorrect(q, v);
            const tone = isAnswer ? "border-success bg-success/10" : chosen ? "border-danger bg-danger/10" : "border-line bg-canvas hover:border-accent";
            return (
              <button key={String(v)} type="button" disabled={answered} onClick={() => answer(v)} data-choice={String(v)} className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium text-ink transition ${tone}`}>
                {v ? t("cards.quiz.true", "True") : t("cards.quiz.false", "False")}
              </button>
            );
          })}
        </div>
      ) : (
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          aria-label={t("cards.quiz.yourAnswer", "Your answer")}
          placeholder={t("cards.quiz.writeAnswer", "Write your answer")}
          className="mt-3 w-full resize-none rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent"
        />
      )}

      {answered && isAutoChecked(q) ? (
        <div className={`mt-3 rounded-lg px-3 py-2 text-sm ${right ? "bg-success/10" : "bg-danger/10"}`} data-testid="quiz-feedback" data-correct={String(Boolean(right))}>
          <p className="font-medium text-ink">{right ? t("cards.quiz.correct", "Correct.") : t("cards.quiz.notQuite", "Not quite. The answer is {{answer}}.", { answer: answerText(q) })}</p>
          {q.explanation ? <p className="mt-1 text-muted">{q.explanation}</p> : null}
        </div>
      ) : null}

      <div className="mt-5 flex justify-end">
        {q.type === "short" ? (
          <button type="button" className={primary} disabled={!draft.trim()} onClick={next}>
            {last ? t("cards.quiz.finish", "Finish") : t("common:actions.next", "Next")}
          </button>
        ) : answered ? (
          <button type="button" className={primary} onClick={next}>
            {last ? t("cards.quiz.seeScore", "See my score") : t("common:actions.next", "Next")}
          </button>
        ) : null}
      </div>
    </CardShell>
  );
}
