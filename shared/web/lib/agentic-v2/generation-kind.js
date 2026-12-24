/**
 * What an Agentic Chat run is producing, for the leave warning
 * (lib/generation/active-generations.js). Read from the live runs' tool
 * calls: a picture tool means "image", a video tool "video", anything
 * else is written text. The most media-heavy kind wins, so a run that
 * searched the web and is now drawing a picture says "image".
 */

import { RUN_STATUS } from "./reducer";

const IMAGE_TOOLS = new Set(["generate_image", "edit_image", "photo_edit"]);
const isVideoTool = (name) => typeof name === "string" && name.includes("video") && name !== "video_transcript";

/** @param {{ runs?: Record<string, {status?: string, tools?: Record<string, {tool?: string}>}> }} state */
export function agenticGenerationKind(state) {
  let kind = "text";
  for (const run of Object.values(state?.runs || {})) {
    if (!run || run.status !== RUN_STATUS.running) continue;
    for (const call of Object.values(run.tools || {})) {
      if (isVideoTool(call?.tool)) return "video";
      if (IMAGE_TOOLS.has(call?.tool)) kind = "image";
    }
  }
  return kind;
}
