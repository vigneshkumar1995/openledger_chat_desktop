/**
 * Workspace controls that are not catalog fields. They use field shapes so
 * the same renderer and validation apply, and are sent in `inputs` under
 * these ids: aspect, count, duration, consent.
 */

import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";

const ASPECT_LABELS = Object.freeze({
  "1:1": msg("tools:controls.aspect.square", "Square"),
  "16:9": msg("tools:controls.aspect.wide", "Wide"),
  "9:16": msg("tools:controls.aspect.tall", "Tall"),
});

export const aspectControl = (aspects, t = tx) =>
  aspects?.length > 1
    ? { id: "aspect", type: "segmented", label: t("tools:controls.aspect.label", "Shape"), required: true, options: aspects.map((a) => ({ value: a, label: ASPECT_LABELS[a] ? tm(t, ASPECT_LABELS[a]) : a })) }
    : null;

export const countControl = (max, t = tx) =>
  max > 1 ? { id: "count", type: "segmented", label: t("tools:controls.count.label", "How many"), required: true, numeric: true, options: Array.from({ length: max }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })) } : null;

export const durationControl = (durations, t = tx) =>
  durations?.length > 1
    ? { id: "duration", type: "segmented", label: t("tools:controls.duration.label", "Length"), required: true, numeric: true, options: durations.map((d) => ({ value: String(d), label: t("tools:controls.duration.option", "{{n}} sec", { n: d }) })) }
    : null;

export const consentControl = (needed, t = tx) =>
  needed ? { id: "consent", type: "toggle", variant: "checkbox", label: t("tools:controls.consent", "This is my own photo, or I have permission"), required: true, default: false } : null;

/** The tool's inputs followed by the controls it needs, skipping any id the catalog already uses. */
export function withControls(inputs, controls) {
  const taken = new Set(inputs.map((f) => f.id));
  return [...inputs, ...controls.filter((c) => c && !taken.has(c.id))];
}
