/**
 * Image card photo actions (plan §3.4, G3/G4). Each is an ordinary tagged
 * message ("@img3 remove the background") sent through the normal send
 * path, so it runs through the agent and stays in the chat's history —
 * never a hidden call. The agent maps the request to its photo-edit tool.
 * Client + server safe.
 */

import { styleById } from "./photo-styles";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

/* `label` is shown (translated on read); `text` is the message sent to the
   agent and stays English (it is parsed, and saved in the chat). */

export const PHOTO_ACTIONS = [
  lazyText({ id: "remove_background", label: msg("agents:lib.photoActions.removeBackground", "Remove background"), text: (l) => `@${l} remove the background` }),
  lazyText({ id: "replace_background", label: msg("agents:lib.photoActions.replaceBackground", "Replace background…"), needsPrompt: true, text: (l, prompt) => `@${l} replace the background with ${prompt}` }),
  lazyText({ id: "restore", label: msg("agents:lib.photoActions.restore", "Restore"), text: (l) => `@${l} restore this photo: fix scratches, fading and damage` }),
  lazyText({ id: "enhance", label: msg("agents:lib.photoActions.enhance", "Enhance"), text: (l) => `@${l} enhance this photo: sharpen it and improve the light and colour` }),
  lazyText({ id: "colorize", label: msg("agents:lib.photoActions.colorize", "Colorize"), text: (l) => `@${l} colorize this black and white photo` }),
  lazyText({ id: "upscale", label: msg("agents:lib.photoActions.upscale", "Upscale"), text: (l) => `@${l} upscale this photo to a higher resolution` }),
];

/** The message for one action, or null when it can't be sent (no label, empty prompt). */
export function photoActionText(actionId, label, prompt) {
  const a = PHOTO_ACTIONS.find((x) => x.id === actionId);
  if (!a || !/^[a-z0-9_-]{1,24}$/.test(String(label || ""))) return null;
  if (a.needsPrompt) {
    const p = String(prompt || "").trim().replace(/\s+/g, " ").slice(0, 500);
    if (!p) return null;
    return a.text(label, p);
  }
  return a.text(label);
}

/** What an edited image card says it is (`data.operation` from photo_edit). */
export const OPERATION_LABEL = lazyText({
  remove_background: msg("agents:lib.photoActions.operation.removeBackground", "Background removed"),
  replace_background: msg("agents:lib.photoActions.operation.replaceBackground", "New background"),
  restore: msg("agents:lib.photoActions.operation.restore", "Restored"),
  enhance: msg("agents:lib.photoActions.operation.enhance", "Enhanced"),
  colorize: msg("agents:lib.photoActions.operation.colorize", "Colorized"),
  upscale: msg("agents:lib.photoActions.operation.upscale", "Upscaled"),
  restyle: msg("agents:lib.photoActions.operation.restyle", "Restyled"),
});

/**
 * The badge on an edited image card: a restyle names its style
 * ("Restyled: Watercolour", from `data.style`); other edits use
 * OPERATION_LABEL; null when nothing was done.
 */
export function operationLabel(data = {}) {
  const style = typeof data?.style === "string" ? styleById(data.style) : null;
  if (style) return tx("agents:lib.photoActions.restyledAs", "Restyled: {{style}}", { style: style.title });
  if (data?.style && (data.operation === "restyle" || !data.operation)) return OPERATION_LABEL.restyle;
  return (Object.hasOwn(OPERATION_LABEL, data?.operation) && OPERATION_LABEL[data.operation]) || null;
}
