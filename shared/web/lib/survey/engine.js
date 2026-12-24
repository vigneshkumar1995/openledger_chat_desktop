/**
 * Survey engine: the rules of a one-question-at-a-time survey, with no UI.
 * ------------------------------------------------------------------
 * The survey JSON is the backend's format (GET /subscriptions/cancel-survey,
 * and the test copy in lib/survey/__tests__/fixtures/cancel-survey.json):
 *
 *   { id, version, start, questions: [
 *       { id, type: "radio" | "checkbox" | "text", title, next,
 *         options?: [{ id, label, next?, freeText?, pinLast? }],
 *         shuffle?, min?, max?, optional?, maxLength?, placeholder? } ] }
 *
 * Ids are numbers. `next` is the id of the next question, or null for
 * the end (the thank-you screen).
 *
 * An answer, per question id:  { optionIds: number[], text: string }
 *
 * ⚠️ WHICH `next` WINS. A radio answer's own `next` wins; without one the
 * question's `next` is used. Checkbox and text questions use only the
 * question's `next`: several ticks could point to different places.
 * Question 1 of the cancel survey has `next: null` at the question level
 * while each answer has its own `next`, so null there is NOT "the end".
 *
 * Nothing here knows about billing, so any other survey can use it.
 */

export const SURVEY_TYPES = Object.freeze(["radio", "checkbox", "text"]);
export const DEFAULT_MAX_LENGTH = 1000;

const isId = (value) => (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value !== "");
const str = (value) => (typeof value === "string" ? value : "");

/**
 * The survey with anything unusable taken out, so bad data can't break a
 * page: unknown types, choice questions without options, options without
 * an id. A `next` pointing at a question that isn't there becomes null.
 * Returns null when nothing usable is left.
 */
export function cleanSurvey(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.questions)) return null;

  const questions = raw.questions
    .filter((q) => q && isId(q.id) && SURVEY_TYPES.includes(q.type))
    .map((q) => {
      const base = {
        id: q.id,
        type: q.type,
        title: str(q.title),
        next: isId(q.next) ? q.next : null,
        optional: q.optional === true,
      };
      if (q.type === "text") {
        const maxLength = Number.isInteger(q.maxLength) && q.maxLength > 0 ? q.maxLength : DEFAULT_MAX_LENGTH;
        return { ...base, maxLength, placeholder: str(q.placeholder) };
      }
      const options = (Array.isArray(q.options) ? q.options : [])
        .filter((o) => o && isId(o.id))
        .map((o) => ({
          id: o.id,
          label: str(o.label),
          ...(Object.hasOwn(o, "next") ? { next: isId(o.next) ? o.next : null } : {}),
          freeText: o.freeText === true,
          pinLast: o.pinLast === true,
        }));
      const choice = { ...base, options, shuffle: q.shuffle === true };
      if (q.type === "checkbox") {
        const min = Number.isInteger(q.min) && q.min >= 0 ? q.min : 1;
        const max = Number.isInteger(q.max) && q.max >= 1 ? q.max : null;
        return { ...choice, min, max };
      }
      return choice;
    })
    .filter((q) => q.type === "text" || q.options.length > 0);

  if (!questions.length) return null;

  const ids = new Set(questions.map((q) => q.id));
  const known = (next) => (next !== null && ids.has(next) ? next : null);
  for (const q of questions) {
    q.next = known(q.next);
    if (q.options) for (const o of q.options) if (Object.hasOwn(o, "next")) o.next = known(o.next);
  }

  return {
    id: isId(raw.id) ? raw.id : null,
    version: Number.isInteger(raw.version) ? raw.version : null,
    start: ids.has(raw.start) ? raw.start : questions[0].id,
    questions,
  };
}

export function questionById(survey, id) {
  return survey?.questions.find((q) => q.id === id) || null;
}

const emptyAnswer = () => ({ optionIds: [], text: "" });
const answerFor = (answers, id) => answers?.[id] || emptyAnswer();
const pickedFreeText = (question, answer) =>
  (question.options || []).some((o) => o.freeText && answer.optionIds.includes(o.id));

/** The id of the question after `question` for this answer, or null for the end. */
export function nextQuestionId(question, answer) {
  if (!question) return null;
  if (question.type === "radio") {
    const picked = question.options.find((o) => o.id === answer?.optionIds?.[0]);
    if (picked && Object.hasOwn(picked, "next")) return picked.next;
  }
  return question.next;
}

/**
 * Is this answer complete enough to move on?
 * Radio: one known option. Checkbox: between `min` and `max` options.
 * Text: something typed (or the question is optional). A picked
 * "Other" (freeText) answer needs its text, unless the question is optional.
 * Text never goes over `maxLength`.
 */
