/** The Library as a file browser: everything made or added in Agentic Chat. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Download, Eye, FolderOpen, MessageSquarePlus, MessagesSquare, PencilLine, RefreshCw, Trash2 } from "lucide-react";
import { useGate } from "@/components/agentic-v2/v2-page";
import { libraryOfficeLink } from "@/components/agentic-v2/office/office-links";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { LIBRARY_KINDS, LIBRARY_SOURCES, assetSrc, assetTitle, canUseInChat, chatWithAssetHref, formatBytes, isUnfilteredAsset, libraryParams } from "@/lib/agentic-v2/library";
import { clipboardImageSupported } from "@/lib/chat/media-transfer";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { downloadAll } from "../../app/downloads";
import { ActionButtons, ActionIcons, popupActions } from "../../kit/actions";
import { Glyph, Paper, Thumb } from "../../kit/media-tile";
import { Choice, Details, DetailsEmpty, Facts, MoreItems, PageFrame, PageState, Section, SizeSlider, Spacer, Table, ViewSwitch } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { usePages } from "../../kit/use-pages";
import { usePref } from "../../kit/use-pref";
import { Viewer, copyPicture } from "../../kit/viewer";
import { IconButton, SearchBox, Tabs } from "../../workbench/controls";
import { go } from "../../workbench/history/history-provider";
import { showNotice } from "../../workbench/notice";

const SEARCH_WAIT_MS = 300;
const SORTS = {
  title: (a) => assetTitle(a).toLowerCase(),
  kind: (a) => a.kind,
  bytes: (a) => Number(a.bytes) || 0,
  created_at: (a) => Date.parse(a.created_at) || 0,
};
const TYPES = { "application/pdf": "PDF", "text/csv": "CSV", "text/markdown": "MD", "text/plain": "TXT" };
/** "PDF", "DOCX", "PPTX": from the file's name, or else its type. */
export function typeLabel(a) {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(a.filename || a.file_name || a.title || "")?.[1];
  if (ext) return ext.toUpperCase();
  const mime = String(a.mime || "").toLowerCase();
  if (TYPES[mime]) return TYPES[mime];
  return /wordprocessing/.test(mime) ? "DOCX" : /presentation/.test(mime) ? "PPTX" : /spreadsheet/.test(mime) ? "XLSX" : /^(image|video|audio)\/([a-z0-9]{2,5})$/.exec(mime)?.[2].toUpperCase() ?? "";
}
/** A poster the asset carries, if it is one of ours or https. */
const posterOf = (a) => [a.poster_url, a.thumbnail_url].find((u) => typeof u === "string" && (/^\/(?!\/)/.test(u) || u.startsWith("https://"))) ?? null;
const asMedia = (a) => ({ kind: a.kind, url: assetSrc(a.id), title: assetTitle(a), poster: posterOf(a), label: typeLabel(a), glyph: libraryOfficeLink(a)?.kind ?? a.kind });
const fileHref = (a) => ({ href: `${assetSrc(a.id)}?download=1` });

export function Library() {
  const { t } = useTranslation("agents");
  const title = t("libraryScreen.title", "Library");
  const gate = useGate();
  return gate ? <PageFrame title={title}>{gate}</PageFrame> : <Browser title={title} />;
}

