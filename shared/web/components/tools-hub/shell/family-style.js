import { FAMILIES } from "@/lib/tools-hub/contract";

const BY_ID = new Map(FAMILIES.map((f) => [f.id, f]));

export const familyById = (id) => BY_ID.get(id) ?? null;

/** Inline custom properties that give an element (class `th-fam`) its family's hue. */
export function familyStyle(familyOrId) {
  const f = typeof familyOrId === "string" ? familyById(familyOrId) : familyOrId;
  return f ? { "--tint": f.tint, "--tone": f.tone, "--rgb": f.rgb } : undefined;
}
