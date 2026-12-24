/**
 * Share links and chat export (M4, plan §3.4).
 *   - Only synced, standard-lane chats can be shared.
 *   - The public snapshot is cleaned again here before rendering: only
 *     roles, text, a short list of card kinds and http(s) signed URLs
 *     pass, so no account data can reach the page even if Studio sent it.
 */

import { stripInternalNotes } from "./reducer";
import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const EXPORT_FORMATS = [
  { id: "md", label: "Markdown" },
  { id: "pdf", label: "PDF" },
  lazyText({ id: "docx", label: msg("agents:lib.share.format.word", "Word") }),
];

export const SHARE_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
export const isShareId = (id) => typeof id === "string" && SHARE_ID_RE.test(id);

/** {ok} or {ok:false, reason} — the dialog's wording. */
export function shareability({ mode, lane, threadId } = {}) {
  if (mode !== "synced") return { ok: false, reason: mode === "device" ? tx("agents:lib.share.deviceOnly", "This chat is only on this device, so it can't be shared.") : tx("agents:lib.share.temporary", "Temporary chats can't be shared.") };
  if (!threadId) return { ok: false, reason: tx("agents:lib.share.empty", "Send a message first, then share the chat.") };
  if (lane === "uncensored") return { ok: false, reason: tx("agents:lib.friendlyError.code.uncensoredNotShareable", "Private chats can't be shared.") };
  return { ok: true };
}

export function shareUrl(origin, share) {
  const path = typeof share?.url_path === "string" && share.url_path.startsWith("/share/a/") ? share.url_path : `/share/a/${encodeURIComponent(share?.share_id || "")}`;
  return `${String(origin || "").replace(/\/+$/, "")}${path}`;
}

const PUBLIC_CARD_KINDS = new Set(["image", "sources", "document", "slides", "itinerary", "post", "quiz"]);
const httpUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u)) || (typeof u === "string" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u));

function publicCard(card, assets) {
  if (!card || !PUBLIC_CARD_KINDS.has(card.kind)) return null;
  const d = card.data || {};
  if (card.kind === "image") {
    const ids = [d.asset_id, ...(Array.isArray(d.images) ? d.images.map((i) => i?.asset_id) : [])].filter((x) => typeof x === "string");
    const urls = ids.map((id) => assets[id]).filter(Boolean);
    return urls.length ? { kind: "image", id: String(card.id || ""), urls, alt: typeof d.prompt === "string" ? d.prompt.slice(0, 300) : "Generated image" } : null;
  }
  if (card.kind === "sources") {
    const items = (Array.isArray(d.items) ? d.items : Array.isArray(d.sources) ? d.sources : [])
      .filter((s) => httpUrl(s?.url))
      .slice(0, 20)
      .map((s) => ({ url: s.url, title: typeof s.title === "string" ? s.title.slice(0, 200) : s.url }));
    return items.length ? { kind: "sources", id: String(card.id || ""), items } : null;
  }
  // document-like cards: title and outline only, never files or spec
  const title = typeof d.title === "string" ? d.title.slice(0, 200) : null;
  const outline = (Array.isArray(d.outline) ? d.outline : [])
    .map((o) => (typeof o === "string" ? o : o?.text))
    .filter((x) => typeof x === "string")
    .slice(0, 20)
    .map((x) => x.slice(0, 200));
  return title ? { kind: card.kind, id: String(card.id || ""), title, outline } : null;
}

/** Studio's public snapshot → exactly what the page may show, or null. */
export function publicShare(raw) {
  const body = raw?.share ?? raw?.data ?? raw;
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) return null;
  const assets = {};
  for (const [id, url] of Object.entries(body.assets && typeof body.assets === "object" ? body.assets : {})) {
    if (typeof id === "string" && httpUrl(url)) assets[id] = url;
  }
  return {
    title: typeof body.title === "string" && body.title.trim() ? body.title.slice(0, 200) : "Shared chat",
    created_at: typeof body.created_at === "string" ? body.created_at : null,
    messages: body.messages
      .filter((m) => m && (m.role === "user" || m.role === "assistant"))
      .slice(0, 500)
      .map((m) => ({
        role: m.role,
        /* ⚠️ The same display guard the live thread applies (tool names →
           words, credentials → "[hidden]", internal notes dropped): a
           public page is the LAST place a leaked key should render. */
        text: typeof m.text === "string" ? (m.role === "assistant" ? stripInternalNotes(m.text.slice(0, 100_000)) : m.text.slice(0, 100_000)) : "",
        cards: (Array.isArray(m.cards) ? m.cards : []).map((c) => publicCard(c, assets)).filter(Boolean),
      })),
  };
}

/** A chat export response → the downloadable files (http(s) only). */
export function exportFiles(res) {
  const files = Array.isArray(res?.files) ? res.files : Array.isArray(res?.document?.files) ? res.document.files : [];
  return files.filter((f) => httpUrl(f?.url)).map((f) => ({ format: String(f.format || ""), url: f.url, bytes: f.bytes ?? null }));
}
