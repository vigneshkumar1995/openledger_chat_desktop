/**
 * One Council turn: fan the question out to every member, then judge.
 * ------------------------------------------------------------------
 * Members go through the SAME /api/chat route as an ordinary message
 * (flagged `council: "member"`), so the allowlist, plan gate, system
 * prompt, memory injection and error wording are all the ones chat
 * already has. Each call carries the conversation id, so the gateway
 * groups the N+1 spend rows under one session, and the route tags them
 * so they read as a Council turn rather than N chats.
 *
 * The judge is its own small route: no tools, a fixed prompt, and it
 * only ever sees the finished answers — never the memory block.
 *
 * Three entry points, because the screen can re-run ONE member (↻ on a
 * card) and must then re-judge without touching the other columns:
 *   runMember       one column
 *   runJudge        the rail, over whichever answers are done
 *   runCouncilTurn  all members in parallel, then the judge
 */

"use client";

import { streamUIText } from "./stream";
import { contextMediaOf, contextTextOf } from "./turns";
import { COUNCIL_MIN_MEMBERS } from "./constants";
import { recentModelsStore } from "@/lib/chat/recent-models-store";
import { CONTEXT_LIMIT_MESSAGE, markContextLimit } from "@/lib/chat/context-limit-store";
import { tx } from "@/lib/i18n/translate";

let seq = 0;
const nextId = (prefix) => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

/**
 * Prior turns as the UIMessage[] /api/chat expects: each earlier
 * question followed by that turn's ONE context answer.
 */
export function historyMessages(turns, { withMedia = false } = {}) {
  const out = [];
  const list = turns || [];
  /**
   * ⚠️ THE LAST TURN'S PICTURE, NOT EVERY TURN'S. An image is a data URL
   * of a megabyte or three; carrying one per turn would put six of them
   * in the sixth follow-up — slow, billed by the token, and past what
   * most models will take. A follow-up refers to the picture just made.
   */
  const mediaTurn = withMedia ? list[list.length - 1] : null;

  for (const turn of list) {
    if (!turn.question?.trim()) continue;
    const answer = contextTextOf(turn);
    const media = turn === mediaTurn ? contextMediaOf(turn) : [];

    /**
     * ⚠️ A PICTURE COUNTS AS AN ANSWER. Skipping on empty text alone
     * dropped an image turn out of the history alto­gether whenever its
     * model emitted no caption — the follow-up was then told nothing
     * about the turn it was following up on.
     */
    if (!answer.trim() && !media.length) continue;

    out.push({ id: nextId("u"), role: "user", parts: [{ type: "text", text: turn.question }] });
    out.push({
      id: nextId("a"),
      role: "assistant",
      parts: [
        ...(answer.trim() ? [{ type: "text", text: answer }] : []),
        ...media.map((f) => ({ type: "file", mediaType: f.mediaType, url: f.url })),
      ],
    });
  }
  return out;
}

/** The same, as {role,text}[] for the judge's context block. */
function historyForJudge(turns) {
  const out = [];
  for (const turn of turns) {
    const answer = contextTextOf(turn);
    if (!turn.question?.trim() || !answer.trim()) continue;
    out.push({ role: "user", text: turn.question });
    out.push({ role: "assistant", text: answer });
  }
  // Only the last few exchanges — the judge needs orientation, not a transcript.
  return out.slice(-6);
}

const stoppedOr = (err, fallback) =>
  err?.name === "AbortError" ? tx("compare:run.stopped", "Stopped.") : err?.message || fallback;

/**
 * The same, but recognising the one failure that ends the conversation.
 *
 * ⚠️ COMPARE REACHES THE LIMIT SOONER THAN CHAT, which is why it is
 * covered at all. One send fans out to every selected model, and each
 * carries the whole history — so a conversation that Classic Chat
 * would still accept can already be past what the proxy in front of
 * this application will take.
 *
 * ⚠️ MARKED ONCE PER MEMBER, AND THAT IS HARMLESS. All N members fail
 * together and each calls this, but markContextLimit is idempotent and
 * notifies only on the first change — the alert does not flicker N
 * times.
 *
 * @param {unknown} err
 * @param {string} conversationId  the conversation to lock
 * @param {string} fallback
 */
