import { tx } from "@/lib/i18n/translate";
import { UUID_RE } from "./ids";
import { isHardRefusal } from "./lane";

export const SOUL_LIMITS = { name: 60, description: 200, instructions: 6000 };
export const SOULS_CATALOG_PATH = "/soul";
export const SOUL_ABILITIES = Object.freeze(["images"]);
export const SOUL_HOOK_ADDENDUM =
  "When a reply has energy, end with one short in-character question or a choice they can answer. Not every turn. Never after a photo-only beat, a goodbye, or a charged pause. Never a helpdesk FAQ. Always in your mouth.";

const SOUL_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SOUL_PREVIEW_PREFIX = "heyopen:soul-preview:";
const soulCache = new Map();

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strs = (v, cap) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, cap) : []);

export const isSoulId = (id) => typeof id === "string" && UUID_RE.test(id);
export const isSoulSlug = (slug) => typeof slug === "string" && slug.length <= 64 && SOUL_SLUG_RE.test(slug);

export function cleanSoulAbilities(list) {
  const set = new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []);
  return SOUL_ABILITIES.filter((id) => set.has(id));
}

export function withSoulHook(instructions) {
  const text = typeof instructions === "string" ? instructions.trim() : "";
  if (text.includes("When a reply has energy")) return text.slice(0, SOUL_LIMITS.instructions);
  const joined = text ? `${text} ${SOUL_HOOK_ADDENDUM}` : SOUL_HOOK_ADDENDUM;
  return joined.slice(0, SOUL_LIMITS.instructions);
}

export const SOUL_TRIAL_LIMIT = 3;
export const SOUL_TRIAL_NO_PICS =
  "This is a free preview. You cannot generate or send photos. If they ask for a picture, stay in character and tell them pictures need an upgrade, then keep talking.";
export const SOUL_LIVE_SLUGS = Object.freeze(
  new Set([
    "luna-ai-girlfriend",
    "noah-ai-boyfriend",
    "mia-childhood-friend",
    "emma-english-teacher",
    "jade-wilson-fitness-coach",
    "carlos-spanish-tutor",
  ]),
);
export const isLiveSoulSlug = (slug) => typeof slug === "string" && SOUL_LIVE_SLUGS.has(slug);
export function soulIsAvailable(soul) {
  if (!soul || typeof soul !== "object") return false;
  if (soul.available === true) return true;
  if (soul.available === false) return false;
  return isLiveSoulSlug(soul.slug);
}
/** BFF refusals that belong in the Soul thread, not a popup. */
export const SOUL_THREAD_UPGRADE = Object.freeze(["soul_trial_used", "soul_trial_no_images", "soul_locked", "soul_coming_soon"]);
export const isSoulThreadUpgrade = (code) => SOUL_THREAD_UPGRADE.includes(code);

function soulLlm(row) {
  const raw = row?.llm && typeof row.llm === "object" && !Array.isArray(row.llm) ? { ...row.llm } : {};
  if (raw.max_tokens == null && raw.max_output_tokens != null) raw.max_tokens = raw.max_output_tokens;
  delete raw.max_output_tokens;
  const temperature = raw.temperature == null || raw.temperature === "" ? NaN : Number(raw.temperature);
  const maxTokens = raw.max_tokens == null || raw.max_tokens === "" ? NaN : Number(raw.max_tokens);
  const llm = { ...raw };
  if (Number.isFinite(temperature)) llm.temperature = Math.min(2, Math.max(0, Math.round(temperature * 100) / 100));
  else delete llm.temperature;
  if (Number.isFinite(maxTokens) && maxTokens >= 64) llm.max_tokens = Math.min(2048, Math.max(64, Math.round(maxTokens)));
  else delete llm.max_tokens;
  return Object.keys(llm).length ? { llm } : {};
}