export function isAnswered(question, answer = emptyAnswer()) {
  if (!question) return false;
  const text = str(answer.text);
  if (question.type === "text") {
    if (text.length > question.maxLength) return false;
    return question.optional || text.trim() !== "";
  }
  const known = new Set(question.options.map((o) => o.id));
  const ids = (answer.optionIds || []).filter((id) => known.has(id));
  if (ids.length !== (answer.optionIds || []).length) return false;
  if (text.length > DEFAULT_MAX_LENGTH) return false;
  if (question.type === "radio") {
    if (ids.length === 0) return question.optional;
    if (ids.length !== 1) return false;
  } else {
    if (ids.length === 0 && question.optional) return true;
    if (ids.length < Math.max(question.min, question.optional ? 0 : 1)) return false;
    if (question.max !== null && ids.length > question.max) return false;
  }
  if (pickedFreeText(question, { optionIds: ids }) && text.trim() === "" && !question.optional) return false;
  return true;
}

/**
 * The questions this user sees, in order, from the start, following the
 * answers given so far. Stops at the end, or at a loop.
 */
export function pathOf(survey, answers) {
  const path = [];
  const seen = new Set();
  let id = survey?.start ?? null;
  while (id !== null && !seen.has(id)) {
    const q = questionById(survey, id);
    if (!q) break;
    seen.add(id);
    path.push(id);
    id = nextQuestionId(q, answerFor(answers, id));
  }
  return path;
}

/** Steps left from `id` to the end, counting `id`. An undecided radio branch counts its longest way. */
function stepsFrom(survey, id, answers, seen = new Set()) {
  if (id === null || seen.has(id)) return 0;
  const q = questionById(survey, id);
  if (!q) return 0;
  const nextSeen = new Set(seen).add(id);
  const answer = answerFor(answers, id);
  const decided = q.type !== "radio" || answer.optionIds.length > 0;
  if (decided) return 1 + stepsFrom(survey, nextQuestionId(q, answer), answers, nextSeen);
  const targets = new Set(q.options.map((o) => (Object.hasOwn(o, "next") ? o.next : q.next)));
  let longest = 0;
  for (const target of targets) longest = Math.max(longest, stepsFrom(survey, target, answers, nextSeen));
  return 1 + longest;
}

/**
 * "Step {index} of {total}" for the question `currentId`: the count follows
 * THIS user's path, not every question in the survey. Before question 1 is
 * answered the total is the longest way through, so it can only shrink.
 */
export function stepInfo(survey, answers, currentId) {
  const path = pathOf(survey, answers);
  const at = path.indexOf(currentId);
  const index = (at === -1 ? path.length : at) + 1;
  return { index, total: index - 1 + stepsFrom(survey, currentId, answers) };
}

/** Options in display order: shuffled when the question asks, `pinLast` ones kept at the bottom. */
export function displayOptions(question, random = Math.random) {
  const options = question?.options || [];
  if (!question?.shuffle) return options;
  const free = options.filter((o) => !o.pinLast);
  const pinned = options.filter((o) => o.pinLast);
  for (let i = free.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [free[i], free[j]] = [free[j], free[i]];
  }
  return [...free, ...pinned];
}

/**
 * The answers in the backend's POST format, for the questions on this
 * user's path only (an answer left behind by going Back and changing
 * branch is not sent):
 *
 *   radio / checkbox  { questionId, optionIds: [...] }  (+ text when a picked answer is "Other")
 *   text              { questionId, text }               (left out when empty)
 */
export function answersForSubmit(survey, answers) {
  const out = [];
  for (const id of pathOf(survey, answers)) {
    const q = questionById(survey, id);
    const answer = answerFor(answers, id);
    const text = str(answer.text).trim();
    if (q.type === "text") {
      if (text) out.push({ questionId: id, text: text.slice(0, q.maxLength) });
      continue;
    }
    const known = new Set(q.options.map((o) => o.id));
    const optionIds = answer.optionIds.filter((o) => known.has(o));
    if (!optionIds.length) continue;
    const entry = { questionId: id, optionIds: q.type === "radio" ? optionIds.slice(0, 1) : optionIds };
    if (text && pickedFreeText(q, { optionIds: entry.optionIds })) entry.text = text.slice(0, DEFAULT_MAX_LENGTH);
    out.push(entry);
  }
  return out;
}

/**
 * The whole POST body (the backend's sample format).
 * @param {{ survey: object, answers: object, plan?: string|null, language?: string,
 *           completed: boolean, now?: Date }} args
 */
export function buildSubmitBody({ survey, answers, plan = null, language = "en", completed, now = new Date() }) {
  return {
    surveyId: survey.id,
    version: survey.version,
    plan: plan || null,
    language,
    answers: answersForSubmit(survey, answers),
    completed: Boolean(completed),
    submittedAt: now.toISOString(),
  };
}