function failureMessage(err, conversationId, fallback) {
  if (err?.contextLimit) {
    markContextLimit(conversationId);
    return CONTEXT_LIMIT_MESSAGE;
  }
  return stoppedOr(err, fallback);
}

/**
 * Stream one member's answer. Reports progress through `onMember` and
 * resolves with the finished member (never rejects — a failure is a
 * status on the card, not an exception in the caller).
 *
 * @param {object} args
 * @param {string} args.question
 * @param {object[]} args.priorTurns
 * @param {{id: string, label: string}} args.member
 * @param {string} args.apiKey
 * @param {string} args.conversationId
 * @param {string} args.planId
 * @param {string[]} args.memories
 * @param {string[]} [args.conversationSummaries]
 * @param {string[]} [args.fileChunks]
 * @param {AbortSignal} [args.signal]
 * @param {(memberId: string, patch: object) => void} args.onMember
 */
export async function runMember({
  question,
  priorTurns,
  member,
  apiKey,
  conversationId,
  planId,
  memories,
  conversationSummaries,
  fileChunks,
  signal,
  onMember,
}) {
  // A request is going out with this model — see lib/chat/recent-models-store.
  recentModelsStore.record(member.id);

  /*
    ⚠️ ONLY WHERE THE MODEL CAN READ IT. A member that does not take an
    image gets the caption alone, exactly as before — sending a picture
    to a model that cannot see one turns a follow-up into a failure, and
    "Use" would then be worse than useless on an image card.
  */
  const messages = [
    ...historyMessages(priorTurns, { withMedia: Boolean(member.acceptsImage) }),
    { id: nextId("u"), role: "user", parts: [{ type: "text", text: question }] },
  ];
  const startedAt = Date.now();
  const isImage = member.kind === "image";
  onMember(member.id, {
    status: "streaming",
    text: "",
    error: null,
    errorCode: null,
    sources: [],
    files: [],
    progress: isImage ? { status: "queued", progress: 0 } : null,
    startedAt,
    durationMs: null,
  });
  try {
    const { text, error, errorCode, sources, files } = await streamUIText(
      "/api/chat",
      {
        messages,
        model: member.id,
        apiKey,
        conversationId,
        planId,
        memories: memories?.length ? memories : undefined,
        conversationSummaries: conversationSummaries?.length ? conversationSummaries : undefined,
        fileChunks: fileChunks?.length ? fileChunks : undefined,
        council: "member",
      },
      {
        signal,
        onDelta: (_delta, text) => onMember(member.id, { text }),
        // Citations arrive as the gateway finds them; show them live.
        onSource: (_source, all) => onMember(member.id, { sources: [...all] }),
        // An image model streams nothing for the seconds it is drawing —
        // without this the column looks hung.
        onFile: (_file, all) => onMember(member.id, { files: [...all] }),
        onProgress: (progress) => onMember(member.id, { progress }),
      },
    );
    const durationMs = Date.now() - startedAt;
    /**
     * What counts as a failure differs by kind. A text member is judged
     * on its prose; an image member always emits the same one-line
     * caption, so the PICTURE is the answer — a turn that streamed the
     * caption but no file failed, however complete the text looks.
     */
    const failed = isImage
      ? Boolean(error) || !files.length
      : Boolean(error) || !text.trim();
    const patch = {
      status: failed ? "failed" : "done",
      text,
      error: failed
        ? error || (isImage ? tx("compare:run.errors.noImage", "No image from this model.") : tx("compare:run.errors.noAnswer", "This model didn’t return an answer."))
        : null,
      /* Only with an error the route classified: a column that just drew nothing has no code. */
      errorCode: failed && error ? errorCode || null : null,
      durationMs,
      sources,
      files,
    };
    onMember(member.id, patch);
    return { ...member, ...patch };
  } catch (err) {
    const patch = {
      status: "failed",
      error: failureMessage(err, conversationId, tx("compare:run.errors.requestFailed", "Request failed.")),
      durationMs: Date.now() - startedAt,
    };
    onMember(member.id, patch);
    return { ...member, text: "", sources: [], files: [], ...patch };
  }
}

