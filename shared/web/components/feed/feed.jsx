/**
 * Community feed — responsive masonry grid of published generations.
 * ------------------------------------------------------------------
 * Rendered on /feed and, as a preview, on the home page.
 *
 * MASONRY: flex columns filled by INDEX (item i -> column i % n). Each
 * tile still keeps its own aspect ratio, which is the point of a mixed
 * image/video feed.
 *
 * ⚠️ CSS `columns-*` CANNOT BE USED HERE, however natural it looks.
 * Multi-column BALANCES column heights, so which column a card lands in
 * depends on the TOTAL height of the grid rather than on the card's
 * place in the list — and both things this feed does constantly change
 * that height: appending a page, and lazy images resolving from their
 * 220px skeleton to their real size. Every reflow therefore migrated
 * cards between columns while the user scrolled. Measured at 1440px:
 * 9 of the first 12 cards changed column on the first append, and 4
 * through 9 had all drifted into column 1 a few pages later.
 * `column-fill: auto` is not a way out; it only applies to a
 * height-constrained container, which a scrolling feed is not.
 *
 * Index placement is stable BY CONSTRUCTION: the list is append-only, so
 * a card already on screen keeps its column and its position in that
 * column whatever loads or arrives afterwards. The cost is that columns
 * end up somewhat uneven, because this deliberately ignores heights —
 * height-aware packing is the very thing that makes placement move.
 * Reading order is left-to-right across a row.
 *
 * The endpoint is PUBLIC, so this renders for logged-out visitors too —
 * on /feed and in the home page's preview. A signed-in request still
 * carries the session token (see lib/feed/api.js).
 *
 * LAZY LOADING is opt-in via `infinite`. Pages APPEND as a sentinel below
 * the grid scrolls into view, and stop for good once the API says
 * `hasNextPage: false`. It is opt-in because the home page renders this
 * same component as a cropped preview behind a "View Full Feed" CTA,
 * where loading more on scroll would fight the crop.
 *
 * Page size is never sent: `limit` stays the server's decision, so
 * nothing here has to be kept in step with it.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ImageOff, Loader2 } from "lucide-react";
import { listFeed } from "@/lib/feed/api";
import { adaptFeed } from "@/lib/feed/adapt";
import { useIsClient } from "@/lib/use-is-client";
import { FeedCard } from "./feed-card";
import { createPlacement, rememberRatio } from "@/lib/feed/placement";
import { Lightbox } from "@/components/media/lightbox";
import { MediaActions } from "./media-actions";

/**
 * 1 → 5 columns, at the same widths the CSS `columns-*` ladder used, so
 * the grid still breaks where the rest of the app does. Widest first:
 * readColumnCount returns the first that matches.
 *
 * `gap-4` spaces the columns; the vertical gap is still `mb-4` on each
 * card, so FeedCard needs no change.
 */
const BREAKPOINTS = [
  { query: "(min-width: 1536px)", columns: 5 }, // 2xl
  { query: "(min-width: 1280px)", columns: 4 }, // xl
  { query: "(min-width: 1024px)", columns: 3 }, // lg
  { query: "(min-width: 640px)", columns: 2 }, // sm
];
const MIN_COLUMNS = 1;

function readColumnCount() {
  if (typeof window === "undefined") return MIN_COLUMNS;
  const hit = BREAKPOINTS.find((b) => window.matchMedia(b.query).matches);
  return hit ? hit.columns : MIN_COLUMNS;
}