export function soulForRun(row) {
  if (!row || typeof row !== "object") return null;
  const id = typeof row.id === "string" ? row.id : null;
  if (!id) return null;
  const opening = typeof row.opening_message === "string" ? row.opening_message.trim() : "";
  return {
    id,
    name: str(row.name, SOUL_LIMITS.name) || tx("agents:lib.souls.defaultName", "Soul"),
    instructions: withSoulHook(typeof row.instructions === "string" ? row.instructions : ""),
    slug: typeof row.slug === "string" ? row.slug : "",
    abilities: cleanSoulAbilities(row.abilities),
    memory: row.memory !== false,
    trial: row.trial === true,
    available: soulIsAvailable(row),
    // The harness runs a Soul without memory writes (search_memory only); this is how it knows.
    soul: true,
    ...soulLlm(row),
    ...(opening ? { opening_message: opening.slice(0, 600) } : {}),
  };
}

export function withTrialNoPics(instructions) {
  const text = typeof instructions === "string" ? instructions.trim() : "";
  if (text.includes("This is a free preview")) return text.slice(0, SOUL_LIMITS.instructions);
  const joined = text ? `${text} ${SOUL_TRIAL_NO_PICS}` : SOUL_TRIAL_NO_PICS;
  return joined.slice(0, SOUL_LIMITS.instructions);
}

/**
 * Device/guest history the client sent: text-only, last 3 turns. Never tools or system.
 * A turn marked uncensored stays uncensored, so a standard run still leaves it out.
 * A refused assistant turn keeps its hard `refused_reason`, and a child-safety one is kept
 * even with no text, so the harness can quarantine it (S6-A).
 */
export function trialHistory(raw, limit = 6) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const m of raw) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const text = typeof m.text === "string" ? m.text.trim().slice(0, 4000) : "";
    const refused = m.role === "assistant" && isHardRefusal(m.refused_reason) ? { refused_reason: m.refused_reason } : {};
    if (!text && refused.refused_reason !== "child_safety") continue;
    out.push({ role: m.role, text, lane: m.lane === "uncensored" ? "uncensored" : "standard", ...refused });
  }
  return out.slice(-limit);
}

export function soulBannerUrl(imageUrl) {
  if (typeof imageUrl !== "string" || !imageUrl) return null;
  return imageUrl.replace(/(\.[a-z0-9]+)(\?.*)?$/i, "-banner$1$2");
}

