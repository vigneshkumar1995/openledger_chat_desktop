/**
 * The media viewer: pictures, video, audio and files over the whole window.
 *   pictures   zoom (wheel, pinch, + −, 0 fit, 1 actual size, double-click), drag to pan, R to turn
 *   any        ← → and the strip below, F full screen, ⌘/Ctrl+C copies a picture, Esc or Space closes
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Copy, FileText, Film, ImageOff, Maximize, Minimize, Music, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { AudioPlayer } from "@/components/agentic-v2/media/audio-player";
import { clipboardImageSupported, copyImageToClipboard } from "@/lib/chat/media-transfer";
import { mac } from "../workbench/controls";
import { showNotice } from "../workbench/notice";
import { ActionIcons } from "./actions";
import { keepTabInside, useDialogFocus } from "./dialog-focus";
import { fitZoom, keepInside, zoomAt, zoomStep } from "./geometry";
import { VideoPlayer, playerKey } from "./player";

export async function copyPicture(url) {
  try {
    await copyImageToClipboard(url);
    showNotice("Picture copied.", 2500);
  } catch {
    showNotice("The picture couldn’t be copied.");
  }
}
const EMPTY = { width: 0, height: 0 };
const STRIP = 30; // items drawn on each side of the current one

/**
 * @param {object} p
 * @param {{ url?, kind, title?, detail?, thumb? }[]} p.items
 * @param {number} p.index
 * @param {(index: number) => void} p.onIndex
 * @param {() => void} p.onClose
 * @param {object[]} [p.actions]    see actions.jsx
 * @param {React.ReactNode} [p.children]  extra buttons, from the shared screens
 * @param {{index, count}} [p.place]  where this is in a list the caller pages through itself
 */
