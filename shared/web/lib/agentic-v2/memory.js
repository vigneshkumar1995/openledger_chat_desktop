/**
 * Memory you can see and control (M1, plan §3.1) — shared by the Memory
 * panel, the `memory` card and the BFF routes.
 *
 *   memory_mode  auto  the agent saves; the card says "Saved to memory · Undo"
 *                ask   the agent proposes; nothing is saved until "Save"
 *                off   never saves, never reads (no user_facts are sent)
 */

import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";
import { isUuid } from "./ids";

export const MEMORY_MODES = ["auto", "ask", "off"];
export const MEMORY_MODE_DEFAULT = "auto";
export const MEMORY_KINDS = ["fact", "preference", "project"];
export const MEMORY_TEXT_MAX = 300;

export const MEMORY_MODE_LABELS = {
  auto: lazyText({
    label: msg("agents:lib.memory.mode.auto.label", "Save automatically"),
    hint: msg("agents:lib.memory.mode.auto.hint", "The assistant remembers useful things and tells you each time. You can undo."),
  }),
  ask: lazyText({
    label: msg("agents:lib.memory.mode.ask.label", "Ask me first"),
    hint: msg("agents:lib.memory.mode.ask.hint", "The assistant suggests things to remember. Nothing is saved until you say yes."),
  }),
  off: lazyText({
    label: msg("agents:lib.memory.mode.off.label", "Off"),
    hint: msg("agents:lib.memory.mode.off.hint", "Nothing is saved and saved notes are not used."),
  }),
};

export const KIND_LABELS = lazyText({
  fact: msg("agents:lib.memory.kind.fact", "About you"),
  preference: msg("agents:lib.memory.kind.preference", "Preference"),
  project: msg("agents:lib.memory.kind.project", "Project"),
});

export const cleanMemoryMode = (m) => (MEMORY_MODES.includes(m) ? m : MEMORY_MODE_DEFAULT);
export const cleanKind = (k) => (MEMORY_KINDS.includes(k) ? k : "fact");

/**
 * Things that must never be saved (plan §3.1): passwords, keys, card
 * numbers, government/health ids. The harness has its own guard; this one
 * covers the "Save" button and manual notes.
 */
const SENSITIVE = [
  /\b(?:\d[ -]?){13,19}\b/, // card-like digit runs
  /\b\d{3}-\d{2}-\d{4}\b/, // US SSN
  /\b(password|passcode|passwd|pin code|cvv|cvc|otp|api[_ -]?key|secret key|private key|seed phrase|mnemonic)\b/i,
  /\b(sk|pk|rk)[-_][A-Za-z0-9_-]{12,}\b/, // API-key shapes
  /\bAKIA[0-9A-Z]{16}\b/,
  /\b(passport|social security|national insurance|aadhaar|medicare)\s*(no\.?|number|#)?\s*[:#]?\s*[A-Z0-9]{6,}/i,
];

export function looksSensitive(text) {
  const t = String(text || "");
  return SENSITIVE.some((re) => re.test(t));
}

/** Text a note may hold, or `{error}`. */
export function cleanMemoryText(text) {
  const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  if (!t) return { error: tx("agents:lib.memory.errors.empty", "Write something to remember.") };
  if (t.length > MEMORY_TEXT_MAX) return { error: tx("agents:lib.memory.errors.tooLong", "Notes can be up to {{max}} characters.", { max: MEMORY_TEXT_MAX }) };
  if (looksSensitive(t)) return { error: tx("agents:lib.memory.errors.sensitive", "That looks like private information (a password, number or key), so it won't be saved.") };
  return { value: t };
}

/** Studio's list (`{notes}`, `{memory}` or an array) → panel rows, pinned first then newest. */
export function normalizeNotes(body) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.notes) ? body.notes : Array.isArray(body?.memory) ? body.memory : [];
  return list
    .filter((n) => n && typeof n.id === "string" && typeof n.text === "string")
    .map((n) => ({
      id: n.id,
      text: n.text,
      kind: cleanKind(n.kind),
      pinned: Boolean(n.pinned),
      lane: n.lane === "uncensored" ? "uncensored" : "standard",
      source: n.source || null,
      source_thread_id: n.source_thread_id || null,
      created_at: n.created_at || null,
    }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (Date.parse(b.created_at || 0) || 0) - (Date.parse(a.created_at || 0) || 0));
}

/** A proposal correcting one of the user's notes: `{id, text}` of that note, or null (both or neither). */
function replacedNote(d) {
  const text = typeof d.replaces_text === "string" ? d.replaces_text.trim() : "";
  return isUuid(d.replaces_id) && text ? { id: d.replaces_id, text } : null;
}

/**
 * A `memory` card → what it shows. The card's own `state` (saved by the
 * harness) is overridden by the user's decision kept in card state:
 * undone / accepted / dismissed. An accepted correction (`replaced`) changed
 * the user's own note, so it has no Undo: deleting it would lose that note.
 */
export function memoryCardView(card) {
  const d = card?.data || {};
  const decided = card?.state;
  const replaces = d.state === "proposed" ? replacedNote(d) : null;
  const base = { text: typeof d.text === "string" ? d.text : "", kind: cleanKind(d.kind), noteId: d.note_id || null, proposalId: d.proposal_id || null, replaces };
  if (d.state === "saved") {
    if (decided === "undone") return { ...base, view: "undone" };
    return { ...base, view: "saved" };
  }
  if (d.state === "proposed") {
    if (decided === "accepted") {
      const entry = card?.state_entry || {};
      return { ...base, view: "saved", noteId: entry.replaced === true ? null : entry.note_id || null, replaced: entry.replaced === true };
    }
    if (decided === "dismissed") return { ...base, view: "dismissed" };
    return { ...base, view: "proposed" };
  }
  return { ...base, view: "hidden" };
}
