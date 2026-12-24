/**
 * Community Feed: what people published, as many columns as the window has
 * room for. The backend sends a picture or video and its date, and nothing
 * about who made it, so there is no name, title, like or comment to show.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Copy, Download, Eye, ImageOff, Link2, RefreshCw } from "lucide-react";
import { clipboardImageSupported } from "@/lib/chat/media-transfer";
import { adaptFeed, relativeTime } from "@/lib/feed/adapt";
import { listFeed } from "@/lib/feed/api";
import { createPlacement, ratioFor, rememberRatio } from "@/lib/feed/placement";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { downloadAll } from "../../app/downloads";
import { ActionButtons, ActionIcons, popupActions } from "../../kit/actions";
import { columnsFor } from "../../kit/geometry";
import { Thumb } from "../../kit/media-tile";
import { Details, DetailsEmpty, Facts, MoreItems, PageFrame, PageState, Section, SizeSlider, Spacer } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { usePages } from "../../kit/use-pages";
import { usePref } from "../../kit/use-pref";
import { Viewer, copyPicture } from "../../kit/viewer";
import { IconButton, Tabs } from "../../workbench/controls";
import { showNotice } from "../../workbench/notice";

const GAP = 10;
const sameOrigin = (url) => /^(data:|blob:)/.test(url) || new URL(url, window.location.href).origin === window.location.origin;
/** Media on another server is fetched through the backend, which needs a session. */
const fileOf = (item) => (sameOrigin(item.url) ? item.url : `/api/media/download?url=${encodeURIComponent(item.url)}&kind=${item.kind}`);
function nameOf(item) {
  const last = new URL(item.url, window.location.href).pathname.split("/").filter(Boolean).pop() ?? "";
  return /\.[a-z0-9]{2,5}$/i.test(last) ? last : `community-${item.id}.${item.kind === "video" ? "mp4" : "jpg"}`;
}