export function soulCategoryTags(category) {
  return String(category || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function soulPrimaryCategory(category) {
  return soulCategoryTags(category)[0] || "";
}

export function soulForChatUi(soul) {
  if (!soul || typeof soul !== "object") return null;
  const id = typeof soul.id === "string" ? soul.id : null;
  if (!id) return null;
  const image_url = typeof soul.image_url === "string" ? soul.image_url : null;
  const banner = typeof soul.banner_url === "string" && soul.banner_url ? soul.banner_url : null;
  const givenCover = typeof soul.cover_url === "string" && soul.cover_url ? soul.cover_url : null;
  const cover = givenCover || banner || soulBannerUrl(image_url);
  return {
    id,
    slug: typeof soul.slug === "string" ? soul.slug : "",
    name: str(soul.name, SOUL_LIMITS.name) || tx("agents:lib.souls.defaultName", "Soul"),
    role: str(soul.role, 80),
    description: str(soul.description, SOUL_LIMITS.description),
    bio: str(soul.bio, 400) || str(soul.description, SOUL_LIMITS.description),
    image_url,
    banner_url: banner,
    cover_url: cover,
    starters: strs(soul.starters, 4),
    sample_chat: strs(soul.sample_chat, 6),
    traits: strs(soul.traits, 8),
    good_for: strs(soul.good_for, 8),
    opening_message: typeof soul.opening_message === "string" ? soul.opening_message.trim() : "",
    deep: Boolean(soul.deep),
    category: typeof soul.category === "string" ? soul.category : "",
    trial: soul.trial === true,
    available: soulIsAvailable(soul),
  };
}

export const soulThreadHref = (slugOrId, threadId) => {
  const path = `${SOULS_CATALOG_PATH}/${encodeURIComponent(slugOrId)}`;
  return threadId ? `${path}/${encodeURIComponent(threadId)}` : path;
};

export const soulChatHref = (slugOrId, starter) => {
  const path = soulThreadHref(slugOrId);
  const text = typeof starter === "string" ? starter.trim() : "";
  return text ? `${path}?starter=${encodeURIComponent(text.slice(0, 200))}` : path;
};

/** Newest soul threads that still match a catalog row, for Continue on /soul. */
export function recentSoulChats(threads, souls, limit = 6) {
  const byId = new Map((souls || []).filter((s) => s && s.id).map((s) => [s.id, s]));
  const out = [];
  for (const thread of threads || []) {
    if (!thread?.id || !thread.soul_id) continue;
    const soul = byId.get(thread.soul_id);
    if (!soul) continue;
    out.push({ thread, soul });
    if (out.length >= limit) break;
  }
  return out;
}

export const SOUL_CATEGORY_TINT = {
  Friends: ["#F8E9E2", "#9C4A2B"],
  Study: ["#F8EFD9", "#815A0B"],
  Work: ["#E6ECF8", "#3B558F"],
  Wellness: ["#E5F0E8", "#2C6A45"],
  "Travel & food": ["#E2F0F1", "#1F6670"],
  Fun: ["#FCEBDF", "#A5430F"],
  Create: ["#EBE8F8", "#4C3FA0"],
  Markets: ["#EDEFE2", "#55611C"],
};

export const soulTint = (category) => SOUL_CATEGORY_TINT[category] || ["#F4F3F1", "#57534e"];

/**
 * Client copy of the BFF paid-credits check. Server still enforces the run.
 * Plan-store `subscription` often has no credit fields (GET /subscriptions/me
 * is billing, not budget). The sidebar balance is `usage.remaining`.
 */
export function clientHasPaidCredits(subscription, usage) {
  if (subscription?.can_chat === false) return false;
  const fromSub = Number(subscription?.credits_remaining);
  if (Number.isFinite(fromSub)) return fromSub > 0;
  const fromUsage = Number(usage?.remaining);
  return Number.isFinite(fromUsage) && fromUsage > 0;
}

function putSoulCache(ui) {
  if (!ui) return;
  if (ui.id) soulCache.set(ui.id, ui);
  if (ui.slug) soulCache.set(ui.slug, ui);
}

export function cacheSouls(uis) {
  for (const ui of uis) putSoulCache(ui);
}

/** Portraits of up to `n` other Souls this tab has already loaded (the
    catalogue caches them), for the chat header's "All Souls" link. No fetch:
    empty on a direct visit, and the link shows its icon instead. */
export function cachedSoulFaces(except, n = 3) {
  const seen = new Set();
  const out = [];
  for (const ui of soulCache.values()) {
    if (out.length >= n) break;
    if (!ui?.image_url || seen.has(ui.id)) continue;
    seen.add(ui.id);
    if (except && (ui.id === except.id || (ui.slug && ui.slug === except.slug))) continue;
    out.push({ id: ui.id, name: ui.name, src: ui.image_url });
  }
  return out;
}

export function rememberSoulPreview(soul) {
  const ui = soulForChatUi(soul);
  if (!ui) return null;
  putSoulCache(ui);
  const key = ui.slug || ui.id;
  if (!key || typeof sessionStorage === "undefined") return ui;
  try {
    sessionStorage.setItem(`${SOUL_PREVIEW_PREFIX}${key}`, JSON.stringify(ui));
  } catch {
    /* quota */
  }
  return ui;
}

export function takeSoulPreview(key) {
  if (typeof key !== "string" || !key) return null;
  const hit = soulCache.get(key);
  if (hit) return hit;
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`${SOUL_PREVIEW_PREFIX}${key}`);
    const ui = raw ? soulForChatUi(JSON.parse(raw)) : null;
    if (ui) putSoulCache(ui);
    return ui;
  } catch {
    return null;
  }
}
