"use client";

/**
 * The composer's `@` picker (F1, F9): the thread's images (labelled
 * img1…) and, in synced chats, a Library tab with the user's ready images
 * from Studio (`GET /agentic/assets?kind=image`).
 *
 * On a phone it is a sheet docked above the message box (SHEET_DOCKED):
 * full width, a title bar with an X, 3 larger images per row.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Images, Library } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SHEET_DOCKED, SHEET_DOCKED_LIST, SHEET_QUERY, SheetHeader, useDockedSheetFit } from "@/components/ui/sheet";

const assetSrc = (id) => `/api/agentic/v2/assets/${encodeURIComponent(id)}`;

/**
 * @param {object} props
 * @param {Array<{label:string, asset_id:string|null, src:string}>} props.images thread images
 * @param {string} props.query text typed after `@`
 * @param {(img:{asset_id:string|null, label?:string, src:string}) => void} props.onPick
 * @param {(img:object) => boolean} [props.canPick] which thread images can be tagged (default: stored ones)
 * @param {() => void} props.onClose
 * @param {(() => Promise<{assets:object[]}>)|undefined} props.listLibrary synced only
 * @param {number} props.active keyboard-highlighted index (thread tab)
 */
const isStored = (img) => Boolean(img.asset_id);

const GAP_PX = 8;
const CLIPS = new Set(["auto", "scroll", "hidden", "clip"]);

/** BUG-018: open above the box when it fits there, else on the side with more room. */
export function pickerPlacement({ above, below, height }) {
  if (above >= height) return "up";
  return below > above ? "down" : "up";
}

/** The visible band (top/bottom) an element can draw in: the viewport cut by every scrolling or clipping ancestor. */
export function clipBounds(el, win = typeof window === "undefined" ? null : window) {
  let top = 0;
  let bottom = win?.innerHeight ?? Infinity;
  for (let node = el?.parentElement; node && win; node = node.parentElement) {
    if (!CLIPS.has(win.getComputedStyle(node).overflowY)) continue;
    const r = node.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

/** Where the picker opens relative to `anchor` (the composer box it sits on). */
export function placePicker(picker, anchor, win) {
  if (!picker || !anchor) return "up";
  const box = anchor.getBoundingClientRect();
  const band = clipBounds(anchor, win);
  return pickerPlacement({ above: box.top - band.top, below: band.bottom - box.bottom, height: picker.offsetHeight + GAP_PX });
}

export function ImagePicker({ images, query, onPick, onClose, listLibrary, active = 0, canPick = isStored }) {
  const { t } = useTranslation("agents");
  const [tab, setTab] = useState(images.length || !listLibrary ? "thread" : "library");
  const [library, setLibrary] = useState({ state: "idle", assets: [] });
  // Fetched once per picker: `listLibrary` is often a fresh closure each render.
  const requested = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (tab !== "library" || !listLibrary || requested.current) return;
    requested.current = true;
    listLibrary()
      .then((r) => alive.current && setLibrary({ state: "ready", assets: r?.assets || [] }))
      .catch(() => alive.current && setLibrary({ state: "error", assets: [] }));
  }, [tab, listLibrary]);

  const q = String(query || "").toLowerCase();
  const shown = pickerMatches(images, q);
  const panelRef = useRef(null);
  useDockedSheetFit(panelRef);

  // Set on the node (not state) so placing it never costs a second render; React leaves the attribute alone.
  // On a phone it is the docked sheet and always opens up: below the box the keyboard would cover it,
  // and useDockedSheetFit has already sized it to the room above.
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const docked = typeof window !== "undefined" && window.matchMedia?.(SHEET_QUERY).matches;
    el.dataset.placement = docked ? "up" : placePicker(el, el.offsetParent || el.parentElement);
  }, [tab, library.state, shown.length]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("imagePicker.aria", "Tag an image")}
      data-testid="image-picker"
      className={`absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-raised p-2 shadow-lg data-[placement=down]:bottom-auto data-[placement=down]:top-full data-[placement=down]:mb-0 data-[placement=down]:mt-2 ${SHEET_DOCKED}`}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <SheetHeader title={t("imagePicker.aria", "Tag an image")} onClose={onClose} closeLabel={t("imagePicker.close", "Close")} keepFocus />
      <div className="mb-2 flex shrink-0 gap-1" role="tablist">
        <TabButton active={tab === "thread"} onClick={() => setTab("thread")} icon={Images} label={t("imagePicker.tab.thread", "This chat")} />
        {listLibrary ? <TabButton active={tab === "library"} onClick={() => setTab("library")} icon={Library} label={t("imagePicker.tab.library", "Library")} /> : null}
      </div>

      {tab === "thread" ? (
        shown.length ? (
          <ul className={`grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto overscroll-contain max-[520px]:grid-cols-3 max-[520px]:gap-2 ${SHEET_DOCKED_LIST}`} role="listbox" aria-label={t("imagePicker.threadImages", "Images in this chat")}>
            {shown.map((img, i) => (
              <li key={img.label}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  disabled={!canPick(img)}
                  title={canPick(img) ? `@${img.label}` : t("imagePicker.onlySaved", "Only saved images can be tagged")}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => canPick(img) && onPick({ asset_id: img.asset_id || null, label: img.label, src: img.src })}
                  className={`relative block w-full overflow-hidden rounded-lg border ${i === active ? "border-accent" : "border-line"} disabled:opacity-40`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- proxied asset / data URL */}
                  <img src={img.src} alt={`@${img.label}`} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] font-medium text-white">@{img.label}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 py-3 text-xs text-faint">{images.length ? t("imagePicker.noMatch", "No image matches.") : t("imagePicker.noneInChat", "No images in this chat yet.")}</p>
        )
      ) : library.state === "loading" || library.state === "idle" ? (
        <p className="px-1 py-3 text-xs text-faint">{t("imagePicker.loading", "Loading your images…")}</p>
      ) : library.state === "error" ? (
        <p className="px-1 py-3 text-xs text-danger">{t("imagePicker.loadFailed", "Could not load your library.")}</p>
      ) : library.assets.length ? (
        <ul className={`grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto overscroll-contain max-[520px]:grid-cols-3 max-[520px]:gap-2 ${SHEET_DOCKED_LIST}`} aria-label={t("imagePicker.yourImages", "Your images")}>
          {library.assets.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick({ asset_id: a.id, src: assetSrc(a.id) })}
                className="block w-full overflow-hidden rounded-lg border border-line"
                title={t("imagePicker.image", "Image")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- proxied asset */}
                <img src={assetSrc(a.id)} alt={t("imagePicker.libraryImage", "Library image")} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 py-3 text-xs text-faint">{t("imagePicker.libraryEmpty", "Your library has no images yet.")}</p>
      )}
    </div>
  );
}

/** Thread images whose label starts with what was typed after `@`. */
export function pickerMatches(images, query) {
  const q = String(query || "").toLowerCase();
  return (images || []).filter((img) => !q || img.label.startsWith(q) || `img${q}` === img.label || img.label.startsWith(`img${q}`));
}

function TabButton({ active, onClick, icon: Icon, label }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs max-[520px]:px-3 max-[520px]:py-2 max-[520px]:text-sm ${active ? "bg-selected text-ink" : "text-muted hover:text-ink"}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </button>
  );
}
