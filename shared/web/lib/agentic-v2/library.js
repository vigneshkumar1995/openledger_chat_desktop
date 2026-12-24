/**
 * The asset library (M6, plan §3.6): filters → Studio query, how an asset
 * is shown, and "Use in chat".
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const LIBRARY_KINDS = [
  lazyText({ id: "", label: msg("agents:lib.library.kinds.all", "All") }),
  lazyText({ id: "image", label: msg("agents:lib.library.kinds.image", "Images") }),
  lazyText({ id: "video", label: msg("agents:lib.library.kinds.video", "Videos") }),
  // No library-specific key for audio yet: reuses the files "Audio" label.
  lazyText({ id: "audio", label: msg("agents:lib.files.kind.audio", "Audio") }),
  lazyText({ id: "document", label: msg("agents:lib.library.kinds.document", "Documents") }),
  lazyText({ id: "file", label: msg("agents:lib.library.kinds.file", "Files") }),
];
export const LIBRARY_SOURCES = [
  lazyText({ id: "", label: msg("agents:lib.library.sources.any", "Any source") }),
  lazyText({ id: "generated", label: msg("agents:lib.library.sources.generated", "Made here") }),
  lazyText({ id: "upload", label: msg("agents:lib.library.sources.upload", "Uploaded") }),
];

const KIND_IDS = new Set(["image", "video", "audio", "document", "file"]);
const SOURCE_IDS = new Set(["generated", "upload"]);
const ID_RE = /^[0-9a-f-]{36}$/i;

/** UI filters → query params Studio accepts (empty ones dropped). Unfiltered assets only when Mature content is on. */
export function libraryParams({ kind, source, threadId, projectId, q, cursor, limit = 60, includeUncensored = false } = {}) {
  const p = {};
  if (includeUncensored === true) p.include_uncensored = 1;
  if (KIND_IDS.has(kind)) p.kind = kind;
  if (SOURCE_IDS.has(source)) p.source = source;
  if (typeof threadId === "string" && ID_RE.test(threadId)) p.thread_id = threadId;
  if (typeof projectId === "string" && ID_RE.test(projectId)) p.project_id = projectId;
  const query = typeof q === "string" ? q.trim().slice(0, 200) : "";
  if (query) p.q = query;
  if (cursor) p.cursor = cursor;
  p.limit = Math.max(1, Math.min(60, Number(limit) || 60));
  return p;
}

export const isUnfilteredAsset = (a) => a?.lane === "uncensored";

export const assetSrc = (id) => `/api/agentic/v2/assets/${encodeURIComponent(id)}`;

export function assetTitle(a) {
  const t = (typeof a?.title === "string" && a.title.trim()) || (typeof a?.prompt === "string" && a.prompt.trim()) || "";
  if (t) return t.length > 80 ? `${t.slice(0, 79)}…` : t;
  if (a?.kind === "image") return tx("agents:lib.library.kind.image", "Image");
  if (a?.kind === "video") return tx("agents:lib.library.kind.video", "Video");
  if (a?.kind === "audio") return tx("agents:lib.files.kind.audio", "Audio");
  if (a?.kind === "document") return tx("agents:lib.library.kind.document", "Document");
  if (a?.kind === "file") return tx("agents:lib.library.kind.file", "File");
  return tx("agents:lib.library.kind.item", "Item");
}

export function formatBytes(n) {
  const b = Number(n);
  if (!Number.isFinite(b) || b <= 0) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

/** Only pictures can be tagged into a chat (@img). */
export const canUseInChat = (a) => a?.kind === "image" && ID_RE.test(a?.id || "");
export const chatWithAssetHref = (a) => `${AGENTIC_CHAT_PATH}?asset=${encodeURIComponent(a.id)}`;
