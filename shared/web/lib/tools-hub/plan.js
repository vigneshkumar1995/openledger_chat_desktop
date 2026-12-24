/**
 * Which AI Tools hub tools stay on the Pro plan. Client + server safe.
 * The tool-pages catalog is server-only, so the presets it puts on Pro (their own
 * `plan`, or a pinned model whose `min_plan` is pro) are listed here;
 * lib/tools-hub/__tests__/plan.test.js fails when the two disagree.
 * `config.ladder` is server-only too, so publicTool() carries the server's answer as `pro`.
 */

const PRO_PRESETS = new Set([
  "ai-research-assistant",
  "ai-music-generator",
  "ai-podcast-generator",
  "ai-video-generator",
  "image-to-video-ai",
  "ai-market-research-tool",
  "nano-banana-pro",
  "seedance-2-5",
]);

export function toolNeedsPro(entry) {
  if (typeof entry?.pro === "boolean") return entry.pro;
  const config = entry?.config ?? {};
  return (
    entry?.family === "uncensored" ||
    (typeof config.ladder === "string" && config.ladder.startsWith("web.deep")) ||
    PRO_PRESETS.has(config.preset)
  );
}