/**
 * Judge the finished answers. Skips itself (status "skipped") when fewer
 * than COUNCIL_MIN_MEMBERS answered — there is nothing to compare.
 *
 * @param {object} args
 * @param {string} args.question
 * @param {object[]} args.priorTurns
 * @param {object[]} args.members       the turn's members, any status
 * @param {{model: string, label: string}} args.judge
 * @param {string} args.apiKey
 * @param {string} args.conversationId
 * @param {AbortSignal} [args.signal]
 * @param {(patch: object) => void} args.onJudge
 */
export async function runJudge({
  question,
  priorTurns,
  members,
  judge,
  apiKey,
  conversationId,
  signal,
  onJudge,
}) {
  // The judge is a model running against the reader's question too, so
  // it counts as used exactly like a member does.
  recentModelsStore.record(judge?.model);

  const answered = members.filter((m) => m.status === "done" && m.text?.trim());
  if (answered.length < COUNCIL_MIN_MEMBERS) {
    const result = {
      ...judge,
      status: "skipped",
      text: "",
      error:
        answered.length === 0
          ? tx("compare:run.judge.noAnswers", "No model answered, so there is nothing to judge.")
          : tx("compare:run.judge.oneAnswer", "Only one model responded, so there is nothing to compare."),
    };
    onJudge(result);
    return result;
  }

  onJudge({ ...judge, status: "streaming", text: "", error: null });
  try {
    const { text, error } = await streamUIText(
      "/api/council/judge",
      {
        question,
        answers: answered.map((r) => ({
          model: r.id,
          label: r.label,
          text: r.text,
          sources: (r.sources || []).map((s) => ({ url: s.url, title: s.title })),
        })),
        history: historyForJudge(priorTurns),
        judgeModel: judge.model,
        apiKey,
        conversationId,
      },
      { signal, onDelta: (_delta, text) => onJudge({ text }) },
    );
    const failed = Boolean(error) || !text.trim();
    const result = {
      ...judge,
      status: failed ? "failed" : "done",
      text,
      error: failed ? error || tx("compare:run.judge.empty", "The judge returned nothing.") : null,
    };
    onJudge(result);
    return result;
  } catch (err) {
    const result = { ...judge, status: "failed", text: "", error: failureMessage(err, conversationId, tx("compare:run.judge.failed", "Judge failed.")) };
    onJudge(result);
    return result;
  }
}

/**
 * @param {object} args
 * @param {string} args.question
 * @param {object[]} args.priorTurns       finished turns before this one
 * @param {{id: string, label: string}[]} args.members
 * @param {{model: string, label: string}|null} args.judge   null = no judge pass
 * @param {string} args.apiKey
 * @param {string} args.conversationId
 * @param {string} args.planId
 * @param {string[]} args.memories
 * @param {string[]} [args.conversationSummaries]
 * @param {string[]} [args.fileChunks]
 * @param {(memberId: string) => AbortSignal|undefined} [args.memberSignal]
 * @param {AbortSignal} [args.judgeSignal]
 * @param {(memberId: string, patch: object) => void} args.onMember
 * @param {(patch: object) => void} args.onJudge
 * @returns {Promise<{ members: object[], judge: object }>}
 */
export async function runCouncilTurn({
  question,
  priorTurns,
  members,
  judge,
  apiKey,
  conversationId,
  planId,
  memories,
  conversationSummaries,
  fileChunks,
  memberSignal,
  judgeSignal,
  onMember,
  onJudge,
}) {
  const results = await Promise.all(
    members.map((member) =>
      runMember({
        question,
        priorTurns,
        member,
        apiKey,
        conversationId,
        planId,
        memories,
        conversationSummaries,
        fileChunks,
        signal: memberSignal?.(member.id),
        onMember,
      }),
    ),
  );

  if (!judge) return { members: results, judge: null };

  if (judgeSignal?.aborted) {
    const result = { ...judge, status: "skipped", text: "", error: tx("compare:run.stopped", "Stopped.") };
    onJudge(result);
    return { members: results, judge: result };
  }

  const judged = await runJudge({
    question,
    priorTurns,
    members: results,
    judge,
    apiKey,
    conversationId,
    signal: judgeSignal,
    onJudge,
  });
  return { members: results, judge: judged };
}
