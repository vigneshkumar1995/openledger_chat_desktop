/**
 * Team rooms: @-mentions (plan §3.1, §3.7).
 * ------------------------------------------------------------------
 * A handle is lower-case `[a-z0-9_]{2,32}`. `@all` wakes every agent;
 * every other handle must be a live agent member of the room (Octo is the
 * member with handle `octo`). Unknown handles stay plain text.
 *
 * A mention starts at the beginning of the text or after a character that
 * is not a letter, digit, `_` or `@`, so an email address (`me@site.com`)
 * is never read as one.
 *
 * Studio resolves mentions again when the message is saved (the source of
 * truth for who wakes); this module only drives the composer and the
 * rendering of mentions as links.
 */

import { tx } from "@/lib/i18n/translate";

export const HANDLE_RE = /^[a-z0-9_]{2,32}$/;
export const ALL_HANDLE = "all";

const MENTION_G = /(^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{2,32})(?![A-Za-z0-9_])/g;

/** Agent members by lower-case handle. */
export function handleIndex(members) {
  const map = new Map();
  for (const m of members || []) {
    if (!m || m.kind === "user") continue;
    const h = typeof m.handle === "string" ? m.handle.toLowerCase() : "";
    if (HANDLE_RE.test(h)) map.set(h, m);
  }
  return map;
}

/**
 * The `@query` being typed right before the caret, or null.
 * @returns {{query:string, start:number} | null} start = index of the `@`
 */
export function mentionAt(text, caret) {
  const s = String(text ?? "");
  const end = Math.max(0, Math.min(caret ?? s.length, s.length));
  const m = /(^|[^A-Za-z0-9_@])@([A-Za-z0-9_]{0,32})$/.exec(s.slice(0, end));
  if (!m) return null;
  return { query: m[2].toLowerCase(), start: end - m[2].length - 1 };
}

/**
 * Autocomplete options for `query`: agents whose handle starts with it
 * first, then agents whose name contains it, then `@all`.
 * @returns {Array<{kind:"agent"|"all", handle:string, name:string, emoji?:string, color?:string, is_octo?:boolean}>}
 */
export function suggestMentions(members, query, { limit = 8 } = {}) {
  const q = String(query || "").toLowerCase();
  const agents = [...handleIndex(members).entries()];
  const byHandle = [];
  const byName = [];
  for (const [handle, m] of agents) {
    const option = { kind: "agent", handle, name: m.name || handle, emoji: m.emoji || "", color: m.color || "", is_octo: Boolean(m.is_octo) };
    if (handle.startsWith(q)) byHandle.push(option);
    else if (q && String(m.name || "").toLowerCase().includes(q)) byName.push(option);
  }
  // Octo first among equals, then alphabetical: a stable order the keyboard can learn.
  const order = (a, b) => (a.is_octo === b.is_octo ? a.handle.localeCompare(b.handle) : a.is_octo ? -1 : 1);
  const out = [...byHandle.sort(order), ...byName.sort(order)];
  if (agents.length && ALL_HANDLE.startsWith(q)) out.push({ kind: "all", handle: ALL_HANDLE, name: tx("agents:lib.rooms.everyone", "Everyone in the room") });
  return out.slice(0, limit);
}

/** Replace the `@query` at [start, caret) with `@handle ` → the new text and caret. */
export function insertMention(text, start, caret, handle) {
  const s = String(text ?? "");
  const before = s.slice(0, start);
  const after = s.slice(caret).replace(/^[A-Za-z0-9_]+/, "");
  const token = `@${handle}`;
  const spacer = after.startsWith(" ") ? "" : " ";
  return { text: `${before}${token}${spacer}${after}`, caret: before.length + token.length + 1 };
}

/**
 * The room members a text mentions, in first-mention order, each once.
 * @returns {Array<{kind:"all"} | {kind:"agent", handle:string, assistant_id:string|null}>}
 */
export function parseMentions(text, members) {
  const index = handleIndex(members);
  const seen = new Set();
  const out = [];
  for (const m of String(text ?? "").matchAll(MENTION_G)) {
    const h = m[2].toLowerCase();
    if (seen.has(h)) continue;
    if (h === ALL_HANDLE) {
      seen.add(h);
      out.push({ kind: "all" });
    } else if (index.has(h)) {
      seen.add(h);
      out.push({ kind: "agent", handle: h, assistant_id: index.get(h).assistant_id ?? null });
    }
  }
  return out;
}

/**
 * Text split into plain runs and mentions of real members (for rendering
 * mentions as links). `@all` is a mention too.
 * @returns {Array<{type:"text", text:string} | {type:"mention", handle:string, text:string, member:object|null}>}
 */
export function splitMentions(text, members) {
  const s = String(text ?? "");
  const index = handleIndex(members);
  const out = [];
  let at = 0;
  for (const m of s.matchAll(MENTION_G)) {
    const h = m[2].toLowerCase();
    if (h !== ALL_HANDLE && !index.has(h)) continue;
    const start = m.index + m[1].length;
    if (start > at) out.push({ type: "text", text: s.slice(at, start) });
    out.push({ type: "mention", handle: h, text: `@${m[2]}`, member: index.get(h) || null });
    at = start + 1 + m[2].length;
  }
  if (at < s.length) out.push({ type: "text", text: s.slice(at) });
  return out;
}

/**
 * Markdown with each real mention turned into a link (`[@h](href)`), left
 * alone inside code fences and inline code so code samples don't change.
 */
export function linkMentionsMarkdown(markdown, members, hrefFor) {
  const s = String(markdown ?? "");
  const parts = s.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part; // a code fence or inline code
      return splitMentions(part, members)
        .map((seg) => (seg.type === "mention" ? `[${seg.text}](${hrefFor(seg.handle)})` : seg.text))
        .join("");
    })
    .join("");
}