export function Viewer({ items, index, onIndex, onClose, actions = [], children, place, testId = "viewer" }) {
  const root = useRef(null);
  const image = useRef(null);
  const [full, setFull] = useState(false);
  const item = items[index];
  const { count, index: at } = place ?? { count: items.length, index };
  const move = useCallback((by) => count > 1 && onIndex((at + by + count) % count), [at, count, onIndex]);
  const isImage = item.kind === "image";
  const isVideo = item.kind === "video";

  useEffect(() => {
    const onFull = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", onFull);
    return () => {
      document.removeEventListener("fullscreenchange", onFull);
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);
  /* The neighbours are fetched ahead, so moving on is immediate. */
  useEffect(() => {
    for (const next of [items[index + 1], items[index - 1]]) if (next?.kind === "image" && next.url) new Image().src = next.url;
  }, [items, index]);

  const fullscreen = () => void (document.fullscreenElement ? document.exitFullscreen() : root.current.requestFullscreen()).catch(() => {});
  const onKeyDown = (e) => {
    if (e.defaultPrevented) return undefined;
    keepTabInside(e, root.current);
    const typing = e.target.matches("input, select, textarea");
    const primary = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") {
      if (document.fullscreenElement) void document.exitFullscreen();
      else onClose();
    } else if (typing || (e.target.matches("button") && [" ", "Enter"].includes(e.key))) return undefined;
    else if (primary && e.key.toLowerCase() === "c" && isImage) void copyPicture(item.url);
    else if (primary || e.altKey) return undefined;
    else if (e.key === "ArrowLeft") move(-1);
    else if (e.key === "ArrowRight") move(1);
    else if (e.key.toLowerCase() === "f") fullscreen();
    else if (isVideo && playerKey(e, root.current.querySelector("video"), { arrows: false })) return e.preventDefault();
    else if (e.key === " ") e.repeat || onClose();
    else if (!image.current?.key(e.key)) return undefined;
    e.preventDefault();
    return e.stopPropagation();
  };

  useDialogFocus(root, undefined, onKeyDown);

  return createPortal(
    <div ref={root} role="dialog" aria-modal="true" aria-label={item.title || "Media viewer"} tabIndex={-1} className="kit-viewer" data-testid={testId} data-darwin={mac || undefined} onKeyDown={onKeyDown}>
      <header className="wb-drag">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{item.title || (isVideo ? "Video" : isImage ? "Picture" : "File")}</p>
          <p className="kit-viewer-sub">{count > 1 ? <span aria-live="polite">{at + 1} of {count}</span> : null}{item.detail ? <span>{item.detail}</span> : null}</p>
        </div>
        <div className="kit-viewer-tools">
          {children}
          {isImage && !children && clipboardImageSupported() ? <button type="button" className="wb-icon" aria-label="Copy picture" title="Copy picture" onClick={() => copyPicture(item.url)}><Copy /></button> : null}
          <ActionIcons actions={actions} />
          <button type="button" className="wb-icon" aria-label={full ? "Leave full screen" : "Full screen"} title={`${full ? "Leave full screen" : "Full screen"} (F)`} onClick={fullscreen}>{full ? <Minimize /> : <Maximize />}</button>
          <button type="button" className="wb-icon" aria-label="Close" title="Close (Esc)" onClick={onClose}><X /></button>
        </div>
      </header>
      <div className="kit-stage">
        {isImage ? <Zoomable key={item.url} ref={image} src={item.url} title={item.title} onClose={onClose} />
          : isVideo ? <div className="kit-stage-pad"><VideoPlayer key={item.url} stage autoPlay loop src={item.url} /></div>
          : item.kind === "audio" ? <div className="kit-stage-pad"><div className="w-[min(520px,90%)] rounded-xl bg-surface p-5 text-ink"><AudioPlayer key={item.url} src={item.url} title={item.title} seed={item.url} /></div></div>
          : <div className="kit-stage-pad">{item.thumb ?? <FileText className="size-16 opacity-50" />}<p className="mt-4 max-w-md text-center text-sm">{item.title}</p></div>}
        {count > 1 ? <>
          <button type="button" className="kit-side" data-side="left" aria-label="Previous" title="Previous (←)" onClick={() => move(-1)}><ChevronLeft /></button>
          <button type="button" className="kit-side" data-side="right" aria-label="Next" title="Next (→)" onClick={() => move(1)}><ChevronRight /></button>
        </> : null}
      </div>
      {items.length > 1 ? <Strip items={items} index={index} onIndex={onIndex} /> : null}
    </div>,
    document.body,
  );
}

const GLYPH = { video: Film, audio: Music };
function Strip({ items, index, onIndex }) {
  const row = useRef(null);
  useEffect(() => {
    row.current.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" }); // returns a promise, which an effect may not
  }, [index]);
  const from = Math.max(0, index - STRIP);
  return (
    <div ref={row} className="kit-strip" role="group" aria-label="All items">
      {items.slice(from, index + STRIP + 1).map((item, i) => {
        const Glyph = GLYPH[item.kind] ?? FileText;
        return <button key={from + i} type="button" tabIndex={-1} aria-label={item.title || `Item ${from + i + 1}`} aria-current={from + i === index || undefined} onClick={() => onIndex(from + i)}>{item.kind === "image" ? <img src={item.url} alt="" loading="lazy" draggable={false} /> : <Glyph aria-hidden />}</button>;
      })}
    </div>
  );
}

function Zoomable({ src, title, ref, onClose }) {
  const stage = useRef(null);
  const drag = useRef(null);
  const [room, setRoom] = useState(EMPTY);
  const [size, setSize] = useState(EMPTY);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0, fit: true });
  const [turn, setTurn] = useState(0);
  const [failed, setFailed] = useState(false);
  const seen = turn % 180 ? { width: size.height, height: size.width } : size; // as it lies on screen
  const fit = fitZoom(seen, room);
  const now = view.fit ? { zoom: fit, x: 0, y: 0 } : view;

  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => stage.current && setRoom({ width: stage.current.clientWidth, height: stage.current.clientHeight }));
    watch.observe(stage.current);
    return () => watch.disconnect();
  }, []);
  const zoomTo = (next, at) => setView({ ...keepInside(zoomAt(now, next, at), seen, room), fit: false });
  const toggle = (at) => (view.fit ? zoomTo(fit < 0.99 ? 1 : 2, at) : setView({ zoom: fit, x: 0, y: 0, fit: true }));
  const latest = useRef(null);
  latest.current = { now, seen, room, zoomTo };
  useLayoutEffect(() => {
    if (!ref) return undefined;
    ref.current = {
      key: (key) => {
        const act = { "+": () => zoomTo(zoomStep(now.zoom, 1)), "=": () => zoomTo(zoomStep(now.zoom, 1)), "-": () => zoomTo(zoomStep(now.zoom, -1)), 0: () => setView({ ...now, fit: true }), 1: () => zoomTo(1), r: () => setTurn((t) => t + 90) }[key];
        act?.();
        return Boolean(act);
      },
    };
    return () => {
      ref.current = null;
    };
  });
  /* Registered by hand: React's own wheel listener may not stop the page from scrolling. */
  useEffect(() => {
    const el = stage.current;
    const onWheel = (e) => {
      e.preventDefault();
      const { now: v, seen: picture, room: space, zoomTo: go } = latest.current;
      /* On a Mac two fingers move the picture and a pinch zooms; elsewhere the wheel zooms. */
      if (mac && !e.ctrlKey && !e.metaKey) return setView((old) => (old.fit ? old : { ...keepInside({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }, picture, space), fit: false }));
      const box = el.getBoundingClientRect();
      return go(v.zoom * Math.exp(-e.deltaY * (e.ctrlKey && mac ? 0.01 : 0.0022)), { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const from = (e) => {
    const box = stage.current.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  };
  const pannable = seen.width * now.zoom > room.width + 1 || seen.height * now.zoom > room.height + 1;

  return (
    <>
      <div
        ref={stage}
        className="kit-zoom"
        data-pan={pannable || undefined}
        data-testid="viewer-stage"
        onClick={(e) => e.target === e.currentTarget && !drag.current?.moved && onClose()}
        onDoubleClick={(e) => e.target !== e.currentTarget && toggle(from(e))}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, at: now, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.buttons || !pannable) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
          /* Only a real drag holds the pointer, or a plain click would no longer land on the picture. */
          if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
          d.moved = true;
          setView({ ...keepInside({ zoom: d.at.zoom, x: d.at.x + e.clientX - d.x, y: d.at.y + e.clientY - d.y }, seen, room), fit: false });
        }}
      >
        {failed ? <div className="kit-stage-pad"><ImageOff className="size-10 opacity-50" /><p className="mt-3 text-sm">This picture can’t be shown.</p></div> : (
          <img
            src={src}
            alt={title || "Picture"}
            draggable={false}
            data-testid="viewer-image"
            style={{ width: size.width || undefined, height: size.height || undefined, visibility: size.width ? undefined : "hidden", transform: `translate(-50%, -50%) translate(${now.x}px, ${now.y}px) rotate(${turn}deg) scale(${now.zoom})` }}
            onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      {failed ? null : (
        <div className="kit-zoombar" role="group" aria-label="Zoom">
          <button type="button" className="wb-icon" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomTo(zoomStep(now.zoom, -1))}><ZoomOut /></button>
          <button type="button" className="kit-percent" title={view.fit ? "Actual size (1)" : "Fit in the window (0)"} onClick={() => (view.fit ? zoomTo(1) : setView({ ...now, fit: true }))} data-testid="viewer-zoom">{Math.round(now.zoom * 100)}%</button>
          <button type="button" className="wb-icon" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomTo(zoomStep(now.zoom, 1))}><ZoomIn /></button>
          <button type="button" className="wb-icon" aria-label="Turn" title="Turn (R)" onClick={() => setTurn((t) => t + 90)}><RotateCw /></button>
          {size.width ? <span className="kit-time">{size.width} × {size.height}</span> : null}
        </div>
      )}
    </>
  );
}
