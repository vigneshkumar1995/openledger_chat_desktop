/**
 * Creative templates (plan §1 G5, §3.4). The catalog in templates.json is
 * the source of truth; the harness keeps a copy with the same ids and folds
 * the template's guidance into its prompt when a run carries `template_id`.
 * Client + server safe.
 */

import catalog from "./templates.json";

export const TEMPLATE_GROUPS = catalog.groups;
export const TEMPLATES = catalog.templates;
const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));

export const templateById = (id) => (typeof id === "string" ? BY_ID.get(id) || null : null);

/** A run's `template_id`, kept only when it names a template in the catalog. */
export const cleanTemplateId = (id) => (templateById(id) ? id : null);

/**
 * Templates in a group (all groups when none), filtered by a search over
 * title and prompt. `templates`: the list to search — the reader's
 * translated copy (catalog-text.js) on screen.
 */
export function searchTemplates(query = "", group = null, templates = TEMPLATES) {
  const q = String(query || "").trim().toLowerCase();
  return templates.filter((t) => (!group || t.group === group) && (!q || t.title.toLowerCase().includes(q) || t.prompt.toLowerCase().includes(q)));
}