export function CommunityFeed() {
  const { t } = useTranslation("explore");
  const locale = useIntlLocale();
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const [kind, setKind] = useState("");
  const [size, setSize] = usePref("feed-size", 250);
  const [viewing, setViewing] = useState(null);
  const load = useCallback(async (page) => {
    const { items, pagination } = await listFeed({ page: page ?? 1 });
    return { items: adaptFeed(items), next: pagination?.hasNextPage ? (page ?? 1) + 1 : null };
  }, [signedIn]); // eslint-disable-line react-hooks/exhaustive-deps -- signing in or out starts the list again
  const list = usePages(load);
  const items = useMemo(() => (list.items ?? []).filter((i) => !kind || i.kind === kind), [list.items, kind]);

  const words = { image: "Picture", video: "Video" };
  const when = (i) => (i.createdAt ? new Date(i.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "");
  const allowed = (i) => {
    if (signedIn || sameOrigin(i.url)) return true;
    showNotice(t("feed.actions.signInToDownload", "Sign in to download media."));
    return false;
  };
  const save = (chosen) => chosen.every(allowed) && downloadAll(chosen.map((i) => ({ href: fileOf(i), name: nameOf(i) })));
  const link = async (i) => {
    try {
      await navigator.clipboard.writeText(new URL(i.url, __WEB_ORIGIN__).href);
      showNotice(t("feed.actions.linkCopied", "Link copied"), 2500);
    } catch {
      showNotice("The link couldn’t be copied.");
    }
  };
  const copy = (i) => allowed(i) && copyPicture(fileOf(i));
  const actionsFor = (chosen) => {
    if (!chosen.length) return [];
    const [i] = chosen;
    const one = chosen.length === 1;
    return [
      { id: "open", label: i.kind === "video" ? "Play" : "Open", icon: Eye, primary: true, enabled: one, run: () => setViewing(i.id) },
      null,
      { id: "copy", label: "Copy picture", icon: Copy, enabled: one && i.kind === "image" && clipboardImageSupported(), run: () => copy(i) },
      { id: "link", label: t("feed.actions.copyLink", "Copy link"), icon: Link2, enabled: one, run: () => link(i), testId: "feed-copy-link" },
      { id: "download", label: one ? t("common:actions.download", "Download") : `Download ${chosen.length} items`, icon: Download, run: () => save(chosen), testId: "feed-download" },
    ];
  };
  const collection = useCollection(items, {
    keyOf: (i) => i.id,
    grid: true,
    onOpen: (i) => setViewing(i.id),
    onPreview: (i) => setViewing(i.id),
    onMenu: (chosen) => popupActions(actionsFor(chosen)),
    onCopy: ([i]) => i.kind === "image" && copy(i),
  });
  const { selected, current } = collection;
  const at = items.findIndex((i) => i.id === viewing);
  /* Near the end of what is loaded, the viewer asks for more, so it can go on. */
  const { more } = list;
  useEffect(() => {
    if (at >= 0 && at >= items.length - 4) more();
  }, [at, items.length, more]);

  return (
    <PageFrame
      title={t("feed.page.title", "Community Feed")}
      data-testid="feed-screen"
      tools={<IconButton label="Refresh" onClick={list.reload}><RefreshCw /></IconButton>}
      scope={<Tabs label="Show" value={kind} onChange={setKind} tabs={[["", "All"], ["image", "Images"], ["video", "Videos"]]} />}
      status={<>
        <span aria-live="polite">{selected.length ? `${selected.length} selected` : `${items.length}${list.next === null ? "" : "+"} creations`}</span>
        <Spacer />
        <ActionIcons actions={actionsFor(selected)} />
        <SizeSlider value={size} onChange={setSize} min={140} max={460} />
      </>}
      details={selected.length > 1 ? <Details title={`${selected.length} items`} footer={<ActionButtons actions={actionsFor(selected)} />} />
        : current ? (
          <Details
            key={current.id}
            media={<button type="button" className="kit-preview-open" aria-label="Open" title="Open (Space)" onClick={() => setViewing(current.id)}><Thumb item={current} /></button>}
            title={words[current.kind]}
            subtitle={relativeTime(current.createdAt)}
            footer={<ActionButtons actions={actionsFor([current])} />}
          >
            <Section title="Details"><Facts rows={[["Shared", when(current)], ["File", nameOf(current)]]} /></Section>
          </Details>
        ) : <DetailsEmpty>{t("feed.page.subtitle", "Explore the best creations from the {{appName}} community.", { appName: "HeyOpen" })} Select one to see it here, or press Space to open it.</DetailsEmpty>}
    >
      {list.items === null ? <PageState busy title={t("feed.loading", "Loading the feed…")} />
        : list.status === "error" || !list.items.length ? <PageState icon={ImageOff} title={t("feed.error.title", "Could not load feed")} detail={t("feed.error.detail", "Something went wrong fetching published creations. Try again shortly.")} action={<button type="button" className="wb-button" onClick={list.reload}>{t("feed.tryAgain", "Try Again")}</button>} />
        : <Columns items={items} size={size} collection={collection} />}
      {list.items?.length ? <MoreItems list={list} error={t("feed.loadMoreError", "We couldn’t load more creations. Please try again.")} /> : null}
      {list.items?.length && list.next === null ? <p className="kit-end">{items.length ? t("feed.caughtUp", "You’re all caught up.") : "Nothing of this kind has been shared yet."}</p> : null}
      {at >= 0 ? (
        <Viewer
          items={items.map((i) => ({ ...i, title: words[i.kind], detail: when(i) }))}
          index={at}
          onIndex={(n) => setViewing(items[n].id)}
          onClose={() => {
            collection.select(items[at]);
            setViewing(null);
          }}
          actions={actionsFor([items[at]]).filter((a) => a && a.id !== "open" && a.id !== "copy")}
        />
      ) : null}
    </PageFrame>
  );
}

/** Columns whose tiles never change place once put down (lib/feed/placement.js), except when the number of columns does. */
function Columns({ items, size, collection }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [placement] = useState(createPlacement);
  useLayoutEffect(() => {
    const measure = () => box.current && setWidth(box.current.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const count = width ? columnsFor(width, size, GAP) : 1;
  const each = (width - GAP * (count - 1)) / count;
  const columns = useMemo(() => (width ? placement.place(items, count, each) : []), [placement, items, count, each, width]);
  const { ref: root, ...rootProps } = collection.rootProps;
  return (
    <div ref={(el) => {
      box.current = el;
      root.current = el;
    }} role="listbox" aria-multiselectable="true" aria-label="Creations" className="kit-columns" style={{ gap: GAP }} {...rootProps}>
      {columns.map((column, i) => <div key={i}>{column.map((item) => <Tile key={item.id} item={item} width={each} placement={placement} {...collection.itemProps(item)} />)}</div>)}
    </div>
  );
}
const Media = memo(Thumb);
function Tile({ item, width, placement, ...props }) {
  const [ratio, setRatio] = useState(() => ratioFor(item.url));
  useEffect(() => placement.measure(item.id, width * ratio), [placement, item.id, width, ratio]);
  const onSize = useCallback((w, h) => {
    rememberRatio(item.url, w, h);
    if (w && h) setRatio(h / w);
  }, [item.url]);
  return <article role="option" aria-label={`${item.kind === "video" ? "Video" : "Picture"}, ${relativeTime(item.createdAt)}`} className="kit-tile" style={{ aspectRatio: 1 / ratio }} data-kind={item.kind} {...props}><Media item={item} onSize={onSize} /></article>;
}
