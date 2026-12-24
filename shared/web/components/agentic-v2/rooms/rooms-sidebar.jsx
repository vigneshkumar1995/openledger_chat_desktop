"use client";

/**
 * "Team chats" in the v2 sidebar, under the normal chats (plan §3.7, R1):
 * the person's rooms, newest first, with rename, archive and delete, and
 * "New team chat". Rendered by sidebar-threads.jsx only when
 * NEXT_PUBLIC_AGENTIC_ROOMS=1 and the person is signed in.
 */

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Archive, MoreHorizontal, Pencil, Plus, Trash2, Users } from "lucide-react";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { roomsApi } from "@/lib/agentic-v2/rooms/rooms-api";
import { NewRoomDialog } from "./new-room-dialog";

export const ROOMS_KEY = ["agentic-v2", "rooms"];
export const roomHref = (id) => `${AGENTIC_CHAT_PATH}/rooms/${encodeURIComponent(id)}`;

export function RoomsSidebarSection({ activePath, onNavigate, api: injected }) {
  const { t } = useTranslation("agents");
  const api = injected || roomsApi();
  const client = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState(null);
  const [editing, setEditing] = useState(null); // {id, value}
  const [confirm, setConfirm] = useState(null); // room id
  const [error, setError] = useState(null);

  const { data: rooms = [], isLoading, error: loadError } = useQuery({
    queryKey: ROOMS_KEY,
    queryFn: () => api.listRooms(),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    // A plan without team chats (402) or the feature off (404) won't change on a retry.
    retry: (n, err) => n < 2 && err?.status !== 402 && err?.status !== 404,
  });

  const refresh = () => client.invalidateQueries({ queryKey: ROOMS_KEY });
  const go = (e, href) => {
    if (onNavigate) {
      e?.preventDefault?.();
      onNavigate(href);
    }
  };

  async function run(fn, failMsg) {
    setMenu(null);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err?.message || failMsg);
    }
    refresh();
  }

  // Not on this plan, or not on this server: no section at all.
  if (loadError?.status === 402 || loadError?.status === 404) return null;

  return (
    <div className="px-2 pb-2" data-testid="rooms-sidebar">
      <div className="flex items-center justify-between px-2 pb-1 pt-2">
        <p className="text-xs font-medium text-faint">{t("rooms.sidebar.title", "Team chats")}</p>
        <button type="button" aria-label={t("rooms.newRoom", "New team chat")} title={t("rooms.newRoom", "New team chat")} onClick={() => setCreating(true)} className="grid h-6 w-6 place-items-center rounded-md text-faint hover:bg-selected hover:text-ink" data-testid="new-room">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      {error ? (
        <p role="alert" className="px-2 py-1 text-xs text-danger">
          {error}
        </p>
      ) : null}
      <ul className="flex flex-col gap-0.5">
        {isLoading ? <li className="px-2 py-1 text-xs text-faint">{t("rooms.loading", "Loading…")}</li> : null}
        {!isLoading && !rooms.length ? (
          <li>
            <button type="button" onClick={() => setCreating(true)} className="w-full rounded-lg px-2 py-1.5 text-left text-xs text-faint hover:bg-selected hover:text-ink">
              {t("rooms.sidebar.empty", "Start a team chat: several agents, one conversation.")}
            </button>
          </li>
        ) : null}
        {rooms.map((r) => {
          const href = roomHref(r.id);
          const active = activePath === href;
          if (editing?.id === r.id) {
            return (
              <li key={r.id}>
                <form
                  className="flex items-center gap-1 px-1 py-0.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const title = editing.value.trim();
                    setEditing(null);
                    if (title && title !== r.title) run(() => api.updateRoom(r.id, { title }), t("rooms.sidebar.errors.rename", "Could not rename it."));
                  }}
                >
                  <input autoFocus value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setEditing(null)} aria-label={t("rooms.sidebar.titleLabel", "Team chat title")} maxLength={120} className="min-w-0 flex-1 rounded-md border border-line bg-canvas px-1.5 py-1 text-sm outline-none" />
                  <button type="submit" className="rounded-md px-1.5 py-1 text-xs text-accent">
                    {t("common:actions.save", "Save")}
                  </button>
                </form>
              </li>
            );
          }
          return (
            <li key={r.id} className="group relative" data-testid="room-row" data-id={r.id}>
              <a href={href} onClick={(e) => go(e, href)} aria-current={active ? "page" : undefined} className={`flex items-center gap-2 rounded-lg py-1.5 pl-2 pr-7 text-sm transition ${active ? "bg-selected text-ink" : "text-muted hover:bg-selected hover:text-ink"}`} title={r.title}>
                <Users className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                <span className="truncate">{r.title}</span>
                {r.unread ? <span className="ml-auto rounded-full bg-accent px-1.5 text-[10px] font-semibold text-on-accent">{r.unread}</span> : null}
              </a>
              <button type="button" aria-label={t("rooms.sidebar.options", "Options for {{title}}", { title: r.title })} onClick={() => setMenu(menu === r.id ? null : r.id)} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md text-faint opacity-0 hover:bg-canvas hover:text-ink focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {menu === r.id ? (
                <div role="menu" className="absolute right-1 top-8 z-30 w-44 rounded-xl border border-line bg-raised p-1 text-sm shadow-lg">
                  <MenuItem icon={Pencil} label={t("rooms.sidebar.rename", "Rename")} onClick={() => (setMenu(null), setEditing({ id: r.id, value: r.title }))} />
                  <MenuItem icon={Archive} label={t("rooms.sidebar.archive", "Archive")} onClick={() => run(() => api.updateRoom(r.id, { archived: true }), t("rooms.sidebar.errors.archive", "Could not archive it."))} />
                  <MenuItem icon={Trash2} label={t("common:actions.delete", "Delete")} danger onClick={() => (setMenu(null), setConfirm(r.id))} />
                </div>
              ) : null}
              {confirm === r.id ? (
                <div role="alertdialog" aria-label={t("rooms.sidebar.deleteTitle", "Delete this team chat?")} className="mx-1 mt-1 rounded-lg border border-danger/40 bg-raised p-2 text-xs">
                  <p className="text-ink">{t("rooms.sidebar.deleteBody", "Delete this team chat with its messages, board and pins? This can't be undone.")}</p>
                  <div className="mt-1.5 flex gap-2">
                    <button
                      type="button"
                      className="font-medium text-danger hover:underline"
                      onClick={() => {
                        setConfirm(null);
                        run(async () => {
                          await api.deleteRoom(r.id);
                          if (active) onNavigate?.(AGENTIC_CHAT_PATH);
                        }, t("rooms.sidebar.errors.delete", "Could not delete it."));
                      }}
                    >
                      {t("common:actions.delete", "Delete")}
                    </button>
                    <button type="button" className="text-muted hover:text-ink" onClick={() => setConfirm(null)}>
                      {t("common:actions.cancel", "Cancel")}
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {creating ? (
        <NewRoomDialog
          api={api}
          onClose={() => setCreating(false)}
          onCreated={(room) => {
            setCreating(false);
            refresh();
            const href = roomHref(room.id);
            if (onNavigate) onNavigate(href);
            else window.location.assign(href);
          }}
        />
      ) : null}
    </div>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-selected ${danger ? "text-danger" : "text-ink"}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </button>
  );
}
