/**
 * "Continue in chat" for a finished tool result: the result is parked with
 * the Agentic Chat hand-off (lib/agentic-v2/tool-handoff.js) and the chat
 * opens with it in the message box, a picture or recording attached, and
 * nothing sent until the person presses Send (`autoSend: false`). The chat
 * takes a hand-off only for a live preset page, so every result goes through
 * the general-purpose "ai-chat" preset. Nothing from the result is put in the URL.
 */

import { MAX_HANDOFF_FILE_BYTES, presetChatHref, putToolHandoff } from "@/lib/agentic-v2/tool-handoff";
import { extensionFor } from "./mime";

export const CONTINUE_PRESET = "ai-chat";

const KIND_WORD = Object.freeze({ image: "picture", video: "video", audio: "recording" });

const nonEmpty = (texts) => texts.map((t) => t.trim()).filter(Boolean);

function joinedText(texts) {
  const parts = nonEmpty(texts);
  if (parts.length < 2) return parts[0] ?? "";
  return parts.map((t, i) => `Version ${i + 1}:\n${t}`).join("\n\n");
}

function firstMedia(run, slug) {
  const media = run.media ?? (run.images[0] ? { ...run.images[0], kind: "image" } : run.audios[0] ? { ...run.audios[0], kind: "audio" } : null);
  if (!media) return null;
  const name = `${slug}.${extensionFor(media.mime, media.kind === "image" ? "png" : "bin")}`;
  return { url: media.url, mime: media.mime, kind: media.kind, name, ...(media.asset_id ? { asset_id: media.asset_id } : {}) };
}

/** What to carry into the chat for a finished run: {text, media, allAssetIds?} or null when there is nothing. */
export function continuePayload(run, tool, submitted) {
  const media = firstMedia(run, tool.slug);
  const text = joinedText(run.texts);
  if (!media && !text) return null;
  const imageCount = run.images.length;
  const intro = media
    ? `Here ${imageCount > 1 ? "are the pictures" : `is the ${KIND_WORD[media.kind] ?? "file"}`} I made with ${tool.name}.`
    : `Here is what I made with ${tool.name}:`;
  const inputId = tool.inputs.find((field) => field.type === "textarea" || field.type === "text")?.id;
  const brief = tool.family === "uncensored" && inputId && typeof submitted?.[inputId] === "string" ? submitted[inputId].trim() : "";
  const context = brief ? `My original request was:\n${brief}\n\n` : "";
  const allIds = run.images.map((img) => img.asset_id).filter(Boolean);
  const allAssetIds = allIds.length === run.images.length && run.images.length > 1 ? allIds : null;
  return { text: text ? `${context}${intro}\n\n${text}\n\n` : `${context}${intro}\n\n`, media, ...(allAssetIds ? { allAssetIds } : {}) };
}

/**
 * Where the file's bytes can be read from this page. A recording or video kept on R2
 * (it carries `asset_id`) is read through /api/tools/assets/<id>: the asset link
 * redirects to R2, which sends no CORS headers, so it cannot be fetched directly.
 */
const bytesUrl = (media) => (media.asset_id ? `/api/tools/assets/${encodeURIComponent(media.asset_id)}` : media.url);

async function fetchAsFile(media, doFetch) {
  try {
    const res = await doFetch(bytesUrl(media), { credentials: "include" });
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_HANDOFF_FILE_BYTES) return null;
    return new File([bytes], media.name, { type: media.mime || res.headers.get("content-type") || "" });
  } catch {
    return null;
  }
}

/**
 * Parks the payload and opens the chat.
 * Pictures already on R2 (they have `asset_id`) are passed by reference, no re-upload.
 * Multiple images are passed as `assetIds`; a single image uses `assetId`.
 * A recording or video goes as a file (the chat's file uploads take audio/video).
 * @returns {Promise<{ok:boolean, attached:boolean}>} ok false when the browser blocked storage
 */
export async function continueInChat(payload, { fetch: doFetch, navigate, put = putToolHandoff }) {
  const { media, allAssetIds } = payload;

  if (allAssetIds?.length > 1) {
    const kept = await put({ slug: CONTINUE_PRESET, text: payload.text, assetIds: allAssetIds, signedOut: false, owner: null, autoSend: false });
    if (!kept) return { ok: false, attached: false };
    navigate(presetChatHref(CONTINUE_PRESET));
    return { ok: true, attached: true };
  }

  if (media?.asset_id && media.kind === "image") {
    const kept = await put({ slug: CONTINUE_PRESET, text: payload.text, assetId: media.asset_id, signedOut: false, owner: null, autoSend: false });
    if (!kept) return { ok: false, attached: false };
    navigate(presetChatHref(CONTINUE_PRESET));
    return { ok: true, attached: true };
  }

  const file = media ? await fetchAsFile(media, doFetch) : null;
  const handoff = { slug: CONTINUE_PRESET, text: payload.text, file, signedOut: false, owner: null, autoSend: false };
  const withFile = await put(handoff);
  const kept = withFile || (file ? await put({ ...handoff, file: null }) : false);
  if (!kept) return { ok: false, attached: false };
  navigate(presetChatHref(CONTINUE_PRESET));
  return { ok: true, attached: Boolean(file) && withFile };
}
