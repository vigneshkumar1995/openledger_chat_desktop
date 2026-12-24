/**
 * Quiz card logic (plan §3.3 G6): `{quiz_id, title, level, questions:[{id,
 * type, prompt, choices?, answer, explanation, concept}]}`.
 * ------------------------------------------------------------------
 * Practice mode: answers ship in the card. Multiple choice and true/false
 * are checked here; short answers are collected and checked by one
 * follow-up message at the end (the agent reads them in the chat).
 * Pure and client + server safe.
 */

import { tx } from "@/lib/i18n/translate";

export const QUIZ_TYPES = new Set(["mcq", "true_false", "short"]);

/** Questions the card can show, with a known type. */
export function quizQuestions(data) {
  return (Array.isArray(data?.questions) ? data.questions : [])
    .filter((q) => q && typeof q.prompt === "string" && q.prompt.trim())
    .map((q, i) => ({
      ...q,
      id: String(q.id ?? `q${i + 1}`),
      type: QUIZ_TYPES.has(q.type) ? q.type : Array.isArray(q.choices) && q.choices.length ? "mcq" : "short",
      choices: Array.isArray(q.choices) ? q.choices.map(String) : [],
    }))
    .slice(0, 20);
}

export const isAutoChecked = (q) => q?.type === "mcq" || q?.type === "true_false";

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** The index of the right choice for an MCQ: the answer may be an index, a letter or the choice text. */
export function correctChoice(q) {
  const choices = q?.choices || [];
  const a = q?.answer;
  if (typeof a === "number" && Number.isInteger(a) && a >= 0 && a < choices.length) return a;
  const text = norm(a);
  const byText = choices.findIndex((c) => norm(c) === text);
  if (byText >= 0) return byText;
  if (/^[a-z]$/.test(text)) {
    const i = text.charCodeAt(0) - 97;
    if (i < choices.length) return i;
  }
  // "B) Paris" / "B. Paris"
  const lead = /^([a-z])[).:\s]/.exec(text);
  if (lead) {
    const i = lead[1].charCodeAt(0) - 97;
    if (i < choices.length) return i;
  }
  return -1;
}

/** true / false from a boolean or "true"/"false"/"t"/"f"/"yes"/"no". */
export function truthOf(answer) {
  if (typeof answer === "boolean") return answer;
  const t = norm(answer);
  if (["true", "t", "yes", "correct"].includes(t)) return true;
  if (["false", "f", "no", "incorrect"].includes(t)) return false;
  return null;
}

/**
 * Is the response right? MCQ: the chosen index; T/F: a boolean.
 * Short answers are not checked here (null).
 */
export function isCorrect(q, response) {
  if (q?.type === "mcq") return correctChoice(q) >= 0 && response === correctChoice(q);
  if (q?.type === "true_false") return truthOf(q.answer) !== null && response === truthOf(q.answer);
  return null;
}

/** The right answer as text, for the explanation line. */
export function answerText(q) {
  if (q?.type === "mcq") {
    const i = correctChoice(q);
    return i >= 0 ? q.choices[i] : String(q.answer ?? "");
  }
  if (q?.type === "true_false") {
    const t = truthOf(q.answer);
    return t === null ? String(q.answer ?? "") : t ? tx("agents:lib.quiz.true", "True") : tx("agents:lib.quiz.false", "False");
  }
  return String(q?.answer ?? "");
}

/**
 * The score over the auto-checked questions.
 * @param {object[]} questions
 * @param {Record<string, any>} responses id -> response
 * @returns {{correct:number, total:number, short:number}}
 */
export function quizScore(questions, responses) {
  let correct = 0;
  let total = 0;
  let short = 0;
  for (const q of questions) {
    if (isAutoChecked(q)) {
      total += 1;
      if (isCorrect(q, responses?.[q.id]) === true) correct += 1;
    } else if (String(responses?.[q.id] ?? "").trim()) short += 1;
  }
  return { correct, total, short };
}

/** Concepts behind the questions answered wrongly (deduplicated, in order). */
export function missedConcepts(questions, responses) {
  const out = [];
  for (const q of questions) {
    if (!isAutoChecked(q) || isCorrect(q, responses?.[q.id]) !== false) continue;
    const c = String(q.concept || "").trim() || String(q.prompt).trim().slice(0, 80);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** "Practise my weak areas": the follow-up message naming the missed concepts. */
export function weakAreasMessage(data, concepts) {
  const topic = String(data?.title || "").trim();
  const list = concepts.slice(0, 8).join("; ");
  const level = String(data?.level || "").trim();
  return `Give me a new practice quiz${topic ? ` on ${topic}` : ""} that focuses on my weak areas: ${list}.${level ? ` Keep it at ${level} level.` : ""}`;
}

/** Short answers go back to the agent in one message to be checked. */
export function shortAnswersMessage(data, questions, responses) {
  const rows = questions
    .filter((q) => q.type === "short" && String(responses?.[q.id] ?? "").trim())
    .map((q, i) => `${i + 1}. Question: ${q.prompt.trim()}\n   My answer: ${String(responses[q.id]).trim()}`);
  if (!rows.length) return null;
  const topic = String(data?.title || "").trim();
  return `Please check my short answers${topic ? ` from the quiz "${topic}"` : ""} and tell me what I got right or missed:\n${rows.join("\n")}`;
}

/** What the card saves on its Studio message when finished (card state `done`). */
export function quizResultState(score) {
  return { state: "done", score: { correct: score.correct, total: score.total } };
}