function subscribeToWidth(onChange) {
  const lists = BREAKPOINTS.map((b) => window.matchMedia(b.query));
  for (const list of lists) list.addEventListener("change", onChange);
  return () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

/**
 * How many columns to draw.
 *
 * useSyncExternalStore rather than state + an effect: the count is
 * already knowable on the first client render, so an effect would only
 * set it a render later and trip the set-state-in-effect rule. The
 * server snapshot is 1, which never reaches the DOM — the grid renders
 * only after the client-side fetch resolves, so the server always emits
 * the loading notice instead.
 */
function useColumnCount() {
  return useSyncExternalStore(subscribeToWidth, readColumnCount, () => MIN_COLUMNS);
}

/*
 * Round-robin placement (`index % count`) used to live here. It was
 * stable but blind to height, which is what left whole columns running
 * out pages early. It is replaced by lib/feed/placement.js, which keeps
 * the stability — a card's column still depends only on the cards
 * BEFORE it — and adds height-awareness by deciding once, on arrival,
 * rather than re-deriving. Deleted rather than kept: two placement
 * functions in one file is an invitation to call the wrong one.
 */

/** How far below the fold to start fetching, so the join is seamless. */
const PREFETCH_MARGIN = "600px";

/**
 * Belt and braces against a repeated id.
 *
 * The feed is newest-first, so an item published while the user scrolls
 * shifts the whole window and a later page can legitimately return
 * something an earlier one already showed. Appending it would mean
 * duplicate React keys and the same tile twice. This cannot fix the item
 * that the same shift SKIPS; only cursor-based paging from the backend
 * can.
 */
function dedupeById(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function Feed({ infinite = false }) {
  const { t } = useTranslation("explore");
  const isClient = useIsClient();
  const columnCount = useColumnCount();
  // Not a gate any more — the feed is public. Kept only so the list
  // refetches when the user signs in or out, since an authenticated
  // request may carry per-user fields later.
  const authToken = useSelector((s) => s.auth.authToken);

  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  // loading | ready | error   → the FIRST page only.
  const [status, setStatus] = useState("loading");
  // Fetching a LATER page, with the grid still on screen. A separate
  // state because it must not blank what is already rendered.
  const [moreStatus, setMoreStatus] = useState("idle"); // idle | loading | error
  const [zoomed, setZoomed] = useState(null);

  const sentinelRef = useRef(null);
  /** Has a page ever rendered? — decides whether a failure may blank the grid. */
  const loadedOnceRef = useRef(false);
  /**
   * In-flight guard, a ref rather than state on purpose.
   *
   * IntersectionObserver can fire several times before React re-renders,
   * so reading a state flag in the callback would let a second request
   * through for the same page. A ref flips synchronously.
   */
  const busyRef = useRef(false);
  /**
   * `pagination.hasNextPage`, mirrored into a ref for the observer.
   *
   * ⚠️ THE STATE ALONE IS NOT ENOUGH. busyRef is released in the fetch's
   * `.finally()`, but the new pagination only reaches loadNext's closure
   * once React commits — and an intersection landing in that gap reads
   * the PREVIOUS page's answer, so the feed asks for one page past the
   * end. Written synchronously in `.then()`, this ref is already correct
   * before `.finally()` opens that gap.
   *
   * Measured, not theoretical: with the taller index-based columns the
   * sentinel stays in view longer, and the last page was followed by a
   * doomed request for the one after it in 3 runs out of 4.
   */
  const hasNextRef = useRef(true);

  const hasNextPage = Boolean(pagination?.hasNextPage);

  /**
   * Signing in or out re-runs the fetch below. Under APPEND semantics
   * that would stack a fresh page 1 onto the list already on screen, so
   * go back to the first page and let it replace (page 1 is the reset
   * point — see setItems below).
   *
   * Adjusted DURING RENDER, not in an effect. React re-renders
   * immediately with the corrected value before committing or running
   * effects, so the fetch below never fires for the stale page; an
   * effect would set state after the fact and cascade a second render
   * and a wasted request. This is React's documented pattern for
   * deriving state from a changed input, and it is what
   * react-hooks/set-state-in-effect is steering toward.
   */
  const [tokenSeen, setTokenSeen] = useState(authToken);
  if (tokenSeen !== authToken) {
    setTokenSeen(authToken);
    setPage(1);
  }

  useEffect(() => {
    // Client-only: the request needs the browser (cookie, AbortController).
    if (!isClient) return;

    // No setStatus("loading") for the first pass: the initial state
    // already is, and setting state synchronously in an effect cascades
    // renders. Later pages announce themselves in the observer callback.
    const controller = new AbortController();
    busyRef.current = true;

    listFeed({ page, signal: controller.signal })
      .then(({ items: raw, pagination: meta }) => {
        loadedOnceRef.current = true;
        const next = adaptFeed(raw);
        // Before any state: the observer may read this first.
        hasNextRef.current = Boolean(meta?.hasNextPage);
        // Page 1 REPLACES (the reset point above); later pages append.
        setItems((prev) => (page === 1 ? dedupeById(next) : dedupeById([...prev, ...next])));
        setPagination(meta);
        setStatus("ready");
        setMoreStatus("idle");
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error("[feed] Failed to load:", err);
        // A batch that fails after the feed already rendered must not
        // wipe what is on screen — keep it and offer a retry.
        if (loadedOnceRef.current) setMoreStatus("error");
        else setStatus("error");
      })
      .finally(() => {
        busyRef.current = false;
      });

    return () => {
      controller.abort();
      busyRef.current = false;
    };
  }, [isClient, authToken, page]);

  const loadNext = useCallback(() => {
    // Both: the state for renders, the ref for the commit gap above.
    if (busyRef.current || !hasNextPage || !hasNextRef.current) return;
    // A failed batch is waiting on the user — see the observer below.
    if (moreStatus === "error") return;
    busyRef.current = true; // claim the slot before React re-renders
    setMoreStatus("loading");
    setPage((p) => p + 1);
  }, [hasNextPage, moreStatus]);

  /**
   * Watch the sentinel below the grid.
   *
   * The default root is correct even though /feed scrolls inside its own
   * container rather than the window: ancestor overflow already clips
   * intersection, so the sentinel only counts as visible once it is
   * genuinely scrolled to. That keeps this working unchanged on the home
   * page and on mobile, where the scrolling element differs.
   *
   * ⚠️ DISCONNECTED WHILE A BATCH HAS FAILED. The sentinel is still on
   * screen after a failure, so leaving the observer live meant the next
   * intersection immediately advanced PAST the page that failed: its
   * items were lost for good, and the retry was overwritten by the
   * following batch before the user could see it. Measured, not
   * theoretical. The user's Try again is what resumes this.
   */
  useEffect(() => {
    const node = sentinelRef.current;
    if (!infinite || !node || !hasNextPage || moreStatus === "error") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadNext();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [infinite, hasNextPage, moreStatus, loadNext, items.length]);

  /**
   * Recomputed only when the list grows or the viewport crosses a
   * breakpoint — never on a scroll, a media load, or any other render.
   */
  /**
   * ⚠️ THE PLACEMENT REMEMBERS. It lives in a ref, not in a memo of
   * (items, count), because its whole job is that a decision once made
   * is never re-derived — see lib/feed/placement.js. `place` only ever
   * assigns items it has not seen, so calling it twice (StrictMode) or
   * on a width change is a no-op for everything already on screen.
   */
  /* Lazy useState, not a ref assigned during render: the ref form reads
     and writes during render, which the React compiler rejects. */
  const [placement] = useState(() => createPlacement());

  /* The column width drives the height ESTIMATE for a tile that has not
     loaded yet. Measured from the grid so it follows the breakpoints
     without duplicating them. */
  const gridRef = useRef(null);
  const [columnWidth, setColumnWidth] = useState(0);
  useEffect(() => {
    const el = gridRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const total = el.getBoundingClientRect().width;
      if (total > 0) setColumnWidth(total / Math.max(1, columnCount));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [columnCount]);

  const columns = useMemo(
    () => placement.place(items, columnCount, columnWidth),
    [placement, items, columnCount, columnWidth],
  );

  /**
   * A card telling us what it actually came out as.
   *
   * ⚠️ THIS MOVES NO CARD. It corrects the running column totals so
   * the NEXT card is placed against reality instead of an estimate.
   * Reassigning here is exactly the migration bug this design exists to
   * avoid — see the header of lib/feed/placement.js.
   */
  const onMeasure = useCallback((id, height) => {
    placement.measure(id, height);
  }, [placement]);

  const closeZoom = useCallback(() => setZoomed(null), []);

  const retry = useCallback(() => {
    if (busyRef.current) return;
    setMoreStatus("loading");
    busyRef.current = true;
    listFeed({ page })
      .then(({ items: raw, pagination: meta }) => {
        hasNextRef.current = Boolean(meta?.hasNextPage);
        setItems((prev) => dedupeById([...prev, ...adaptFeed(raw)]));
        setPagination(meta);
        setMoreStatus("idle");
      })
      .catch((err) => {
        console.error("[feed] Retry failed:", err);
        setMoreStatus("error");
      })
      .finally(() => {
        busyRef.current = false;
      });
  }, [page]);

  if (status === "loading") {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("feed.loading", "Loading the feed…")}
      </div>
    );
  }

  // ONE notice for both "the request failed" and "the request returned
  // nothing", by request: the two are indistinguishable to a visitor who
  // just wants to see creations, and splitting them made the page read
  // differently for what looks like the same outcome.
  //
  // ⚠️ This does mean a genuinely empty feed reports a failure it did not
  // have. That is deliberate, not an oversight — give the empty branch
  // its own detail line if that trade stops being worth it.
  if (status === "error" || items.length === 0) {
    return (
      <FeedNotice
        title={t("feed.error.title", "Could not load feed")}
        detail={t("feed.error.detail", "Something went wrong fetching published creations. Try again shortly.")}
      />
    );
  }

  return (
    <>
      {/* One element per column, each holding its own cards. The cards
          are NOT free to flow between them, which is the whole point —
          see the warning at the top of this file. */}
      <div ref={gridRef} className="flex gap-4">
        {columns.map((column, index) => (
          // Index key: the columns are positional and never reorder; it
          // is the CARDS inside that are keyed by identity.
          <div key={index} className="flex min-w-0 flex-1 flex-col">
            {column.map((item) => (
              <FeedCard
                key={item.id}
                item={item}
                onZoom={setZoomed}
                onMeasure={onMeasure}
                onRatio={rememberRatio}
              />
            ))}
          </div>
        ))}
      </div>

      {infinite && (
        <>
          {/* Zero-height and always mounted while more exists: giving it
              its own row keeps it out of the masonry columns, which would
              otherwise flow it into a column and hide it from view. */}
          {hasNextPage && <div ref={sentinelRef} aria-hidden className="h-px w-full" />}

          {moreStatus === "loading" && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("feed.loadingMore", "Loading more…")}
            </div>
          )}

          {moreStatus === "error" && (
            <div className="flex flex-col items-center gap-2 py-8">
              <p className="text-xs text-danger" role="alert">
                {t("feed.loadMoreError", "We couldn’t load more creations. Please try again.")}
              </p>
              <button
                type="button"
                onClick={retry}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:bg-sunken"
              >
                {t("feed.tryAgain", "Try Again")}
              </button>
            </div>
          )}

          {/* The end of a finite list deserves saying so — otherwise the
              feed just stops and reads as a failure to load. */}
          {!hasNextPage && moreStatus === "idle" && (
            <p className="py-8 text-center text-xs text-faint">{t("feed.caughtUp", "You’re all caught up.")}</p>
          )}
        </>
      )}

      {/* ONE lightbox for the whole grid, holding the active item — not a
          hidden dialog per card. */}
      {/* The toolbar is passed in: the same dialog serves the chat
          thread, which has its own action set. */}
      <Lightbox
        item={zoomed}
        onClose={closeZoom}
        actions={zoomed ? <MediaActions url={zoomed.url} kind={zoomed.kind} /> : null}
      />
    </>
  );
}

function FeedNotice({ title, detail }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-line-subtle/40 bg-surface px-6 py-16 text-center">
      <ImageOff className="h-6 w-6 text-muted" />
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="max-w-sm text-xs text-muted">{detail}</p>
    </div>
  );
}
