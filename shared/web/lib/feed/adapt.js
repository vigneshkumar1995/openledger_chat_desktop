import { tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

/**
 * Feed API item -> view model.
 * ------------------------------------------------------------------
 * One place to absorb the API's shape so the components never touch raw
 * snake_case fields.
 *
 * WHAT THE API DOES NOT SEND (verified against the live endpoint):
 *
 *   prompt      no field  -> the "Prompt" popup has nothing to show
 *   title       no field  -> no generated title
 *   like_count  no field  -> and no like/unlike endpoint exists (404)
 *   user        only a numeric `user_id` — no username, no avatar
 *
 * Those card features are therefore NOT rendered. They are not faked:
 * showing an invented prompt or a like count that goes nowhere would be
 * worse than leaving them out. When the backend adds the fields, map them
 * here and switch the UI on — this function is the only place that needs
 * to know.
 */

/**
 * Where the playable/viewable URL comes from.
 *
 * `reference` is NOT reliably a URL: for uploaded items it is a storage
 * path ("feeds/image/212/….png"), which would resolve against our own
 * origin and 404. The absolute URL arrives as `media_url`, a plain
 * public CDN link — https://cdnopenchat.openledger.xyz/feeds/…
 *
 * NOT presigned, despite what this note used to claim. There is no
 * X-Amz-* query and no expiry (verified against the live feed), so these
 * URLs do not go stale after an hour and nothing needs to refresh them.
 *
 * Older seed rows have no `media_url` and an absolute `reference`, hence
 * the fallback. Items with neither are unrenderable and get dropped
 * rather than shown as broken tiles.
 */
function mediaUrl(raw) {
  const signed = typeof raw?.media_url === "string" ? raw.media_url.trim() : "";
  if (signed) return signed;
  const reference = typeof raw?.reference === "string" ? raw.reference.trim() : "";
  return /^https?:\/\//i.test(reference) ? reference : "";
}

/** A published item the grid can actually render. */
export function adaptFeedItem(raw) {
  const url = mediaUrl(raw);
  if (!raw || !url) return null;

  return {
    id: raw.id,
    // `media` is "image" | "video"; anything unexpected is treated as an
    // image rather than dropped, so a new type still renders something.
    kind: raw.media === "video" ? "video" : "image",
    url,
    createdAt: raw.created_at || null,
    conversationId: raw.conversation_id ?? null,
  };
}

/** Map + drop anything unrenderable (missing reference). */
export function adaptFeed(items) {
  return (items || []).map(adaptFeedItem).filter(Boolean);
}

/** "2h ago" / "3d ago" / "11 Aug 2026" — compact enough for a card. */
export function relativeTime(iso) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";

  const seconds = Math.round((Date.now() - then) / 1000);
  if (seconds < 60) return tx("explore:time.justNow", "just now");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return tx("explore:time.minutesAgo", { count: minutes, defaultValue_one: "{{count}}m ago", defaultValue_other: "{{count}}m ago" });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return tx("explore:time.hoursAgo", { count: hours, defaultValue_one: "{{count}}h ago", defaultValue_other: "{{count}}h ago" });
  const days = Math.round(hours / 24);
  if (days < 7) return tx("explore:time.daysAgo", { count: days, defaultValue_one: "{{count}}d ago", defaultValue_other: "{{count}}d ago" });

  return new Date(iso).toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
