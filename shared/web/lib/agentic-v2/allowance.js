/**
 * Daily allowance notices (F27), pure. Shown before the user hits a limit:
 * a quiet hint at ≤ 20% left, a clear banner at 0 with the reset time.
 */

import { activeLanguage, tx } from "@/lib/i18n/translate";
import { intlLocale } from "@/lib/i18n/format";

const KINDS = ["chats", "images", "videos"];

/** "{{count}} images left today" — one plural sentence per kind. */
function leftText(key, left) {
  if (key === "chats") return tx("agents:lib.allowance.left.chats", { count: left, defaultValue_one: "{{count}} chat left today", defaultValue_other: "{{count}} chats left today" });
  if (key === "images") return tx("agents:lib.allowance.left.images", { count: left, defaultValue_one: "{{count}} image left today", defaultValue_other: "{{count}} images left today" });
  return tx("agents:lib.allowance.left.videos", { count: left, defaultValue_one: "{{count}} video left today", defaultValue_other: "{{count}} videos left today" });
}

/** A used-up kind's banner; `reset` is resetText()'s phrase or null. */
function usedUpText(key, reset) {
  if (key === "chats") {
    return reset
      ? tx("agents:lib.allowance.usedUp.chatsReset", "You've reached today's chat limit. It resets {{reset}}.", { reset })
      : tx("agents:lib.allowance.usedUp.chats", "You've reached today's chat limit.");
  }
  if (key === "images") {
    return reset
      ? tx("agents:lib.allowance.usedUp.imagesReset", "You've used all of today's images. More {{reset}}.", { reset })
      : tx("agents:lib.allowance.usedUp.images", "You've used all of today's images.");
  }
  return reset
    ? tx("agents:lib.allowance.usedUp.videosReset", "You've used all of today's videos. More {{reset}}.", { reset })
    : tx("agents:lib.allowance.usedUp.videos", "You've used all of today's videos.");
}

/** A kind's name inside "No chats or images left today". */
function kindWord(key) {
  if (key === "chats") return tx("agents:lib.allowance.kind.chats", "chats");
  if (key === "images") return tx("agents:lib.allowance.kind.images", "images");
  return tx("agents:lib.allowance.kind.videos", "videos");
}

export function remainingOf(c) {
  if (!c || typeof c.limit !== "number" || c.limit <= 0) return null;
  return Math.max(0, c.limit - (Number(c.used) || 0));
}

export function resetText(resetsAt, now = new Date()) {
  const t = resetsAt ? new Date(resetsAt) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const locale = intlLocale();
  const time = t.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const sameDay = t.toDateString() === now.toDateString();
  return sameDay
    ? tx("agents:lib.allowance.resetAt", "at {{time}}", { time })
    : tx("agents:lib.allowance.resetOn", "{{day}} at {{time}}", { day: t.toLocaleDateString(locale, { weekday: "long" }), time });
}

/**
 * @returns {{banners: Array<{kind, text}>, hints: Array<{kind, text, left}>}}
 */
export function allowanceNotices(a, now = new Date()) {
  const banners = [];
  const hints = [];
  if (!a) return { banners, hints };
  const reset = resetText(a.resets_at, now);
  for (const key of KINDS) {
    const c = a[key];
    const left = remainingOf(c);
    if (left === null) continue;
    if (left === 0) {
      banners.push({ kind: key, text: usedUpText(key, reset) });
    } else if (left <= c.limit * 0.2) {
      hints.push({ kind: key, left, text: leftText(key, left) });
    }
  }
  return { banners, hints };
}

/**
 * The banners as ONE sentence: a single used-up kind keeps its own wording;
 * several become "No chats or images left today. More Friday at 5:30."
 */
export function bannerLine(banners, a, now = new Date()) {
  if (!banners?.length) return null;
  if (banners.length === 1) return banners[0].text;
  const names = banners.map((b) => kindWord(b.kind));
  const list =
    activeLanguage() !== "en"
      ? new Intl.ListFormat(intlLocale(), { style: "long", type: "disjunction" }).format(names)
      : names.length === 2
        ? names.join(" or ")
        : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
  const reset = resetText(a?.resets_at, now);
  return reset
    ? tx("agents:lib.allowance.noneLeftReset", "No {{list}} left today. More {{reset}}.", { list, reset })
    : tx("agents:lib.allowance.noneLeft", "No {{list}} left today.", { list });
}
