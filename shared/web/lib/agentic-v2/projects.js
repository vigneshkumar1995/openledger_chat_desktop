/**
 * Project spaces (M5, plan §3.5): validation for the editor, the `project`
 * block a run carries, and how the project's files join a run's files.
 */

import { UUID_RE } from "./ids";
import { tx } from "@/lib/i18n/translate";

export const PROJECT_LIMITS = { name: 80, instructions: 4000, emoji: 8, files: 10 };

export const isProjectId = (id) => typeof id === "string" && UUID_RE.test(id);

/** Editor draft → Studio body, or `{error}`. */
export function projectPayload(draft) {
  const name = typeof draft?.name === "string" ? draft.name.trim() : "";
  if (!name) return { error: tx("agents:lib.projects.errors.name", "Give your project a name.") };
  if (name.length > PROJECT_LIMITS.name) return { error: tx("agents:lib.projects.errors.nameLong", "Names can be up to {{max}} characters.", { max: PROJECT_LIMITS.name }) };
  const instructions = typeof draft?.instructions === "string" ? draft.instructions.trim() : "";
  if (instructions.length > PROJECT_LIMITS.instructions) return { error: tx("agents:lib.projects.errors.instructionsLong", "Instructions can be up to {{max}} characters.", { max: PROJECT_LIMITS.instructions }) };
  const emoji = typeof draft?.emoji === "string" && draft.emoji.trim() ? draft.emoji.trim().slice(0, PROJECT_LIMITS.emoji) : "📁";
  return { value: { name, emoji, instructions } };
}

/** Studio row → `{id, name, instructions}` for the harness, or null. */
export function projectForRun(row) {
  if (!row || typeof row !== "object" || row.deleted_at || !isProjectId(row.id)) return null;
  return {
    id: row.id,
    name: String(row.name || "Project").slice(0, PROJECT_LIMITS.name),
    instructions: typeof row.instructions === "string" ? row.instructions.slice(0, PROJECT_LIMITS.instructions) : "",
  };
}

/**
 * The run's file ids plus the project's ready files, newest first, ≤ 10
 * in all; an uncensored-lane project file never joins a standard run.
 */
export function projectFileIds(fileIds, projectFiles, lane, max = PROJECT_LIMITS.files) {
  const own = (Array.isArray(fileIds) ? fileIds : []).filter((x) => typeof x === "string");
  const extra = (Array.isArray(projectFiles) ? projectFiles : [])
    .filter((f) => f && UUID_RE.test(f.id || "") && f.status === "ready")
    .filter((f) => !(lane === "standard" && f.lane === "uncensored"))
    .sort((a, b) => (Date.parse(b.created_at || 0) || 0) - (Date.parse(a.created_at || 0) || 0))
    .map((f) => f.id);
  return [...new Set([...own, ...extra])].slice(0, max);
}
