/**
 * Custom assistants (M7, plan §3.7): the ability list, the 6 built-in
 * starters (assistants.json), validation for the editor and Studio, and
 * the `assistant` block a run carries.
 *
 * A built-in starter is a template: "Use" copies it into the user's own
 * list (POST /agentic/assistants). When that copy can't be made, the run
 * may still name the starter by its `builtin_*` id, and the BFF resolves
 * it from this same catalog — never from anything the browser sends.
 */

import catalog from "./assistants.json";
import { UUID_RE } from "./ids";
import { tx } from "@/lib/i18n/translate";

export const ABILITIES = catalog.abilities;
export const ABILITY_IDS = ABILITIES.map((a) => a.id);
/** What a new assistant starts with: every ability except opt-in ones (Google). */
export const DEFAULT_ABILITY_IDS = ABILITIES.filter((a) => !a.opt_in).map((a) => a.id);
export const BUILTIN_ASSISTANTS = catalog.builtins;

export const ASSISTANT_LIMITS = { name: 60, description: 200, instructions: 6000, starters: 4, starter: 200, emoji: 8 };

export const isBuiltinAssistantId = (id) => typeof id === "string" && BUILTIN_ASSISTANTS.some((b) => b.id === id);
export const isAssistantId = (id) => (typeof id === "string" && UUID_RE.test(id)) || isBuiltinAssistantId(id);
export const builtinById = (id) => BUILTIN_ASSISTANTS.find((b) => b.id === id) || null;

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Abilities reduced to known ids, in catalog order, without duplicates. */
export function cleanAbilities(list) {
  const set = new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
  return ABILITY_IDS.filter((id) => set.has(id));
}

/**
 * An editor draft → the Studio create/patch body, or `{error}`.
 * Starters: ≤ 4 non-empty lines, each ≤ 200 chars.
 */
export function assistantPayload(draft) {
  const name = str(draft?.name, ASSISTANT_LIMITS.name + 1);
  if (!name) return { error: tx("agents:lib.assistants.errors.name", "Give your assistant a name.") };
  if (name.length > ASSISTANT_LIMITS.name) return { error: tx("agents:lib.assistants.errors.nameLong", "Names can be up to {{max}} characters.", { max: ASSISTANT_LIMITS.name }) };
  const instructions = typeof draft?.instructions === "string" ? draft.instructions.trim() : "";
  if (instructions.length > ASSISTANT_LIMITS.instructions) return { error: tx("agents:lib.assistants.errors.instructionsLong", "Instructions can be up to {{max}} characters.", { max: ASSISTANT_LIMITS.instructions }) };
  const description = typeof draft?.description === "string" ? draft.description.trim() : "";
  if (description.length > ASSISTANT_LIMITS.description) return { error: tx("agents:lib.assistants.errors.descriptionLong", "Descriptions can be up to {{max}} characters.", { max: ASSISTANT_LIMITS.description }) };
  const starters = (Array.isArray(draft?.starters) ? draft.starters : [])
    .map((s) => str(s, ASSISTANT_LIMITS.starter))
    .filter(Boolean);
  if (starters.length > ASSISTANT_LIMITS.starters) return { error: tx("agents:lib.assistants.errors.startersMany", "Up to {{max}} starter prompts.", { max: ASSISTANT_LIMITS.starters }) };
  const abilities = cleanAbilities(draft?.abilities);
  return {
    value: {
      name,
      emoji: str(draft?.emoji, ASSISTANT_LIMITS.emoji) || "🤖",
      description,
      instructions,
      starters,
      abilities,
      deep: Boolean(draft?.deep),
      memory: draft?.memory !== false,
    },
  };
}

/** A starter (or any assistant) as an editable draft. */
export function draftFrom(a) {
  return {
    name: a?.name || "",
    emoji: a?.emoji || "🤖",
    description: a?.description || "",
    instructions: a?.instructions || "",
    starters: Array.isArray(a?.starters) ? a.starters.slice(0, ASSISTANT_LIMITS.starters) : [],
    abilities: cleanAbilities(a?.abilities ?? DEFAULT_ABILITY_IDS),
    deep: Boolean(a?.deep),
    memory: a?.memory !== false,
  };
}

export const emptyDraft = () => draftFrom({ abilities: DEFAULT_ABILITY_IDS });

/**
 * Studio row or built-in → the run's `assistant` block (plan §3.7):
 * `{id, name, instructions, abilities[], memory}`. null when unusable.
 */
export function assistantForRun(row) {
  if (!row || typeof row !== "object" || row.deleted_at) return null;
  const id = typeof row.id === "string" ? row.id : null;
  if (!id) return null;
  return {
    id,
    name: str(row.name, ASSISTANT_LIMITS.name) || "Assistant",
    instructions: typeof row.instructions === "string" ? row.instructions.slice(0, ASSISTANT_LIMITS.instructions) : "",
    abilities: cleanAbilities(row.abilities),
    memory: row.memory !== false,
  };
}

/** What the chat header shows: never instructions. */
export const assistantBadge = (a) => (a ? { id: a.id, name: a.name || tx("agents:lib.assistants.defaultName", "Assistant"), emoji: a.emoji || "🤖" } : null);

/** The user's assistants first, then the starters they have not copied (matched by name). */
export function galleryList(mine = [], builtins = BUILTIN_ASSISTANTS) {
  const names = new Set((mine || []).map((a) => String(a.name || "").toLowerCase()));
  return {
    mine: mine || [],
    starters: builtins.filter((b) => !names.has(b.name.toLowerCase())),
  };
}
