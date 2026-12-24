import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import { EXTRACT_MODEL } from "./constants";

/** The memory helpers' model: EXTRACT_MODEL when offered, else a chat model that is never an uncensored one. */
export function memoryHelperModel(catalog) {
  const models = Array.isArray(catalog) ? catalog : [];
  if (models.some((m) => m?.id === EXTRACT_MODEL)) return EXTRACT_MODEL;
  return models.find((m) => m?.kind === "chat" && !isUnfilteredModel(m))?.id ?? null;
}

/** True when any of these answers came from an Unfiltered model: the catalogue's tag, else the id itself. */
export function answeredByUnfilteredModel(modelIds, catalog) {
  const byId = new Map((Array.isArray(catalog) ? catalog : []).filter((m) => typeof m?.id === "string").map((m) => [m.id, m]));
  return (Array.isArray(modelIds) ? modelIds : []).some((id) => typeof id === "string" && id && isUnfilteredModel(byId.get(id) ?? { id }));
}
