/**
 * The shape of a Council conversation, and its round trip to storage.
 * ------------------------------------------------------------------
 * In memory a conversation is `turns[]`:
 *
 *   {
 *     id, question,
 *     members: [{ id, label, text, status, error, errorCode, durationMs, sources }],
 *     judge:   { model, label, text, status, error } | null,
 *     chosen:  member id the user marked as the answer, or null
 *   }
 *
 * `sources` are the pages the gateway searched for that member
 * ({id, url, title}[]) — the same citations the chat thread shows.
 *
 * `status` is "pending" | "streaming" | "done" | "failed" | "skipped".
 *
 * Stored, a turn is the two rows the shared history store already
 * understands — a user row and an assistant row — with the whole council
 * carried on the assistant row under `council`. The assistant row's
 * `text` is the turn's CONTEXT ANSWER (see contextTextOf), so sidebar
 * search and snippets work unchanged.
 */

"use client";

import {
  JUDGE_WINNER_HEADING,
  JUDGE_VERDICT_HEADING,
  JUDGE_SYNTHESIS_HEADING,
} from "./constants";

/** Text between `heading` and the next of `nextHeadings`, or "" when absent. */
function section(raw, heading, nextHeadings) {
  const start = raw.indexOf(heading);
  if (start < 0) return "";
  const from = start + heading.length;
  let end = raw.length;
  for (const h of nextHeadings) {
    const at = raw.indexOf(h, from);
    if (at >= 0 && at < end) end = at;
  }
  return raw.slice(from, end).trim();
}

/**
 * The judge's three sections. Tolerant of a judge that skips one: no
 * headings at all reads as synthesis only, so an off-format reply still
 * shows as an answer rather than nothing.
 */
export function splitJudge(text) {
  const raw = typeof text === "string" ? text : "";
  const hasAny = [JUDGE_WINNER_HEADING, JUDGE_VERDICT_HEADING, JUDGE_SYNTHESIS_HEADING].some(
    (h) => raw.includes(h),
  );
  if (!hasAny) return { winner: "", verdict: "", synthesis: raw.trim() };
  return {
    winner: section(raw, JUDGE_WINNER_HEADING, [JUDGE_VERDICT_HEADING, JUDGE_SYNTHESIS_HEADING])
      .split("\n")[0]
      .replace(/^[\s*_`-]+|[\s*_`-]+$/g, "")
      .trim(),
    verdict: section(raw, JUDGE_VERDICT_HEADING, [JUDGE_SYNTHESIS_HEADING, JUDGE_WINNER_HEADING]),
    synthesis: section(raw, JUDGE_SYNTHESIS_HEADING, [JUDGE_WINNER_HEADING, JUDGE_VERDICT_HEADING]),
  };
}

/**
 * The member the judge named as winner, matched loosely — by label or id,
 * case-insensitively, then by containment either way, since a model may
 * quote "GPT-5.1" for a label of "GPT 5.1". Null when nothing matches.
 */
export function winnerOf(turn) {
  if (!turn?.judge || turn.judge.status !== "done") return null;
  const { winner } = splitJudge(turn.judge.text);
  const name = winner.toLowerCase();
  if (!name) return null;
  const norm = (s) => String(s || "").toLowerCase();
  const exact = turn.members.find((m) => norm(m.label) === name || norm(m.id) === name);
  if (exact) return exact;
  const loose = turn.members.filter(
    (m) =>
      m.status === "done" &&
      (name.includes(norm(m.label)) || norm(m.label).includes(name) || name.includes(norm(m.id))),
  );
  return loose.length === 1 ? loose[0] : null;
}

/**
 * How many members cited each URL in a turn. A page three of four models
 * read is worth more than one only Grok found — this is what the
 * citation rows use to say "cited by 3".
 */
export function citationCounts(turn) {
  const counts = new Map();
  for (const m of turn?.members || []) {
    for (const s of m.sources || []) {
      if (!s?.url) continue;
      counts.set(s.url, (counts.get(s.url) || 0) + 1);
    }
  }
  return counts;
}

/**
 * What the NEXT turn's models are told this turn answered. One answer,
 * not N — resending every column would compound both context and cost
 * on every follow-up.
 *
 * Preference: the answer the user picked, else the judge's synthesis,
 * else the first completed member.
 *
 * ⚠️ NOTHING SETS `chosen` ANY MORE. The "Use" button that set it was
 * removed from the card header, so for a new turn this starts at the
 * judge's synthesis. The branch stays because conversations saved while
 * the button existed still carry the field, and they should keep
 * continuing from the answer their reader picked.
 */
export function contextTextOf(turn) {
  if (!turn) return "";
  if (turn.chosen) {
    const picked = turn.members.find((m) => m.id === turn.chosen);
    if (picked?.text?.trim()) return picked.text;
  }
  if (turn.judge?.status === "done") {
    const { synthesis } = splitJudge(turn.judge.text);
    if (synthesis) return synthesis;
  }
  const first = turn.members.find((m) => m.status === "done" && m.text?.trim());
  return first?.text || "";
}

/**
 * The PICTURE the next turn should build on, if this turn made one.
 * ------------------------------------------------------------------
 * The image counterpart of contextTextOf, and it follows the same
 * preference, for stored turns, for the same reason — see the note
 * there on why `chosen` is read but no longer written.
 *
 * ⚠️ AN IMAGE COUNCIL HAS NO SYNTHESIS TO FALL BACK ON, so with the
 * "Use" button gone a follow-up builds on whichever picture arrived
 * first. That is the one place removing the button changed behaviour
 * rather than only the header.
 *
 * ⚠️ NO JUDGE BRANCH. An image council has no judge (see
 * isCouncilImageEligible) — the reader's eye is the verdict — so there
 * is no synthesis to fall back to, only the first picture that arrived.
 *
 * Images only: a video's bytes are not stored, just a gateway id that
 * expires, so there is nothing here that a later turn could read.
 *
 * @returns {{mediaType: string, url: string}[]} possibly empty
 */
