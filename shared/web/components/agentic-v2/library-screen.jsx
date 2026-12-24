"use client";

/**
 * The Library (M6, plan §3.6): every picture, video, document and file
 * the user made or uploaded in Agentic Chat. Filter by kind, source, chat
 * and project; search by prompt or title; open in a viewer; download;
 * delete; and "Use in chat" (a new chat with the picture tagged).
 * Office files (R2 §3.4) open in their editor: documents in Docs, decks
 * in Slides, sheets in Sheets.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, FileText, Film, Loader2, MessageSquarePlus, Music, PencilLine, Search, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { LIBRARY_KINDS, LIBRARY_SOURCES, assetSrc, assetTitle, canUseInChat, formatBytes, isUnfilteredAsset, libraryParams, chatWithAssetHref } from "@/lib/agentic-v2/library";
import { isMediaStudioEnabled, openInStudioHref } from "@/lib/agentic-v2/media";
import { AudioPlayer } from "./media/audio-player";
import { Modal, btn, btnDanger } from "./modal";
import { V2Page } from "./v2-page";
import { PROJECTS_ENABLED } from "@/lib/agentic-v2/chat-features";
import { libraryOfficeLink } from "./office/office-links";
import { ConfirmDialog } from "@/components/chat/confirm-dialog";
import { HoverTooltip } from "@/components/chat/hover-tooltip";

export function LibraryScreen({ api: injectedApi, skipGates = false, debounceMs = 300, navigate, studioEnabled = isMediaStudioEnabled() }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const [filters, setFilters] = useState({ kind: "", source: "", threadId: "", projectId: "", q: "" });
  const [q, setQ] = useState("");
  const [assets, setAssets] = useState(null);
  // {value, list}: the next page's cursor and the list (fetchPage) it belongs to.
  const [page, setPage] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  // The item waiting on the delete confirmation (card or viewer), or null.
  const [confirm, setConfirm] = useState(null);
  const [projects, setProjects] = useState([]);
  const [chats, setChats] = useState([]);
  const go = navigate || ((href) => (window.location.href = href));
  // Versions view (R1 M1/M2): the open item's chain, original first.
  const [versions, setVersions] = useState([]);
  const openId = open?.id || null;
  useEffect(() => {
    if (!openId || typeof api.assetVersions !== "function") return undefined;
    let live = true;
    api
      .assetVersions(openId)
      .then((v) => live && setVersions(Array.isArray(v) ? v : []))
      .catch(() => live && setVersions([]));
    return () => {
      live = false;
      setVersions([]);
    };
  }, [api, openId]);

  // null until the Mature content setting is known; Unfiltered items are listed only when it is on.
  const [mature, setMature] = useState(() => (api.preferences ? null : false));

  useEffect(() => {
    if (!api.preferences) return undefined;
    let alive = true;
    api
      .preferences()
      .then((p) => alive && setMature(p?.mature_content === true))
      .catch(() => alive && setMature(false));
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => (f.q === q.trim() ? f : { ...f, q: q.trim() })), debounceMs);
    return () => clearTimeout(timer);
  }, [q, debounceMs]);

  useEffect(() => {
    // The Project filter is hidden while Projects is off, so its list is not fetched.
    if (PROJECTS_ENABLED) {
      api
        .listProjects()
        .then((l) => setProjects(Array.isArray(l) ? l : []))
        .catch(() => {});
    }
    api
      .listThreads({ limit: 50 })
      .then((b) => setChats(Array.isArray(b?.threads) ? b.threads : []))
      .catch(() => {});
  }, [api]);

  const fetchPage = useCallback(
    (more) =>
      api.listAssets(libraryParams({ ...filters, cursor: more, includeUncensored: mature === true })).then((res) => ({
        list: Array.isArray(res?.assets) ? res.assets.filter((a) => !a.status || a.status === "ready") : [],
        next: res?.next_cursor || null,
      })),
    [api, filters, mature],
  );
  // RW2-7: a filter change starts a new list. The old list's cursor is not
  // offered for it, and a page still loading for the old filters is thrown
  // away instead of being added to the new results.
  const listGen = useRef(0);
  const cursor = page?.list === fetchPage ? page.value : null;
  useEffect(() => {
    if (mature === null) return undefined;
    let alive = true;
    listGen.current += 1;
    fetchPage(null)
      .then(({ list, next }) => {
        if (!alive) return;
        setAssets(list);
        setPage({ value: next, list: fetchPage });
        setError(null);
      })
      .catch(() => {
        if (!alive) return;
        setAssets([]);
        setError(t("libraryScreen.error.load", "Could not load your library. Try again."));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only words the error; a language change must not refetch
  }, [fetchPage, mature]);
  async function loadMore() {
    const gen = listGen.current;
    setLoadingMore(true);
    try {
      const { list, next } = await fetchPage(cursor);
      if (gen !== listGen.current) return;
      setAssets((cur) => {
        const have = new Set((cur || []).map((x) => x.id));
        return [...(cur || []), ...list.filter((x) => !have.has(x.id))];
      });
      setPage({ value: next, list: fetchPage });
    } catch {
      if (gen === listGen.current) setError(t("libraryScreen.error.loadMore", "Could not load more. Try again."));
    } finally {
      setLoadingMore(false);
    }
  }

  async function remove(a) {
    setConfirm(null);
    try {
      await api.deleteAsset(a.id);
      setAssets((cur) => cur.filter((x) => x.id !== a.id));
      if (open?.id === a.id) setOpen(null);
    } catch {
      setError(t("libraryScreen.error.delete", "Could not delete it. Try again."));
    }
  }

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const select = "rounded-lg border border-line bg-canvas px-2 py-1 text-sm";

  return (
    <V2Page title={t("libraryScreen.title", "Library")} subtitle={t("libraryScreen.subtitle", "Everything you made or added in Agentic Chat.")} skipGates={skipGates} testId="library-screen" back={false}>
      <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="library-filters">
        <div className="flex gap-1" role="tablist" aria-label={t("libraryScreen.filter.kind", "Kind")}>
          {LIBRARY_KINDS.map((k) => (
            <button key={k.id || "all"} type="button" role="tab" aria-selected={filters.kind === k.id} onClick={() => setFilters((f) => ({ ...f, kind: k.id }))} className={`rounded-lg px-2.5 py-1 text-xs ${filters.kind === k.id ? "bg-selected text-ink" : "text-muted hover:text-ink"}`} data-testid={`kind-${k.id || "all"}`}>
              {k.label}
            </button>
          ))}
        </div>
        <select aria-label={t("libraryScreen.filter.source", "Source")} className={select} value={filters.source} onChange={set("source")} data-testid="filter-source">
          {LIBRARY_SOURCES.map((s) => (
            <option key={s.id || "any"} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <select aria-label={t("libraryScreen.filter.chat", "Chat")} className={select} value={filters.threadId} onChange={set("threadId")} data-testid="filter-chat">
          <option value="">{t("libraryScreen.filter.anyChat", "Any chat")}</option>
          {chats.map((chat) => (
            <option key={chat.id} value={chat.id}>
              {(chat.title || t("libraryScreen.untitled", "Untitled")).slice(0, 40)}
            </option>
          ))}
        </select>
        {PROJECTS_ENABLED ? (
          <select aria-label={t("libraryScreen.filter.project", "Project")} className={select} value={filters.projectId} onChange={set("projectId")} data-testid="filter-project">
            <option value="">{t("libraryScreen.filter.anyProject", "Any project")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.emoji || "📁"} {p.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="flex min-w-[12rem] flex-1 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2 py-1">
          <Search className="h-3.5 w-3.5 text-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("libraryScreen.search.placeholder", "Search by prompt or title")} aria-label={t("libraryScreen.search.aria", "Search library")} className="min-w-0 flex-1 bg-transparent text-sm outline-none" data-testid="library-search" />
        </label>
      </div>

      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {assets === null ? (
        <p className="py-10 text-center text-sm text-faint">
          <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> {t("libraryScreen.loading", "Loading…")}
        </p>
      ) : assets.length === 0 ? (
        <p className="py-10 text-center text-sm text-faint" data-testid="library-empty">
          {t("libraryScreen.empty", "Nothing here yet.")}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="library-grid">
          {assets.map((a) => (
            <li key={a.id} className="group overflow-hidden rounded-xl border border-line bg-raised" data-testid="library-item" data-kind={a.kind}>
              {/* The thumbnail opens the viewer; the actions sit over its top-right corner. */}
              <div className="relative">
                <button type="button" onClick={() => setOpen(a)} className="block aspect-square w-full bg-sunken" aria-label={t("libraryScreen.item.open", "Open {{title}}", { title: assetTitle(a) })}>
                  <Thumb a={a} />
                </button>
                {/* Icons only, each named in a tooltip (user, 2026-12-23), like the
                    Community Feed card. Shown on hover or keyboard focus; always on
                    touch screens, which have no hover. */}
                <div className="absolute right-2 top-2 flex gap-1.5 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100" data-testid="library-card-actions">
                  {canUseInChat(a) ? (
                    <CardAction label={t("libraryScreen.useInChat", "Use in chat")} icon={MessageSquarePlus} onClick={() => go(chatWithAssetHref(a))} testId="use-in-chat" />
                  ) : null}
                  {libraryOfficeLink(a) ? (
                    <CardAction label={libraryOfficeLink(a).label} icon={PencilLine} onClick={() => go(libraryOfficeLink(a).href)} testId="library-open-editor" />
                  ) : null}
                  <CardAction label={t("common:actions.download", "Download")} icon={Download} href={`${assetSrc(a.id)}?download=1`} testId="library-card-download" />
                  <CardAction label={t("common:actions.delete", "Delete")} icon={Trash2} onClick={() => setConfirm(a)} danger testId="library-card-delete" />
                </div>
              </div>
              <div className="flex items-center gap-1 px-2 py-1.5">
                <p className="min-w-0 flex-1 truncate text-xs text-ink" title={assetTitle(a)}>
                  {assetTitle(a)}
                </p>
                {isUnfilteredAsset(a) ? <UnfilteredBadge /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <div className="mt-4 text-center">
          <button
            type="button"
            className={btn}
            disabled={loadingMore}
            onClick={loadMore}
          >
            {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {t("libraryScreen.loadMore", "Load more")}
          </button>
        </div>
      ) : null}

      {open ? (
        <Modal title={assetTitle(open)} onClose={() => setOpen(null)} testId="library-viewer" wide>
          <div className="mb-3 overflow-hidden rounded-xl bg-sunken">
            {open.kind === "image" ? (
              /* eslint-disable-next-line @next/next/no-img-element -- signed redirect */
              <img src={assetSrc(open.id)} alt={assetTitle(open)} decoding="async" className="mx-auto max-h-[60vh] object-contain" />
            ) : open.kind === "video" ? (
              <video src={assetSrc(open.id)} controls className="mx-auto max-h-[60vh]" />
            ) : open.kind === "audio" ? (
              <div className="p-4">
                <AudioPlayer src={assetSrc(open.id)} title={assetTitle(open)} seed={open.id} durationS={open.duration_s} />
              </div>
            ) : (
              <div className="flex items-center gap-2 p-6 text-sm text-ink">
                <FileText className="h-5 w-5 text-faint" aria-hidden /> {assetTitle(open)}
              </div>
            )}
          </div>
          {isUnfilteredAsset(open) ? (
            <p className="mb-2">
              <UnfilteredBadge />
            </p>
          ) : null}
          {versions.length > 1 ? (
            <div className="mb-3" data-testid="library-versions">
              <p className="mb-1 text-xs font-medium text-muted">{t("libraryScreen.viewer.versions", "Versions")}</p>
              <ol className="flex gap-1.5 overflow-x-auto">
                {versions.map((v, i) => (
                  <li key={v.id} className="shrink-0">
                    <button type="button" onClick={() => setOpen({ ...v, kind: v.kind || open.kind })} aria-current={v.id === open.id ? "true" : undefined} title={i === 0 ? t("libraryScreen.viewer.original", "Original") : t("libraryScreen.viewer.version", "Version {{number}}", { number: i + 1 })} className={`block h-12 w-12 overflow-hidden rounded-lg border bg-sunken ${v.id === open.id ? "border-accent" : "border-line"}`} data-testid="library-version">
                      {(v.kind || open.kind) === "image" ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- signed redirect */
                        <img src={assetSrc(v.id)} alt={i === 0 ? t("libraryScreen.viewer.original", "Original") : t("libraryScreen.viewer.version", "Version {{number}}", { number: i + 1 })} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                      ) : (
                        <span className="grid h-full w-full place-items-center text-[11px] text-muted">{i + 1}</span>
                      )}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {open.prompt ? <p className="mb-2 text-xs text-muted">{open.prompt}</p> : null}
          <p className="mb-3 text-xs text-faint">
            {[open.source === "upload" ? t("libraryScreen.viewer.uploaded", "Uploaded") : t("libraryScreen.viewer.madeHere", "Made here"), open.width && open.height ? `${open.width}×${open.height}` : null, open.duration_s ? `${Math.round(open.duration_s)} s` : null, formatBytes(open.bytes), open.created_at ? new Date(open.created_at).toLocaleDateString(locale) : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <a href={`${assetSrc(open.id)}?download=1`} download className={btn} data-testid="library-download">
              <Download className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.download", "Download")}
            </a>
            {canUseInChat(open) ? (
              <button type="button" className={btn} onClick={() => go(chatWithAssetHref(open))}>
                <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden /> {t("libraryScreen.useInChat", "Use in chat")}
              </button>
            ) : null}
            {libraryOfficeLink(open) ? (
              <button type="button" className={btn} onClick={() => go(libraryOfficeLink(open).href)} data-testid="library-viewer-open-editor">
                <PencilLine className="h-3.5 w-3.5" aria-hidden /> {libraryOfficeLink(open).label}
              </button>
            ) : null}
            {studioEnabled && openInStudioHref(open.kind, open.id) ? (
              <button type="button" className={btn} onClick={() => go(openInStudioHref(open.kind, open.id))} data-testid="library-open-in-studio">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {t("libraryScreen.viewer.openInStudio", "Open in studio")}
              </button>
            ) : null}
            <button type="button" className={btnDanger} onClick={() => setConfirm(open)} data-testid="library-delete">
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.delete", "Delete")}
            </button>
          </div>
        </Modal>
      ) : null}

      {/* Delete asks first, in its own dialog (user, 2026-12-23), from the card or the viewer. */}
      <ConfirmDialog
        open={Boolean(confirm)}
        title={t("libraryScreen.confirmDelete.title", "Delete this item?")}
        message={t("libraryScreen.confirmDelete.body", "“{{title}}” will be removed from your Library for good. This can’t be undone.", { title: confirm ? assetTitle(confirm) : "" })}
        confirmLabel={t("common:actions.delete", "Delete")}
        cancelLabel={t("common:actions.cancel", "Cancel")}
        onConfirm={() => remove(confirm)}
        onCancel={() => setConfirm(null)}
      />
    </V2Page>
  );
}

/** A round icon button over a card's thumbnail, named by an instant tooltip. A link when given `href`. */
function CardAction({ label, icon: Icon, onClick, href, danger = false, testId }) {
  const cls = `grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-black/55 text-white shadow-sm backdrop-blur-md transition hover:bg-black/75 ${danger ? "hover:text-red-300" : ""}`;
  return (
    <HoverTooltip content={label} focusable={false}>
      {href ? (
        <a href={href} download aria-label={label} className={cls} data-testid={testId}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </a>
      ) : (
        <button type="button" onClick={onClick} aria-label={label} className={cls} data-testid={testId}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </HoverTooltip>
  );
}

function UnfilteredBadge() {
  const { t } = useTranslation("agents");
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-selected px-2 py-0.5 text-[11px] font-medium text-muted" data-testid="library-unfiltered">
      {t("libraryScreen.unfiltered", "Unfiltered")}
    </span>
  );
}

function Thumb({ a }) {
  if (a.kind === "image") {
    /* eslint-disable-next-line @next/next/no-img-element -- signed redirect */
    return <img src={assetSrc(a.id)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />;
  }
  if (a.kind === "video") return <VideoThumb a={a} />;
  return <IconThumb Icon={a.kind === "audio" ? Music : FileText} />;
}

function IconThumb({ Icon }) {
  return (
    <span className="grid h-full w-full place-items-center text-faint" data-testid="library-icon-thumb">
      <Icon className="h-8 w-8" aria-hidden />
    </span>
  );
}

/** A poster URL the asset carries, if it is one of ours (a relative path) or https. */
export function videoPoster(a) {
  const url = [a?.poster_url, a?.thumbnail_url].find((u) => typeof u === "string" && u.trim());
  if (!url) return null;
  return (url.startsWith("/") && !url.startsWith("//")) || url.startsWith("https://") ? url : null;
}

/**
 * A video's poster, else its first frame: a muted `<video preload="metadata">`
 * created only once the tile is near the screen, so a long grid doesn't open
 * a request per video up front. The film icon stays as the fallback.
 */
function VideoThumb({ a }) {
  const poster = videoPoster(a);
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  const box = useRef(null);

  useEffect(() => {
    if (near || poster || !box.current) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        setNear(true);
        io.disconnect();
      },
      { rootMargin: "200px" },
    );
    io.observe(box.current);
    return () => io.disconnect();
  }, [near, poster]);

  if (failed) return <IconThumb Icon={Film} />;
  return (
    <span ref={box} className="relative block h-full w-full" data-testid="library-video-thumb">
      {poster ? (
        /* eslint-disable-next-line @next/next/no-img-element -- poster from the asset, not optimisable */
        <img src={poster} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : near ? (
        // #t asks for the first frame: some mobile browsers show nothing for preload="metadata" without it.
        <video src={`${assetSrc(a.id)}#t=0.1`} muted playsInline preload="metadata" aria-hidden tabIndex={-1} className="pointer-events-none h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : null}
      <span aria-hidden className="absolute bottom-1.5 left-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/55 text-white">
        <Film className="h-3.5 w-3.5" />
      </span>
    </span>
  );
}
