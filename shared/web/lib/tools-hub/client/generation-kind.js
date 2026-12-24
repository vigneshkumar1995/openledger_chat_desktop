/**
 * The leave warning's wording for a tool engine (lib/generation/active-generations.js):
 * image engines say "image", video says "video", everything else (text,
 * audio, documents, agent runs) uses the text wording.
 */
const IMAGE_ENGINES = new Set(["image-gen", "image-edit", "image-op"]);

export function toolGenerationKind(engine) {
  if (IMAGE_ENGINES.has(engine)) return "image";
  if (engine === "video") return "video";
  return "text";
}