export function contextMediaOf(turn) {
  if (!turn) return [];
  const imagesOf = (member) =>
    (member?.files || [])
      .filter((f) => f?.url && !String(f.mediaType || "").startsWith("video/"))
      .map((f) => ({ mediaType: f.mediaType || "image/png", url: f.url }));

  if (turn.chosen) {
    const picked = turn.members.find((m) => m.id === turn.chosen);
    const chosen = imagesOf(picked);
    if (chosen.length) return chosen;
  }
  for (const m of turn.members || []) {
    if (m.status !== "done") continue;
    const files = imagesOf(m);
    if (files.length) return files;
  }
  return [];
}

/** turns[] -> rows for the history store. */
export function turnsToStored(turns) {
  const out = [];
  for (const turn of turns) {
    out.push({ role: "user", text: turn.question });

    /**
     * IMAGE MEMBERS DO NOT STORE THEIR PICTURES INLINE.
     *
     * They go in the message's `media` array, which is the same path an
     * ordinary image chat uses: persistMessages() in
     * lib/chat/conversation-store-idb.js lifts every data: URL out into
     * the content-addressed `blobs` table and leaves a `blobId` behind.
     * That keeps raw bytes (not 33%-larger base64) out of the message
     * JSON, and dedupes two members that happened to draw the same
     * picture.
     *
     * `media` is flat and a turn is columnar, so each item carries the
     * `memberId` that storedToTurns() groups by on the way back.
     */
    const media = [];
    for (const m of turn.members) {
      for (const f of m.files || []) {
        if (!f?.url) continue;
        media.push({
          kind: "image",
          memberId: m.id,
          dataUrl: f.url,
          ...(f.mediaType ? { mediaType: f.mediaType } : {}),
          ...(f.blobId ? { blobId: f.blobId } : {}),
        });
      }
    }

    out.push({
      role: "assistant",
      text: contextTextOf(turn),
      // `id` is the internal key and stays "council"; `label` is what a
      // reader sees on the answer. See lib/council/constants.js.
      model: { id: "council", label: "Compare" },
      ...(media.length ? { media } : {}),
      ...(turn.members.every((m) => m.status === "failed") ? { failed: true } : {}),
      council: {
        members: turn.members.map((m) => ({
          id: m.id,
          label: m.label,
          text: m.text || "",
          // Without this a restored image council renders its caption as
          // prose and shows no picture at all.
          ...(m.kind && m.kind !== "chat" ? { kind: m.kind } : {}),
          status: m.status === "streaming" || m.status === "pending" ? "failed" : m.status,
          ...(m.error ? { error: m.error } : {}),
          // So a restored failed image column still offers another model.
          ...(m.error && m.errorCode ? { errorCode: m.errorCode } : {}),
          ...(typeof m.durationMs === "number" ? { durationMs: m.durationMs } : {}),
          ...(m.sources?.length
            ? {
                sources: m.sources.map((x) => ({
                  url: x.url,
                  ...(x.title ? { title: x.title } : {}),
                  ...(x.id && x.id !== x.url ? { id: x.id } : {}),
                })),
              }
            : {}),
        })),
        judge: turn.judge
          ? {
              model: turn.judge.model,
              label: turn.judge.label,
              text: turn.judge.text || "",
              status:
                turn.judge.status === "streaming" || turn.judge.status === "pending"
                  ? "failed"
                  : turn.judge.status,
              ...(turn.judge.error ? { error: turn.judge.error } : {}),
            }
          : null,
        chosen: turn.chosen || null,
      },
    });
  }
  return out;
}

/** Rows from the history store -> turns[]. Rows without a council block are skipped. */
export function storedToTurns(messages) {
  const turns = [];
  let pendingQuestion = null;
  for (const m of messages || []) {
    if (m?.role === "user") {
      pendingQuestion = m.text || "";
      continue;
    }
    if (m?.role !== "assistant" || !m.council) continue;

    // Pictures come back on the message, hydrated to data: URLs by the
    // store; regroup them into the column that drew each one.
    const filesByMember = new Map();
    for (const item of m.media || []) {
      if (item?.kind !== "image" || !item.memberId) continue;
      const url = item.url || item.dataUrl;
      if (!url) continue;
      const list = filesByMember.get(item.memberId) || [];
      list.push({ url, mediaType: item.mediaType || "image/png" });
      filesByMember.set(item.memberId, list);
    }

    turns.push({
      id: `t_${turns.length}`,
      question: pendingQuestion || "",
      members: (m.council.members || []).map((x) => ({
        id: x.id,
        label: x.label || x.id,
        kind: x.kind || "chat",
        text: x.text || "",
        status: x.status || (x.text ? "done" : "failed"),
        error: x.error || null,
        errorCode: x.errorCode || null,
        durationMs: typeof x.durationMs === "number" ? x.durationMs : null,
        sources: (x.sources || [])
          .filter((s) => s?.url)
          .map((s) => ({ id: s.id || s.url, url: s.url, title: s.title || "" })),
        files: filesByMember.get(x.id) || [],
      })),
      judge: m.council.judge
        ? {
            model: m.council.judge.model,
            label: m.council.judge.label || m.council.judge.model,
            text: m.council.judge.text || "",
            status: m.council.judge.status || (m.council.judge.text ? "done" : "failed"),
            error: m.council.judge.error || null,
          }
        : null,
      chosen: m.council.chosen || null,
    });
    pendingQuestion = null;
  }
  return turns;
}
