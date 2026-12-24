/** Desktop: only the two link helpers of the web module; the rest is search metadata. */
import { TOOLS_HUB_PATH, UNCENSORED_HUB_PATH } from "@/lib/tools-hub/contract";

export const familyAnchor = (familyId) => `family-${familyId}`;
export const familyPath = (familyId) => (familyId === "uncensored" ? UNCENSORED_HUB_PATH : `${TOOLS_HUB_PATH}#${familyAnchor(familyId)}`);
