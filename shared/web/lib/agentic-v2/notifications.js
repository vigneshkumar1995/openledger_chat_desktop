/**
 * The header bell (Phase 5 S3, plan §3.5) — pure helpers and the poller.
 * ------------------------------------------------------------------
 *   - the unread count is polled every 60 s, only while the tab is
 *     visible; hiding the tab stops the timer, showing it fetches at once
 *     and restarts it;
 *   - a new item (the count went up) may show a browser Notification, but
 *     only when the user already granted it. Permission is asked once, from
 *     a click in the popover — never on load.
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { isUuid } from "./scheduled";
import { tx } from "@/lib/i18n/translate";

export const POLL_MS = 60_000;
export const NOTIFY_ASKED_KEY = "agentic-v2:notify-asked";
export const NOTIFICATION_KINDS = ["reminder", "task_result", "task_failed"];

const clip = (s, n) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

/** Studio's notification → the fields the bell shows. */
export function shapeNotification(n) {
  if (!n || typeof n !== "object" || typeof n.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(n.id)) return null;
  return {
    id: n.id,
    kind: NOTIFICATION_KINDS.includes(n.kind) ? n.kind : "reminder",
    title: clip(n.title, 160) || "Reminder",
    body: clip(n.body, 600),
    task_id: isUuid(n.task_id) ? n.task_id : null,
    thread_id: isUuid(n.thread_id) ? n.thread_id : null,
    read_at: typeof n.read_at === "string" && n.read_at ? n.read_at : null,
    created_at: typeof n.created_at === "string" ? n.created_at : null,
  };
}

export const shapeNotifications = (list) => (Array.isArray(list) ? list.map(shapeNotification).filter(Boolean) : []);

export const unreadOf = (body) => {
  const n = Number(body?.unread);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};

/** Where clicking a notification goes: its chat, else the Scheduled panel. */
export function notificationHref(n) {
  if (n?.thread_id && isUuid(n.thread_id)) return `${AGENTIC_CHAT_PATH}/${n.thread_id}`;
  return `${AGENTIC_CHAT_PATH}/scheduled`;
}

/** "5 min ago", "3 h ago", "2 d ago". */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return tx("agents:lib.notifications.justNow", "Just now");
  if (s < 3600) return tx("agents:lib.notifications.minAgo", "{{count}} min ago", { count: Math.floor(s / 60) });
  if (s < 86400) return tx("agents:lib.notifications.hAgo", "{{count}} h ago", { count: Math.floor(s / 3600) });
  return tx("agents:lib.notifications.dAgo", "{{count}} d ago", { count: Math.floor(s / 86400) });
}

export const badgeText = (n) => (n > 99 ? "99+" : n > 0 ? String(n) : "");

/**
 * Poll `fetchUnread()` every `intervalMs` while `doc` is visible.
 * `onCount(count, prev)` runs after each answer (prev is null the first time).
 * @returns {{stop():void, refresh():Promise<void>}}
 */
export function createUnreadPoller({ fetchUnread, onCount, intervalMs = POLL_MS, doc = typeof document !== "undefined" ? document : null }) {
  let timer = null;
  let stopped = false;
  let prev = null;
  let inflight = null;

  const visible = () => !doc || doc.visibilityState !== "hidden";

  async function refresh() {
    if (stopped) return;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const count = unreadOf(await fetchUnread());
        if (stopped) return;
        const before = prev;
        prev = count;
        onCount?.(count, before);
      } catch {
        /* the next tick tries again */
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  function schedule() {
    clearInterval(timer);
    timer = null;
    if (stopped || !visible()) return;
    timer = setInterval(refresh, intervalMs);
  }

  function onVisibility() {
    if (visible()) {
      refresh();
      schedule();
    } else {
      clearInterval(timer);
      timer = null;
    }
  }

  doc?.addEventListener?.("visibilitychange", onVisibility);
  if (visible()) refresh();
  schedule();

  return {
    refresh,
    stop() {
      stopped = true;
      clearInterval(timer);
      timer = null;
      doc?.removeEventListener?.("visibilitychange", onVisibility);
    },
  };
}

// ------------------------------------------------------------ browser notifications

const NotificationApi = () => (typeof window !== "undefined" && "Notification" in window ? window.Notification : null);

/** "unsupported" | "default" | "granted" | "denied" */
export function notifyPermission() {
  const N = NotificationApi();
  return N ? N.permission : "unsupported";
}

export function askedBefore() {
  try {
    return localStorage.getItem(NOTIFY_ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Ask once (call from a click). @returns the new permission */
export async function askPermission() {
  const N = NotificationApi();
  if (!N) return "unsupported";
  try {
    localStorage.setItem(NOTIFY_ASKED_KEY, "1");
  } catch {
    /* ignore */
  }
  try {
    return await N.requestPermission();
  } catch {
    return N.permission;
  }
}

/** Show the browser's own notification for `n`, only when allowed. */
export function showBrowserNotification(n, { onOpen } = {}) {
  const N = NotificationApi();
  if (!N || N.permission !== "granted" || !n) return null;
  try {
    const note = new N(n.title, { body: n.body ? n.body.slice(0, 200) : undefined, tag: `heyopen-${n.id}`, icon: "/icon.svg" });
    note.onclick = () => {
      try {
        window.focus();
      } catch {
        /* ignore */
      }
      onOpen?.(n);
      note.close?.();
    };
    return note;
  } catch {
    return null;
  }
}

/** The unread items newer than `since` (ISO or null), newest first. */
export function newSince(list, since) {
  const t = since ? Date.parse(since) : NaN;
  return (list || []).filter((n) => !n.read_at && (Number.isNaN(t) || Date.parse(n.created_at || "") > t));
}
