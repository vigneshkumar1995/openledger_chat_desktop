"use client";

/**
 * The header bell (Phase 5 S3, plan §3.5): the unread count (polled every
 * 60 s while the tab is visible), a popover with the newest notifications
 * (open the linked chat, mark read, mark all read), and — only if the user
 * allows it from a click here — the browser's own notification when a new
 * one arrives while the tab is open.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellRing, CheckCheck, Loader2 } from "lucide-react";
import {
  POLL_MS,
  ago,
  askPermission,
  askedBefore,
  badgeText,
  createUnreadPoller,
  newSince,
  notificationHref,
  notifyPermission,
  shapeNotifications,
  showBrowserNotification,
  unreadOf,
} from "@/lib/agentic-v2/notifications";
import { useTranslation } from "react-i18next";
import { SheetBackdrop, SheetHeader, sheetAnchored, useSheetExit } from "@/components/ui/sheet";

export function NotificationBell({ api, intervalMs = POLL_MS, navigate, newTab = false }) {
  const { t } = useTranslation("agents");
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [permission, setPermission] = useState(() => notifyPermission());
  const [asked, setAsked] = useState(() => askedBefore());
  const lastSeen = useRef(new Date().toISOString());
  const pollerRef = useRef(null);
  const rootRef = useRef(null);
  const go = useCallback(
    (href) => {
      if (navigate) return navigate(href);
      if (newTab) window.open(href, "_blank", "noopener");
      else window.location.href = href;
    },
    [navigate, newTab],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.notifications({ limit: 20 });
      setItems(shapeNotifications(body?.notifications));
      setUnread(unreadOf(body));
      setError(null);
    } catch {
      setError(t("notificationBell.loadFailed", "Could not load your notifications."));
      setItems((cur) => cur || []);
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  // New items since we last looked → the browser's notification (if allowed).
  const announce = useCallback(async () => {
    if (notifyPermission() !== "granted") return;
    try {
      const body = await api.notifications({ limit: 5 });
      const fresh = newSince(shapeNotifications(body?.notifications), lastSeen.current);
      const newest = fresh[0]?.created_at;
      if (newest) lastSeen.current = newest;
      for (const n of fresh.slice(0, 3)) showBrowserNotification(n, { onOpen: (x) => go(notificationHref(x)) });
    } catch {
      /* best effort */
    }
  }, [api, go]);

  useEffect(() => {
    const poller = createUnreadPoller({
      fetchUnread: () => api.unreadCount(),
      intervalMs,
      onCount: (count, prev) => {
        setUnread(count);
        if (prev !== null && count > prev) announce();
      },
    });
    pollerRef.current = poller;
    return () => poller.stop();
  }, [api, intervalMs, announce]);

  /* A bottom sheet on a phone (components/ui/sheet.jsx); Escape, the scrim
     and its X slide it down. */
  const { closing, close } = useSheetExit(() => setOpen(false));

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => rootRef.current && !rootRef.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  function toggle() {
    if (!open) load();
    setOpen(!open);
  }

  async function markRead(ids) {
    try {
      const body = await api.markRead(ids);
      setUnread(unreadOf(body));
      const now = new Date().toISOString();
      setItems((cur) => (cur || []).map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: n.read_at || now } : n)));
    } catch {
      setError(t("notificationBell.updateFailed", "Could not update your notifications."));
    }
  }

  async function openItem(n) {
    if (!n.read_at) await markRead([n.id]);
    setOpen(false);
    go(notificationHref(n));
  }

  async function allowAlerts() {
    const p = await askPermission();
    setPermission(p);
    setAsked(true);
  }

  const badge = badgeText(unread);
  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label={unread ? t("notificationBell.unreadAria", "Notifications, {{unread}} unread", { unread }) : t("notificationBell.title", "Notifications")}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex h-7 items-center rounded-lg px-2 text-xs text-muted hover:bg-selected hover:text-ink"
        data-testid="notification-bell"
      >
        <Bell className="h-3.5 w-3.5" aria-hidden />
        {badge ? (
          <span className="absolute -right-0.5 -top-0.5 min-w-[1rem] rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-4 text-on-accent" data-testid="notification-badge">
            {badge}
          </span>
        ) : null}
      </button>
      {open ? <SheetBackdrop onClose={close} closing={closing} /> : null}
      {open ? (
        <div role="dialog" aria-label={t("notificationBell.title", "Notifications")} className={`absolute right-0 z-40 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-line bg-raised p-2 shadow-xl ${sheetAnchored(closing)}`} data-testid="notification-popover">
          <SheetHeader onClose={close} closeLabel={t("common:actions.close", "Close")} />
          <div className="flex items-center justify-between px-2 pb-1">
            <p className="text-sm font-medium text-ink">{t("notificationBell.title", "Notifications")}</p>
            {unread ? (
              <button type="button" onClick={() => markRead()} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink" data-testid="notification-read-all">
                <CheckCheck className="h-3.5 w-3.5" aria-hidden /> {t("notificationBell.markAllRead", "Mark all read")}
              </button>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="px-2 py-1 text-xs text-danger">
              {error}
            </p>
          ) : null}
          {items === null || (loading && !items.length) ? (
            <p className="flex items-center gap-1.5 px-2 py-3 text-xs text-faint">
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> {t("notificationBell.loading", "Loading…")}
            </p>
          ) : items.length ? (
            <ul className="flex max-h-80 flex-col overflow-y-auto" data-testid="notification-list">
              {items.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => openItem(n)} className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-1.5 text-left hover:bg-selected" data-testid="notification-item" data-unread={n.read_at ? undefined : ""}>
                    <span className="flex w-full items-center gap-1.5">
                      {!n.read_at ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label={t("notificationBell.unread", "Unread")} /> : null}
                      <span className={`min-w-0 flex-1 truncate text-sm ${n.read_at ? "text-muted" : "font-medium text-ink"}`}>{n.title}</span>
                      <span className="shrink-0 text-[11px] text-faint">{ago(n.created_at)}</span>
                    </span>
                    {n.body ? <span className="line-clamp-2 text-xs text-muted">{n.body}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 py-3 text-xs text-faint">{t("notificationBell.empty", "Nothing yet. Reminders and scheduled answers show up here.")}</p>
          )}
          {permission === "default" && !asked ? (
            <button type="button" onClick={allowAlerts} className="mt-1 inline-flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted hover:bg-selected hover:text-ink" data-testid="notification-allow">
              <BellRing className="h-3.5 w-3.5" aria-hidden /> {t("notificationBell.allowAlerts", "Also show alerts from this browser")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