function Browser({ title }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const api = useMemo(() => agenticApi(), []);
  const [kind, setKind] = useState("");
  const [source, setSource] = useState("");
  const [chat, setChat] = useState("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({ by: "created_at", down: true });
  const [view, setView] = usePref("library", "grid", (v) => ["grid", "list"].includes(v));
  const [size, setSize] = usePref("library-size", 170);
  const [chats, setChats] = useState([]);
  const [mature, setMature] = useState(null); // unknown until the setting is read; nothing is listed before that
  const [viewing, setViewing] = useState(null);

  useEffect(() => {
    api.preferences().then((p) => setMature(p?.mature_content === true)).catch(() => setMature(false));
    api.listThreads({ limit: 50 }).then((b) => setChats(Array.isArray(b?.threads) ? b.threads : [])).catch(() => {});
  }, [api]);
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), text.trim() ? SEARCH_WAIT_MS : 0);
    return () => clearTimeout(timer);
  }, [text]);
  const load = useCallback(
    async (cursor) => {
      const res = await api.listAssets(libraryParams({ kind, source, threadId: chat, q, cursor, includeUncensored: mature === true }));
      return { items: (res?.assets ?? []).filter((a) => !a.status || a.status === "ready"), next: res?.next_cursor || null };
    },
    [api, kind, source, chat, q, mature],
  );
  const list = usePages(load, mature !== null);
  const items = useMemo(() => {
    const value = SORTS[sort.by];
    if (sort.by === "created_at" && sort.down) return list.items ?? []; // the order they arrive in
    const sign = sort.down ? -1 : 1;
    return [...(list.items ?? [])].sort((a, b) => (typeof value(a) === "string" ? value(a).localeCompare(value(b)) : value(a) - value(b)) * sign);
  }, [list.items, sort]);

  const KINDS = { image: t("lib.library.kind.image", "Image"), video: t("lib.library.kind.video", "Video"), audio: t("lib.files.kind.audio", "Audio"), document: t("lib.library.kind.document", "Document"), file: t("lib.library.kind.file", "File") };
  const kindName = (a) => KINDS[a.kind] ?? a.kind;
  const day = (a) => (a.created_at ? new Date(a.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "");
  const remove = async (assets) => {
    const one = assets.length === 1;
    const yes = await window.heyopen.confirm({
      message: one ? t("libraryScreen.confirmDelete.title", "Delete this item?") : `Delete ${assets.length} items?`,
      detail: one ? t("libraryScreen.confirmDelete.body", "“{{title}}” will be removed from your Library for good. This can’t be undone.", { title: assetTitle(assets[0]) }) : "They will be removed from your Library for good. This can’t be undone.",
      confirm: t("common:actions.delete", "Delete"),
      danger: true,
    });
    if (!yes) return;
    const results = await Promise.allSettled(assets.map((a) => api.deleteAsset(a.id)));
    const gone = new Set(assets.filter((_, i) => results[i].status === "fulfilled").map((a) => a.id));
    if (gone.size) setViewing(null);
    list.change((now) => now.filter((a) => !gone.has(a.id)));
    if (gone.size < assets.length) showNotice(t("libraryScreen.error.delete", "Could not delete it. Try again."));
  };
  const save = (assets) => downloadAll(assets.map(fileHref));
  /** Office files open in their editor, everything else in the viewer. */
  const open = (a) => (libraryOfficeLink(a) ? go(libraryOfficeLink(a).href) : look(a));
  const look = (a) => setViewing({ ids: items.map((i) => i.id), id: a.id });

  const actionsFor = (assets) => {
    if (!assets.length) return [];
    const [a] = assets;
    const one = assets.length === 1;
    const office = one ? libraryOfficeLink(a) : null;
    return [
      { id: "editor", label: office?.label, icon: PencilLine, enabled: Boolean(office), primary: true, run: () => go(office.href), testId: "library-open-editor" },
      { id: "look", label: office ? "Preview" : "Open", icon: Eye, enabled: one, primary: !office, run: () => look(a) },
      { id: "use", label: t("libraryScreen.useInChat", "Use in chat"), icon: MessageSquarePlus, enabled: one && canUseInChat(a), run: () => go(chatWithAssetHref(a)), testId: "use-in-chat" },
      { id: "chat", label: "Go to its chat", icon: MessagesSquare, enabled: one && Boolean(a.thread_id), run: () => go(`/agentic-chat/${encodeURIComponent(a.thread_id)}`) },
      null,
      { id: "copy", label: "Copy picture", icon: Copy, enabled: one && a.kind === "image" && clipboardImageSupported(), run: () => copyPicture(assetSrc(a.id)) },
      { id: "download", label: one ? t("common:actions.download", "Download") : `Download ${assets.length} items`, icon: Download, run: () => save(assets), testId: "library-download" },
      null,
      { id: "delete", label: t("common:actions.delete", "Delete"), menuLabel: one ? "Delete…" : `Delete ${assets.length} items…`, icon: Trash2, danger: true, run: () => remove(assets), testId: "library-delete" },
    ];
  };
  const collection = useCollection(items, {
    keyOf: (a) => a.id,
    grid: view === "grid",
    onOpen: open,
    onPreview: look,
    onMenu: (assets) => popupActions(actionsFor(assets)),
    onDelete: remove,
    onCopy: ([a]) => a.kind === "image" && copyPicture(assetSrc(a.id)),
  });
  const { selected, current } = collection;
  const filtered = Boolean(kind || source || chat || q);
  const clearFilters = () => {
    setKind("");
    setSource("");
    setChat("");
    setText("");
  };
  const total = `${items.length}${list.next === null ? "" : "+"} ${items.length === 1 ? "item" : "items"}`;

  return (
    <PageFrame
      title={title}
      data-testid="library-screen"
      tools={<>
        <SearchBox page className="kit-search" value={text} onChange={setText} placeholder={t("libraryScreen.search.placeholder", "Search by prompt or title")} onDown={collection.focus} />
        <ViewSwitch value={view} onChange={setView} />
        <IconButton label="Refresh" onClick={list.reload}><RefreshCw /></IconButton>
      </>}
      scope={<>
        <Tabs label={t("libraryScreen.filter.kind", "Kind")} tabs={LIBRARY_KINDS.map((k) => [k.id, k.label])} value={kind} onChange={setKind} />
        <Spacer />
        <Choice label={t("libraryScreen.filter.source", "Source")} value={source} onChange={setSource} options={LIBRARY_SOURCES.map((s) => [s.id, s.label])} data-testid="filter-source" />
        <Choice label={t("libraryScreen.filter.chat", "Chat")} value={chat} onChange={setChat} options={[["", t("libraryScreen.filter.anyChat", "Any chat")], ...chats.map((c) => [c.id, (c.title || t("libraryScreen.untitled", "Untitled")).slice(0, 40)])]} data-testid="filter-chat" />
      </>}
      status={<>
        <span aria-live="polite">{selected.length ? `${selected.length} of ${total} selected` : total}</span>
        <Spacer />
        <ActionIcons actions={actionsFor(selected)} />
        {view === "grid" ? <SizeSlider value={size} onChange={setSize} min={110} max={300} /> : null}
      </>}
      details={current && selected.length < 2 ? <Item key={current.id} asset={current} api={api} actions={actionsFor([current])} kindName={kindName} day={day} onOpen={look} onVersion={(v, all) => setViewing({ ids: all.map((x) => x.id), id: v.id, extra: all })} />
        : selected.length > 1 ? <Details title={`${selected.length} items`} subtitle={formatBytes(selected.reduce((n, a) => n + (Number(a.bytes) || 0), 0))} footer={<ActionButtons actions={actionsFor(selected)} />} />
        : <DetailsEmpty>Select an item to see what it is, how it was made and what you can do with it.</DetailsEmpty>}
    >
      {list.items === null ? <PageState busy title={t("libraryScreen.loading", "Loading…")} />
        : list.status === "error" ? <PageState icon={FolderOpen} title={t("libraryScreen.error.load", "Could not load your library. Try again.")} action={<button type="button" className="wb-button" onClick={list.reload}>Try again</button>} />
        : !items.length ? <PageState icon={FolderOpen} data-testid="library-empty" title={filtered ? "Nothing matches." : t("libraryScreen.empty", "Nothing here yet.")} detail={filtered ? null : "Pictures, videos and files you make or add in Agentic Chat are kept here."} action={filtered ? <button type="button" className="wb-button" onClick={clearFilters}>Clear filters</button> : null} />
        : view === "grid" ? (
          <ul role="listbox" aria-multiselectable="true" aria-label={title} className="kit-grid" style={{ "--tile": `${size}px` }} data-testid="library-grid" {...collection.rootProps}>
            {items.map((a) => (
              <li key={a.id} role="option" className="kit-file" title={assetTitle(a)} data-testid="library-item" data-kind={a.kind} {...collection.itemProps(a)}>
                <span className="kit-thumb"><Thumb item={asMedia(a)} /></span>
                <span className="kit-name">{assetTitle(a)}</span>
                <span className="kit-meta">{[kindName(a), formatBytes(a.bytes)].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Table
            label={title}
            items={items}
            collection={collection}
            sort={sort}
            onSort={setSort}
            rowProps={(a) => ({ "data-testid": "library-item", "data-kind": a.kind })}
            columns={[
              { id: "title", label: "Name", sort: "up", cell: (a) => <span className="kit-cell-name"><span className="kit-mini">{a.kind === "image" ? <Thumb item={asMedia(a)} /> : <Glyph kind={asMedia(a).glyph} />}</span><span className="truncate">{assetTitle(a)}</span></span> },
              { id: "kind", label: "Kind", width: 120, min: 480, sort: "up", cell: kindName },
              { id: "source", label: "Source", width: 110, min: 800, cell: (a) => (a.source === "upload" ? t("libraryScreen.viewer.uploaded", "Uploaded") : t("libraryScreen.viewer.madeHere", "Made here")) },
              { id: "bytes", label: "Size", width: 90, min: 640, sort: "down", cell: (a) => formatBytes(a.bytes) },
              { id: "created_at", label: "Added", width: 130, min: 480, sort: "down", cell: day },
            ]}
          />
        )}
      {items.length ? <MoreItems list={list} error={t("libraryScreen.error.loadMore", "Could not load more. Try again.")} /> : null}
      {viewing ? <Looking viewing={viewing} items={items} onChange={(id) => setViewing((v) => ({ ...v, id }))} onClose={() => {
        const now = items.find((a) => a.id === viewing.id);
        if (now) collection.select(now);
        setViewing(null);
      }} actionsFor={actionsFor} detailOf={(a) => [kindName(a), a.width && a.height ? `${a.width} × ${a.height}` : null, formatBytes(a.bytes)].filter(Boolean).join(" · ")} /> : null}
    </PageFrame>
  );
}

/** The viewer over the list as it was when it opened, or over one item's versions. */
function Looking({ viewing, items, onChange, onClose, actionsFor, detailOf }) {
  const all = viewing.extra ?? items.filter((a) => viewing.ids.includes(a.id));
  const index = Math.max(0, all.findIndex((a) => a.id === viewing.id));
  if (!all.length) return null;
  const keep = new Set(["editor", "use", "download", "delete"]); // the viewer copies pictures itself
  return <Viewer testId="library-viewer" items={all.map((a) => ({ ...asMedia(a), detail: detailOf(a), thumb: <span className="block w-40"><Paper kind={asMedia(a).glyph} label={typeLabel(a)} /></span> }))} index={index} onIndex={(i) => onChange(all[i].id)} onClose={onClose} actions={actionsFor([all[index]]).filter((a) => a && keep.has(a.id) && (a.id !== "delete" || !viewing.extra))} />;
}

function Item({ asset: a, api, actions, kindName, day, onOpen, onVersion }) {
  const { t } = useTranslation("agents");
  const [versions, setVersions] = useState([]);
  useEffect(() => {
    let live = true;
    api.assetVersions(a.id).then((v) => live && setVersions(Array.isArray(v) ? v : [])).catch(() => {});
    return () => {
      live = false;
    };
  }, [api, a.id]);
  const name = assetTitle(a);
  return (
    <Details
      media={<button type="button" className="kit-preview-open" aria-label={t("libraryScreen.item.open", "Open {{title}}", { title: name })} title="Open (Space)" onClick={() => onOpen(a)}><Thumb item={asMedia(a)} /></button>}
      title={name}
      badge={isUnfilteredAsset(a) ? <span className="kit-tag mt-2" data-testid="library-unfiltered">{t("libraryScreen.unfiltered", "Unfiltered")}</span> : null}
      footer={<ActionButtons actions={actions} />}
    >
      <Section title="Details">
        <Facts rows={[
          ["Kind", [kindName(a), typeLabel(a)].filter(Boolean).join(", ")],
          ["Dimensions", a.width && a.height && ["image", "video"].includes(a.kind) ? `${a.width} × ${a.height}` : null],
          ["Length", a.duration_s ? `${Math.round(a.duration_s)} s` : null],
          ["Size", formatBytes(a.bytes)],
          ["Added", day(a)],
          ["Source", a.source === "upload" ? t("libraryScreen.viewer.uploaded", "Uploaded") : t("libraryScreen.viewer.madeHere", "Made here")],
        ]} />
      </Section>
      {a.prompt && a.prompt !== name ? <Section title="Prompt"><p className="select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">{a.prompt}</p></Section> : null}
      {versions.length > 1 ? (
        <Section title={t("libraryScreen.viewer.versions", "Versions")}>
          <div className="kit-versions" data-testid="library-versions">
            {versions.map((v, i) => {
              const label = i === 0 ? t("libraryScreen.viewer.original", "Original") : t("libraryScreen.viewer.version", "Version {{number}}", { number: i + 1 });
              const full = { ...v, kind: v.kind || a.kind, title: v.title || name };
              return <button key={v.id} type="button" title={label} aria-label={label} aria-current={v.id === a.id || undefined} onClick={() => onVersion(full, versions.map((x) => ({ ...x, kind: x.kind || a.kind, title: x.title || name })))}><Thumb item={asMedia(full)} live={false} /></button>;
            })}
          </div>
        </Section>
      ) : null}
    </Details>
  );
}
