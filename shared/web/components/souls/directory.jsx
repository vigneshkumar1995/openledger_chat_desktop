"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useEmblaCarousel from "embla-carousel-react";
import { Check, ChevronLeft, ChevronRight, Info, Link2, Lock, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { useSendGate } from "@/lib/chat/send-gate";
import { cacheSouls, recentSoulChats, rememberSoulPreview, soulCategoryTags, soulChatHref, soulForChatUi, soulPrimaryCategory, soulThreadHref, soulTint } from "@/lib/agentic-v2/souls";

const FEATURED_COUNT = 12;
const PAGE_SIZE = 48;

function liveFeatured(souls, prev = []) {
  const seen = new Set(prev.map((s) => s.id));
  const extra = souls.filter((s) => s.available && !seen.has(s.id));
  return [...prev, ...extra].slice(0, FEATURED_COUNT);
}
const SEARCH_WAIT_MS = 280;

function unpackSouls(body) {
  if (Array.isArray(body)) {
    const souls = body.filter(Boolean);
    return { souls, next_cursor: null, categories: [...new Set(souls.flatMap((s) => soulCategoryTags(s.category)))], trial: souls.filter((s) => s.trial) };
  }
  const souls = Array.isArray(body?.souls) ? body.souls : [];
  return {
    souls,
    next_cursor: typeof body?.next_cursor === "string" ? body.next_cursor : null,
    categories: Array.isArray(body?.categories) ? body.categories : [...new Set(souls.flatMap((s) => soulCategoryTags(s.category)))],
    trial: Array.isArray(body?.trial) ? body.trial : souls.filter((s) => s.trial),
  };
}

const cx = (...parts) => parts.filter(Boolean).join(" ");

/*
 * Look tokens, all Tailwind. Colours come from the app theme (bg-surface,
 * text-ink, text-muted, ...); the only per-card colour is the category tone
 * from soulTint(), set inline as --tone. Dark mode lifts it toward white.
 *   --hue      hover ring and glow
 *   --wash     tinted fill for photo backdrops and pills
 *   --ink-tone tinted text (role, pills, initials)
 *   --ring     the 1px card outline (AI Tools .th-tile)
 */
const TONE =
  "[--hue:var(--tone)] dark:[--hue:color-mix(in_srgb,var(--tone)_45%,#fff)] " +
  "[--wash:color-mix(in_srgb,var(--tone)_16%,var(--bg-surface-sunken))] dark:[--wash:color-mix(in_srgb,var(--tone)_30%,var(--bg-surface))] " +
  "[--ink-tone:var(--tone)] dark:[--ink-tone:color-mix(in_srgb,var(--tone)_55%,#fff)]";
const RING = "[--ring:rgba(0,0,0,0.09)] dark:[--ring:rgba(255,255,255,0.09)]";
const GLOW =
  "hover:shadow-[0_0_0_1.5px_color-mix(in_srgb,var(--hue)_55%,transparent),0_16px_28px_-20px_color-mix(in_srgb,var(--hue)_60%,transparent)] " +
  "focus-visible:shadow-[0_0_0_1.5px_color-mix(in_srgb,var(--hue)_55%,transparent),0_16px_28px_-20px_color-mix(in_srgb,var(--hue)_60%,transparent)]";
const SPRING = "ease-[cubic-bezier(0.34,1.56,0.64,1)]";
const INNER = "mx-auto w-full max-w-[1152px] px-8 max-sm:px-4";
/* Card grids: as many columns of at least 320px as the space allows (3 at full
   width, 2 beside the open sidebar, 1 on phones). Window breakpoints squeezed
   three 255px cards in next to the sidebar. */
const TILE_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-2.5";
const H3 = "text-lg font-semibold tracking-[-0.01em] text-ink";
const PILL_BTN =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-surface px-5 text-sm text-ink shadow-[0_0_0_1px_var(--ring)] transition-colors hover:bg-selected disabled:opacity-60";

const toneStyle = (category) => ({ "--tone": soulTint(soulPrimaryCategory(category))[1] });

function applyTint(el, category) {
  if (!el) return;
  const [, tone] = soulTint(soulPrimaryCategory(category));
  el.style.setProperty("--tone", tone);
}

/** URLs that already failed this session, so a re-render never flashes a dead picture (the *-banner.jpg covers often 404). */
const brokenImages = new Set();

function Photo({ src, fallback, name, className, testId, eager = false, sync = false }) {
  const chain = useMemo(() => [src, fallback].filter((u, i, all) => u && all.indexOf(u) === i), [src, fallback]);
  const key = chain.join("|");
  const [bad, setBad] = useState({ key, list: [] });
  const badList = bad.key === key ? bad.list : [];
  const url = chain.find((u) => !brokenImages.has(u) && !badList.includes(u));
  const initial = (name || "S").trim().slice(0, 1) || "S";
  if (!url) {
    return (
      <span
        className={cx(className, "ph flex items-center justify-center bg-[var(--wash)] font-display font-medium text-[var(--ink-tone)]")}
        aria-hidden
        data-testid={testId}
      >
        {initial}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      className={cx(className, "bg-[var(--wash)] object-cover")}
      data-testid={testId}
      loading={eager || sync ? "eager" : "lazy"}
      decoding={sync ? "sync" : "async"}
      onError={() => {
        brokenImages.add(url);
        setBad((prev) => ({ key, list: [...(prev.key === key ? prev.list : []), url] }));
      }}
    />
  );
}

/**
 * Access status, not personality: one neutral look on every card (never the
 * category colour, which belongs to the traits). Live Souls have no badge.
 * Coming soon = a lock. `glass` sits on a photo.
 */
function Mark({ soul, glass = false }) {
  const { t } = useTranslation("agents");
  if (soul.available) return null;
  return (
    <span
      className={cx(
        "mark lock",
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium leading-4",
        glass
          ? "bg-black/50 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)] backdrop-blur-md"
          : "bg-sunken text-muted shadow-[inset_0_0_0_1px_var(--ring)]",
      )}
    >
      <Lock aria-hidden className={cx("size-3", glass ? "text-white/80" : "text-faint")} strokeWidth={2} />
      {t("souls.comingSoon", "Coming soon")}
    </span>
  );
}

/**
 * Trait chips in the AI Tools "Browse by what you want to do" chip style
 * (.th-links a): neutral fill a step off the card, ink text, full round.
 * They take the Soul's category tint only while the card is hovered, the way
 * a tool link takes its family colour on hover.
 */
function Traits({ list, max = 2 }) {
  const items = (list || []).slice(0, max);
  if (!items.length) return null;
  return (
    <span className="mt-2 flex flex-wrap gap-1.5">
      {items.map((tr) => (
        <span
          key={tr}
          className="inline-flex h-[26px] items-center whitespace-nowrap rounded-full bg-[color-mix(in_srgb,var(--text-primary)_6%,var(--bg-surface))] px-2.5 text-[12.5px] text-ink transition-colors duration-150 group-hover:bg-[var(--wash)] group-hover:text-[var(--ink-tone)]"
        >
          {tr}
        </span>
      ))}
    </span>
  );
}

const comingSoonFor = (soul) => soul?.available !== true;
const soulQuote = (soul) => soul.sample_chat?.[0] || soul.opening_message || soul.bio;
/** True when soulQuote() is a line the Soul says (not its bio), so the card can set it in quotes. */
const quoteIsSpoken = (soul) => Boolean(soul.sample_chat?.[0] || soul.opening_message);

/**
 * The list card used by Free to try, All Souls and Continue: Venice's
 * photo-led row (big square photo, name and role, short text, traits) finished
 * like an AI Tools tile (1px ring; hue ring and glow on hover).
 * The role follows the name after a thin vertical rule, as plain text in the
 * card's category tone (as the featured cards colour their role line). When a
 * long name leaves no room, the role moves under the name and the rule hides.
 * A line the Soul says is set in quotes; a thread title or bio is not.
 */
function SoulTile({ soul, onClick, ariaLabel, testId = "soul-card", mark, text, spoken = false, locked = false, className, ...data }) {
  return (
    <button
      type="button"
      className={cx(
        TONE,
        GLOW,
        "group flex w-full min-w-0 items-center gap-4 rounded-lg bg-surface p-3 text-left shadow-[0_0_0_1px_var(--ring)] outline-none transition-shadow duration-300",
        locked && "locked",
        className,
      )}
      style={toneStyle(soul.category)}
      aria-label={ariaLabel}
      onClick={onClick}
      data-testid={testId}
      data-soul-slug={soul.slug}
      {...data}
    >
      <span className="shrink-0 overflow-hidden rounded-md [isolation:isolate]">
        <Photo
          src={soul.image_url}
          name={soul.name}
          className={cx(
            "block size-[84px] object-[50%_22%] text-3xl transition-transform duration-[350ms] sm:size-[104px]",
            SPRING,
            "group-hover:scale-[1.06] group-focus-visible:scale-[1.06]",
          )}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {/* The rule before the role sits 8px to its left; when the role wraps
            under the name it lands outside the row and the overflow clip hides it. */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-[17px] overflow-hidden leading-snug">
          <b className="flex min-w-0 max-w-full items-center gap-2 text-[15px] font-medium">
            <span className="truncate">{soul.name}</span>
            {mark}
          </b>
          {soul.role ? (
            <span
              className="relative flex min-w-0 max-w-full text-[13px] font-medium text-[var(--ink-tone)] before:absolute before:-left-[9px] before:top-1/2 before:h-3.5 before:w-px before:-translate-y-1/2 before:bg-[color-mix(in_srgb,var(--ink-tone)_45%,transparent)] before:content-['']"
              title={soul.role}
              data-testid="soul-role"
            >
              {/* truncate on an inner span: on the outer one its clip would hide the rule */}
              <span className="truncate">{soul.role}</span>
            </span>
          ) : null}
        </span>
        {text ? (
          <span className="mt-1 line-clamp-2 text-[13px] leading-[1.45] text-muted">{spoken ? `\u201C${text}\u201D` : text}</span>
        ) : null}
        <Traits list={soul.traits} />
      </span>
    </button>
  );
}

function CatalogTile({ soul, onOpen }) {
  const { t } = useTranslation("agents");
  const soon = comingSoonFor(soul);
  return (
    <SoulTile
      soul={soul}
      onClick={() => onOpen(soul)}
      ariaLabel={soon ? t("souls.card.soonLabel", "{{name}}, {{role}}. Coming soon", { name: soul.name, role: soul.role }) : t("souls.card.openLabel", "{{name}}, {{role}}. Open profile", { name: soul.name, role: soul.role })}
      mark={<Mark soul={soul} />}
      text={soulQuote(soul)}
      spoken={quoteIsSpoken(soul)}
      locked={soon}
      data-soul-available={soul.available ? "1" : "0"}
    />
  );
}

function ContinueStrip({ items, onOpen }) {
  const { t } = useTranslation("agents");
  if (!items.length) return null;
  return (
    <div className={cx(INNER, "mt-10")} data-testid="souls-continue">
      <h3 className={H3}>{t("souls.continue.title", "Continue")}</h3>
      {/* The Featured slider's behaviour (CardSlider); the tiles are unchanged. */}
      <CardSlider label={t("souls.continue.slider", "your recent Soul chats")} testIdPrefix="cont">
        {items.map(({ soul, thread }) => (
          <div key={thread.id} className={SLIDE}>
            <SoulTile
              soul={soul}
              onClick={() => onOpen(soul, thread)}
              ariaLabel={t("souls.continueWith", "Continue with {{name}}", { name: soul.name })}
              testId="soul-continue"
              text={thread.title || soulQuote(soul)}
              spoken={!thread.title && quoteIsSpoken(soul)}
              className="h-full"
            />
          </div>
        ))}
      </CardSlider>
    </div>
  );
}

/* ------------------------------------------------------------ Featured */

/** Venice's image-top face: cover picture fading into the card, round avatar, name and role. */
function FeatureFace({ soul, eager = false }) {
  return (
    <>
      <span className="relative block h-[208px] overflow-hidden">
        <Photo
          src={soul.cover_url}
          fallback={soul.image_url}
          name={soul.name}
          eager={eager}
          className={cx("block h-full w-full object-[50%_20%] text-6xl transition-transform duration-500", SPRING, "group-hover:scale-[1.04]")}
        />
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-b from-transparent to-surface" />
        <span className="absolute left-3 top-3 z-[1] flex">
          <Mark soul={soul} glass />
        </span>
      </span>
      <span className="relative -mt-6 flex items-center gap-3 px-4">
        <Photo
          src={soul.image_url}
          name={soul.name}
          eager={eager}
          className="size-11 shrink-0 rounded-full object-[50%_20%] text-lg shadow-[0_0_0_2px_var(--bg-surface)]"
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <b className="truncate text-[15px] font-medium leading-snug">{soul.name}</b>
          <span className="truncate text-[12.5px] font-medium text-[var(--ink-tone)]">{soul.role}</span>
        </span>
      </span>
    </>
  );
}

const ICON_BTN = "flex size-10 shrink-0 items-center justify-center rounded-full bg-sunken text-ink transition-colors hover:bg-selected";

/**
 * Featured card, open by default: what used to be the hover card (Talk,
 * profile, copy link, two-line bio, traits) now always shows. Finished like
 * an AI Tools tile: 1px ring, hue ring and glow on hover.
 */
function FeaturedCard({ soul, talk, onOpen }) {
  const { t } = useTranslation("agents");
  const [copied, setCopied] = useState(false);
  const soon = comingSoonFor(soul);
  const { label, run, disabled } = talk(soul);
  function copy() {
    const href = soulChatHref(soul.slug || soul.id);
    if (!href || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(`${window.location.origin}${href}`)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  }
  return (
    <div
      className={cx(
        TONE,
        // Ring drawn inside the card (an overlay), so the slider edge never clips it.
        "group relative flex h-full flex-col overflow-hidden rounded-lg bg-surface text-ink",
        "after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-lg after:shadow-[inset_0_0_0_1px_var(--ring)] after:transition-shadow after:duration-300",
        "hover:after:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--hue)_55%,transparent)] focus-within:after:shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--hue)_55%,transparent)]",
        soon && "locked",
      )}
      style={toneStyle(soul.category)}
    >
      <button
        type="button"
        className="block w-full text-left outline-none"
        aria-label={soon ? t("souls.card.soonLabel", "{{name}}, {{role}}. Coming soon", { name: soul.name, role: soul.role }) : t("souls.card.openLabel", "{{name}}, {{role}}. Open profile", { name: soul.name, role: soul.role })}
        onClick={() => onOpen(soul)}
        data-testid="soul-card"
        data-soul-slug={soul.slug}
        data-soul-available={soul.available ? "1" : "0"}
      >
        <FeatureFace soul={soul} eager />
      </button>
      <div className="flex flex-1 flex-col px-4 pb-4 pt-3">
        <p className="line-clamp-2 min-h-[39px] text-[13px] leading-[1.5] text-muted">{soul.bio}</p>
        <Traits list={soul.traits} max={3} />
        <div className="mt-auto flex items-center gap-2 pt-4">
          <button
            type="button"
            disabled={disabled}
            className="h-10 min-w-0 flex-1 truncate rounded-full bg-accent px-4 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            onClick={run}
          >
            {label}
          </button>
          <button type="button" className={ICON_BTN} aria-label={t("souls.card.viewProfile", "View profile")} title={t("souls.card.viewProfile", "View profile")} onClick={() => onOpen(soul)}>
            <Info className="size-[18px]" strokeWidth={1.8} />
          </button>
          <button type="button" className={ICON_BTN} aria-label={copied ? t("souls.card.linkCopied", "Link copied") : t("souls.card.copyLink", "Copy link")} title={copied ? t("souls.card.linkCopied", "Link copied") : t("souls.card.copyLink", "Copy link")} onClick={copy}>
            {copied ? <Check className="size-[18px]" strokeWidth={1.8} /> : <Link2 className="size-[18px]" strokeWidth={1.8} />}
          </button>
        </div>
      </div>
    </div>
  );
}

const ARROW =
  "absolute top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface text-ink shadow-[0_0_0_1px_var(--ring),0_8px_20px_-8px_rgba(0,0,0,0.35)] transition-opacity duration-200 hover:bg-selected disabled:pointer-events-none disabled:opacity-0";

/* Whole cards only: each slide is an exact share of the row, and the slider pages and snaps by card, so no card is ever cut at the edge.
   The share follows the slider's own width (container query on FeaturedStrip), not the window: 1 card below 600px, 2 below 960px, else 3,
   so a card stays about 300px or wider even beside the open sidebar and "Talk to <name>" fits. */
const SLIDE = "min-w-0 flex-[0_0_100%] @[600px]:flex-[0_0_calc((100%-16px)/2)] @[960px]:flex-[0_0_calc((100%-32px)/3)]";

/**
 * A row of whole cards that pages by card: Featured and Continue both use it.
 * Children are the slides (each wrapped in SLIDE). Arrows sit on the edges and
 * hide at the ends; on phones the row is swiped.
 */
function CardSlider({ label, testIdPrefix, children }) {
  const { t } = useTranslation("agents");
  const [viewportRef, embla] = useEmblaCarousel({ align: "start", containScroll: "trimSnaps", slidesToScroll: "auto" });
  const [edges, setEdges] = useState({ prev: false, next: false });

  useEffect(() => {
    if (!embla) return undefined;
    const update = () => setEdges({ prev: embla.canScrollPrev(), next: embla.canScrollNext() });
    update();
    embla.on("select", update).on("reInit", update);
    return () => {
      embla.off("select", update).off("reInit", update);
    };
  }, [embla]);

  return (
    <div className="@container relative mt-1">
      <div className="overflow-hidden" ref={viewportRef}>
        <div className="flex touch-pan-y gap-4 py-4">{children}</div>
      </div>
      <button type="button" className={cx(ARROW, "-left-4 max-sm:hidden")} aria-label={t("souls.slider.previous", "Previous {{label}}", { label })} disabled={!edges.prev} onClick={() => embla?.scrollPrev()} data-testid={`${testIdPrefix}-prev`}>
        <ChevronLeft className="size-5" strokeWidth={1.8} />
      </button>
      <button type="button" className={cx(ARROW, "-right-4 max-sm:hidden")} aria-label={t("souls.slider.next", "Next {{label}}", { label })} disabled={!edges.next} onClick={() => embla?.scrollNext()} data-testid={`${testIdPrefix}-next`}>
        <ChevronRight className="size-5" strokeWidth={1.8} />
      </button>
    </div>
  );
}

function FeaturedStrip({ souls, onOpen, talk }) {
  const { t } = useTranslation("agents");
  if (!souls.length) return null;
  return (
    <div className={cx(INNER, "mt-10")} data-testid="souls-featured">
      <h3 className={H3}>{t("souls.featured.title", "Featured")}</h3>
      <CardSlider label={t("souls.featured.slider", "featured Souls")} testIdPrefix="feat">
        {souls.map((s) => (
          <div key={s.id} className={SLIDE}>
            <FeaturedCard soul={s} talk={talk} onOpen={onOpen} />
          </div>
        ))}
      </CardSlider>
    </div>
  );
}

export function SoulsDirectory({ api: injectedApi }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const router = useRouter();
  const { signedIn } = useSendGate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [shown, setShown] = useState(null);
  const [chats, setChats] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [categories, setCategories] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [continueSouls, setContinueSouls] = useState([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const dialogRef = useRef(null);
  const rootRef = useRef(null);
  const sentinelRef = useRef(null);
  const seqRef = useRef(0);
  const nextRef = useRef(null);
  const loadingMoreRef = useRef(false);

  const loadPage = useCallback(
    async ({ reset = false, cursor = null } = {}) => {
      const seq = ++seqRef.current;
      if (!reset) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      }
      try {
        const body = await api.listSouls({
          limit: PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
          ...(query.trim() ? { q: query.trim() } : {}),
          ...(category ? { category } : {}),
        });
        if (seq !== seqRef.current) return;
        const unpacked = unpackSouls(body);
        const list = unpacked.souls.map(soulForChatUi).filter(Boolean);
        cacheSouls(list);
        const searching = Boolean(query.trim() || category);
        if (reset) {
          setRows(list);
          if (!searching) {
            setFeatured(liveFeatured(list));
            if (unpacked.categories.length) setCategories(unpacked.categories);
          }
        } else {
          setRows((prev) => {
            const seen = new Set((prev || []).map((s) => s.id));
            return [...(prev || []), ...list.filter((s) => !seen.has(s.id))];
          });
          if (!searching) setFeatured((prev) => liveFeatured(list, prev));
        }
        setNextCursor(unpacked.next_cursor);
        nextRef.current = unpacked.next_cursor;
        setError(null);
      } catch {
        if (seq !== seqRef.current) return;
        if (reset) {
          setRows([]);
          setError("load");
        }
        setNextCursor(null);
        nextRef.current = null;
      } finally {
        if (seq === seqRef.current) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      }
    },
    [api, query, category],
  );

  useEffect(() => {
    const delay = query.trim() ? SEARCH_WAIT_MS : 0;
    const timer = setTimeout(() => {
      loadPage({ reset: true });
    }, delay);
    return () => clearTimeout(timer);
  }, [loadPage, query, category]);

  useEffect(() => {
    if (!signedIn || typeof api.listThreads !== "function") {
      setChats([]);
      return undefined;
    }
    let alive = true;
    api
      .listThreads({ limit: 50 })
      .then((body) => {
        if (!alive) return;
        setChats(Array.isArray(body?.threads) ? body.threads : []);
      })
      .catch(() => {
        if (alive) setChats([]);
      });
    return () => {
      alive = false;
    };
  }, [api, signedIn]);

  useEffect(() => {
    if (!signedIn || !chats.length || typeof api.getSoul !== "function") return undefined;
    const have = new Set([...(rows || []), ...continueSouls].map((s) => s.id));
    const need = [...new Set(chats.map((c) => c.soul_id).filter((id) => id && !have.has(id)))].slice(0, 6);
    if (!need.length) return undefined;
    let alive = true;
    Promise.all(need.map((id) => api.getSoul(id).catch(() => null))).then((found) => {
      if (!alive) return;
      const extra = found.map(soulForChatUi).filter(Boolean);
      if (extra.length) {
        cacheSouls(extra);
        setContinueSouls((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          return [...prev, ...extra.filter((s) => !seen.has(s.id))];
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [api, signedIn, chats, rows, continueSouls]);

  const loadMore = useCallback(() => {
    if (!nextRef.current || loadingMoreRef.current) return;
    loadPage({ cursor: nextRef.current });
  }, [loadPage]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !nextCursor || typeof IntersectionObserver !== "function") return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [nextCursor, loadMore]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return undefined;
    if (shown) {
      applyTint(d, shown.category);
      if (!d.open) d.showModal();
      const sc = d.querySelector(".prof-scroll");
      if (sc) sc.scrollTop = 0;
      const href = soulChatHref(shown.slug || shown.id);
      if (href) router.prefetch(href);
    } else if (d.open) {
      d.close();
    }
    return undefined;
  }, [shown, router]);

  function goTalk(soul, starter) {
    if (comingSoonFor(soul)) return;
    rememberSoulPreview(soul);
    router.push(soulChatHref(soul.slug || soul.id, starter));
  }

  function goContinue(soul, thread) {
    if (comingSoonFor(soul)) return;
    rememberSoulPreview(soul);
    router.push(soulThreadHref(soul.slug || soul.id, thread.id));
  }

  const souls = rows || [];
  const searching = Boolean(query.trim() || category);
  const continuing = searching ? [] : recentSoulChats(chats, [...souls, ...continueSouls]).filter(({ soul }) => soul.available);
  const catalog = souls;
  const shownContinue = shown && shown.available ? continuing.find((c) => c.soul.id === shown.id) : null;

  /** What a Featured card's main button says and does; same rules as the profile footer. */
  function talk(soul) {
    if (comingSoonFor(soul)) return { label: t("souls.comingSoon", "Coming soon"), run: () => {}, disabled: true };
    const cont = continuing.find((c) => c.soul.id === soul.id);
    if (cont) return { label: t("souls.continueWith", "Continue with {{name}}", { name: soul.name }), run: () => goContinue(soul, cont.thread) };
    return { label: t("souls.talkTo", "Talk to {{name}}", { name: soul.name }), run: () => goTalk(soul) };
  }

  const H4 = "mb-2 mt-5 text-[13px] font-semibold text-muted";
  const CHIP = "rounded-full px-2.5 py-0.5 text-xs text-muted shadow-[inset_0_0_0_1px_var(--border-default)]";
  const FOOT_BTN = "h-11 w-full rounded-full px-5 text-sm font-medium transition-[transform,background-color,opacity] duration-300 hover:-translate-y-0.5";

  return (
    <section
      ref={rootRef}
      className={cx("souls relative overflow-x-clip pb-[clamp(40px,6vw,72px)] pt-[clamp(28px,4vw,48px)] [&_button:not(:disabled)]:cursor-pointer", RING)}
      aria-labelledby="souls-title"
      data-testid="souls-hub"
    >
      <div className={INNER}>
        <div className="text-center">
          {/* The page's <h1> (search, 2026-12-16); same look as before. */}
          <h1 id="souls-title" className="font-display text-[clamp(34px,5vw,56px)] font-light leading-[1.06] tracking-[-0.03em] text-ink">
            {t("souls.hero.title", "Find your AI Soul.")}
          </h1>
          <p className="mx-auto mt-3.5 max-w-[500px] text-balance leading-[1.65] text-muted">
            {t("souls.hero.subtitle", "Friends, tutors, coaches and storytellers, each with their own way of talking.")}
          </p>
        </div>
      </div>
      {error === "load" ? (
        <p className="snote mt-4 text-center text-[13px] text-muted" role="alert">
          {t("souls.errors.load", "Could not load Souls.")}
        </p>
      ) : (
        <>
          <ContinueStrip items={continuing} onOpen={goContinue} />
          <FeaturedStrip souls={featured} onOpen={setShown} talk={talk} />
          <div className={cx(INNER, "catalog mt-12")} data-testid="souls-catalog">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={H3}>{t("souls.catalog.title", "All Souls")}</h3>
              <label className="flex h-10 min-w-[min(100%,280px)] max-w-[360px] flex-1 items-center gap-2 rounded-full bg-surface px-4 text-muted shadow-[0_0_0_1px_var(--ring)] transition-shadow focus-within:shadow-[0_0_0_1.5px_var(--text-primary)]">
                <Search className="size-4 shrink-0" strokeWidth={1.8} aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("souls.catalog.search", "Search by name, role, or topic")}
                  className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
                  data-testid="souls-search"
                />
              </label>
            </div>
            {categories.length > 1 ? (
              <div className="mt-4 flex flex-wrap gap-2" data-testid="souls-categories">
                {["", ...categories].map((c) => {
                  const on = category === c;
                  return (
                    <button
                      key={c || "all"}
                      type="button"
                      aria-pressed={on}
                      className={cx(
                        "rounded-full px-3.5 py-1.5 text-[13px] transition-colors",
                        on ? "on bg-ink text-canvas" : "bg-surface text-ink shadow-[0_0_0_1px_var(--ring)] hover:bg-selected",
                      )}
                      onClick={() => setCategory(c)}
                    >
                      {c || t("souls.catalog.all", "All")}
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className={cx("sgrid mt-5", TILE_GRID)}>
              {catalog.map((s) => (
                <CatalogTile key={s.id} soul={s} onOpen={setShown} />
              ))}
            </div>
            {nextCursor ? (
              <div className="mt-5 flex justify-center">
                <button type="button" className={cx(PILL_BTN, "min-w-[140px]")} onClick={loadMore} disabled={loadingMore} data-testid="souls-more">
                  {loadingMore ? t("souls.catalog.loadingMore", "Loading…") : t("souls.catalog.showMore", "Show more")}
                </button>
                <div ref={sentinelRef} aria-hidden />
              </div>
            ) : null}
            {catalog.length === 0 && rows && searching ? <p className="snote mt-4 text-center text-[13px] text-muted">{t("souls.catalog.noMatch", "No Souls match that search.")}</p> : null}
            {catalog.length === 0 && rows && !searching ? <p className="snote mt-4 text-center text-[13px] text-muted">{t("souls.catalog.none", "No Souls are available yet.")}</p> : null}
            {rows === null ? <p className="snote mt-4 text-center text-[13px] text-muted">{t("souls.catalog.loading", "Loading Souls…")}</p> : null}
            <p className="snote mt-6 text-center text-[13px] text-muted">{t("souls.catalog.disclaimer", "Souls are AI characters, not real people.")}</p>
          </div>
        </>
      )}

      <dialog
        className={cx(
          TONE,
          "prof m-0 ml-auto h-full max-h-full w-[min(440px,100%)] max-w-full border-0 bg-surface p-0 text-ink shadow-[-40px_0_80px_-40px_rgba(0,0,0,0.35)]",
          "backdrop:bg-[color-mix(in_srgb,var(--bg-overlay)_55%,transparent)] backdrop:backdrop-blur-[4px]",
          "open:flex open:flex-col open:animate-[soul-slide-in_0.35s_cubic-bezier(0.2,0.8,0.2,1)]",
          /* On a phone, the app's shared bottom sheet (components/ui/sheet.jsx):
             same breakpoint, height cap, corners, scrim and slide as the model
             picker. Above 520px it stays the side panel. */
          "max-[520px]:mb-0 max-[520px]:ml-0 max-[520px]:mt-auto max-[520px]:h-auto max-[520px]:max-h-[85dvh] max-[520px]:w-full max-[520px]:rounded-t-2xl max-[520px]:backdrop:bg-black/50 max-[520px]:backdrop:backdrop-blur-none max-[520px]:open:animate-[picker-sheet-up_.28s_cubic-bezier(.32,.72,0,1)] max-[520px]:motion-reduce:open:animate-none",
        )}
        ref={dialogRef}
        aria-labelledby="pf-name"
        onClose={() => setShown(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setShown(null);
        }}
      >
        {shown ? (
          <>
            <div className="prof-scroll flex-1 overflow-y-auto">
              <div className="relative mb-9 h-[220px] bg-[var(--wash)] max-sm:h-[200px]">
                <Photo
                  src={shown.cover_url}
                  fallback={shown.image_url}
                  name={shown.name}
                  testId="soul-banner"
                  eager
                  className="block h-full w-full object-[50%_18%] text-[64px]"
                />
                <Photo
                  src={shown.image_url}
                  name={shown.name}
                  testId="soul-avatar"
                  eager
                  className="prof-avatar absolute -bottom-9 left-6 z-[1] size-[72px] rounded-full object-[50%_20%] text-2xl shadow-[0_0_0_3px_var(--bg-surface)]"
                />
                <button
                  type="button"
                  className="absolute right-3.5 top-3.5 flex size-9 items-center justify-center rounded-full bg-surface text-ink shadow-[0_0_0_1px_var(--ring),0_2px_6px_rgba(0,0,0,0.12)] transition-colors hover:bg-selected"
                  aria-label={t("souls.profile.close", "Close profile")}
                  onClick={() => setShown(null)}
                >
                  <X className="size-4" strokeWidth={1.8} />
                </button>
              </div>
              <div className="px-6 pb-6 pt-5">
                <h3 className="font-display text-[30px] font-normal leading-[1.15] tracking-[-0.02em]">
                  <span id="pf-name">{shown.name}</span>
                </h3>
                <span className="role mt-2 inline-block rounded-full bg-[var(--wash)] px-3 py-0.5 text-[12.5px] font-medium text-[var(--ink-tone)]">{shown.role}</span>
                <p className="bio mt-3 leading-[1.65] text-muted">{shown.bio}</p>
                {shown.traits?.length ? (
                  <>
                    <h4 className={H4}>{t("souls.profile.personality", "Personality")}</h4>
                    <div className="chips flex flex-wrap gap-1.5">
                      {shown.traits.map((tr) => (
                        <span key={tr} className={CHIP}>
                          {tr}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
                {shown.good_for?.length ? (
                  <>
                    <h4 className={H4}>{t("souls.profile.goodFor", "Good for")}</h4>
                    <div className="chips flex flex-wrap gap-1.5">
                      {shown.good_for.map((g) => (
                        <span key={g} className={CHIP}>
                          {g}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
                {shown.starters?.length && shown.available ? (
                  <>
                    <h4 className={H4}>{t("souls.profile.startWith", "Start with")}</h4>
                    <div className="starters flex flex-wrap gap-2">
                      {shown.starters.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={cx(
                            "rounded-[14px_14px_14px_4px] bg-selected px-3.5 py-2 text-left text-[13px] text-ink transition-[transform,background-color] duration-300 hover:-translate-y-0.5 hover:bg-[var(--wash)]",
                            SPRING,
                          )}
                          onClick={() => goTalk(shown, st)}
                          data-testid="soul-starter"
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
                {shown.sample_chat?.length ? (
                  <>
                    <h4 className={H4}>{t("souls.profile.sampleChat", "Sample chat")}</h4>
                    <div className="sample flex flex-col gap-2">
                      {shown.sample_chat.map((line, i) => (
                        <span
                          key={i}
                          className={cx(
                            "max-w-[84%] px-3.5 py-2 text-[13.5px] leading-[1.5]",
                            i % 2 === 1 ? "self-end rounded-[16px_16px_5px_16px] bg-[var(--wash)]" : "self-start rounded-[16px_16px_16px_5px] bg-sunken",
                          )}
                        >
                          {line}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
                {soulCategoryTags(shown.category).includes("Wellness") ? (
                  <p className="care mt-3 text-[12.5px] text-muted">{t("souls.profile.wellnessNote", "A friendly AI character. Not medical, mental health or fitness advice.")}</p>
                ) : null}
                {shown.available ? null : (
                  <p className="care mt-3 text-[12.5px] text-muted" data-testid="soul-coming-soon-note">
                    {t("souls.profile.comingSoonNote", "{{name}} is coming soon.", { name: shown.name })}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 border-t border-line px-6 py-3.5">
              {shownContinue ? (
                <button type="button" className={cx(FOOT_BTN, "bg-ink text-canvas hover:opacity-90")} onClick={() => goContinue(shown, shownContinue.thread)} data-testid="soul-continue-talk">
                  {t("souls.continueWith", "Continue with {{name}}", { name: shown.name })}
                </button>
              ) : null}
              <button
                type="button"
                disabled={comingSoonFor(shown)}
                className={cx(
                  FOOT_BTN,
                  shownContinue ? "bg-surface text-ink shadow-[0_0_0_1px_var(--ring)] hover:bg-selected" : "bg-ink text-canvas hover:opacity-90",
                  comingSoonFor(shown) && "cursor-not-allowed opacity-50 hover:translate-y-0",
                )}
                onClick={() => goTalk(shown)}
                data-testid="soul-talk"
              >
                {comingSoonFor(shown) ? t("souls.comingSoon", "Coming soon") : shownContinue ? t("souls.newChatWith", "New chat with {{name}}", { name: shown.name }) : t("souls.talkTo", "Talk to {{name}}", { name: shown.name })}
              </button>
            </div>
          </>
        ) : null}
      </dialog>
    </section>
  );
}
