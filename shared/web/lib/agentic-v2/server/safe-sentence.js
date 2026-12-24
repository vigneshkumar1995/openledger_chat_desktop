/**
 * The one "is this upstream sentence fit to show?" check — SERVER-ONLY.
 * A leaf module (only display-guard below it) so http.js can use it
 * without an import cycle; studio-errors.js re-exports it.
 */

import { guardText } from "@/lib/agentic-v2/display-guard";

/**
 * An upstream message fit to show as is: one plain sentence — no ids,
 * codes, snake_case or hyphenated identifiers (model names), no markup,
 * no "studio 503" — and nothing display-guard would redact. Else null.
 * @param {unknown} s
 * @returns {string|null}
 */
export function safeSentence(s) {
  if (typeof s !== "string") return null;
  const t = s.trim();
  if (!t || t.length > 240) return null;
  if (/[{}[\]<>]|\b[a-z]+_[a-z_]+\b|[0-9a-f]{8}-[0-9a-f]{4}|\b[a-z0-9]+-[a-z0-9.]+-[a-z0-9.-]+\b/i.test(t)) return null;
  if (/^studio \d+$/i.test(t)) return null;
  return guardText(t);
}
