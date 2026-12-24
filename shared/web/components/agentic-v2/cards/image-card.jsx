"use client";

/**
 * A generated (or edited) image. The picture comes by reference when the
 * run persisted it (`asset_id` → the BFF asset proxy, since an <img> can't
 * send the JWT), as a short-lived signed `url`, or inline `b64` only for
 * temporary/on-device runs. Clicking opens the thread's image viewer.
 *
 * Tags (F1/F2): the card shows its thread label (`@img2`); in a synced
 * chat, **Edit** focuses the composer with the image tagged and
 * "Edit @img2: " prefilled, and **Use** only adds the tag.
 *
 * Photo actions (G3/G4): Remove background, Replace background…, Restore,
 * Enhance, Colorize, Upscale. Each sends an ordinary tagged message
 * ("@img3 remove the background") with the image attached, so it runs
 * through the agent and stays in the chat's history. Synced chats only,
 * like the tags themselves. An edited image shows what was done
 * (`data.operation`; a restyle names its style from `data.style`).
 *
 * Style… and Animate… open a compact grid of the photo styles / motions
 * (lib/agentic-v2/photo-styles.js); picking one sends "@img3 restyle: anime"
 * or "@img3 animate: slow_zoom" the same way. A video still gets its
 * approval card before anything is charged.
 */

import { useEffect, useRef, useState } from "react";
import { AtSign, ChevronLeft, ExternalLink, ImageOff, PencilLine, ThumbsDown, ThumbsUp, Wand2 } from "lucide-react";
import { assetSrc } from "@/lib/agentic-v2/library";
import { isAssetId, isMediaStudioEnabled, openInStudioHref } from "@/lib/agentic-v2/media";
import { PHOTO_ACTIONS, operationLabel, photoActionText } from "@/lib/agentic-v2/photo-actions";
import { modelDisplayName } from "@/lib/agentic-v2/tool-models";
import { PHOTO_MOTIONS, PHOTO_STYLES, motionMessage, styleMessage } from "@/lib/agentic-v2/photo-styles";
import { CHAT_IMAGE_ATTR, openImageViewerFrom } from "@/lib/chat/image-viewer-store";
import { MediaResultActions } from "@/components/chat/media-result-actions";
import { rememberCopiedImage } from "@/lib/agentic-v2/copied-image";
import { CardSendNotice, useCardActions, useCardRunning, useCardSend, useImageLabeler } from "./card-actions";
import { CARD_BUTTON, CardShell, StatusBadge } from "./card-shell";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { useImageReveal } from "@/components/chat/image-reveal";

export function imageSrc(data = {}) {
  if (data.asset_id) return `/api/agentic/v2/assets/${encodeURIComponent(data.asset_id)}`;
  if (data.url) return data.url;
  if (data.b64) return `data:${data.mime || "image/png"};base64,${data.b64}`;
  return null;
}

/** The photo actions menu; `onSend(text)` sends the tagged message. */
export function PhotoActions({ label, onSend, disabled }) {
  const { t } = useTranslation("agents");
  const [open, setOpen] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [presets, setPresets] = useState(null); // "style" | "motion" | null
  const [prompt, setPrompt] = useState("");
  const finish = (text) => {
    if (!text) return;
    setOpen(false);
    setReplacing(false);
    setPresets(null);
    setPrompt("");
    onSend(text);
  };
  const run = (id, p) => finish(photoActionText(id, label, p));
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setOpen((v) => !v);
          setReplacing(false);
          setPresets(null);
        }}
        className={CARD_BUTTON.ghost}
        title={t("cards.image.photoActions", "Photo actions")}
      >
        <Wand2 className="h-3.5 w-3.5" aria-hidden /> {t("cards.image.photo", "Photo")}
      </button>
      {open ? (
        <div role="menu" aria-label={t("cards.image.photoActions", "Photo actions")} data-testid="photo-actions" className={`absolute bottom-full right-0 z-20 mb-1 ${presets ? "w-72" : "w-60"} max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-raised p-1 text-left shadow-lg`}>
          {presets ? (
            <PresetGrid kind={presets} onBack={() => setPresets(null)} onPick={(id) => finish(presets === "style" ? styleMessage(label, id) : motionMessage(label, id))} />
          ) : replacing ? (
            <form
              className="flex flex-col gap-1.5 p-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                run("replace_background", prompt);
              }}
            >
              <label className="text-xs text-muted" htmlFor={`bg-${label}`}>
                {t("cards.image.newBackground", "New background")}
              </label>
              <input
                id={`bg-${label}`}
                autoFocus
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t("cards.image.newBackgroundPlaceholder", "e.g. a sunny beach at golden hour")}
                maxLength={500}
                className="h-8 rounded-lg border border-line bg-canvas px-2 text-sm text-ink outline-none focus:border-accent"
              />
              <button type="submit" disabled={!prompt.trim()} className={CARD_BUTTON.primary}>
                {t("cards.image.replaceBackground", "Replace background")}
              </button>
            </form>
          ) : (
            <>
              {PHOTO_ACTIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="menuitem"
                  data-photo-action={a.id}
                  onClick={() => (a.needsPrompt ? setReplacing(true) : run(a.id))}
                  className="block w-full rounded-lg px-2 py-1.5 text-left text-sm text-ink hover:bg-selected"
                >
                  {a.label}
                </button>
              ))}
              <div className="my-1 border-t border-line" aria-hidden />
              <button type="button" role="menuitem" data-photo-action="style" onClick={() => setPresets("style")} className="block w-full rounded-lg px-2 py-1.5 text-left text-sm text-ink hover:bg-selected">
                {t("cards.image.style", "Style…")}
              </button>
              <button type="button" role="menuitem" data-photo-action="animate" onClick={() => setPresets("motion")} className="block w-full rounded-lg px-2 py-1.5 text-left text-sm text-ink hover:bg-selected">
                {t("cards.image.animate", "Animate…")}
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The compact grid of photo styles or motions inside the photo actions menu. */
function PresetGrid({ kind, onPick, onBack }) {
  const { t } = useTranslation("agents");
  const items = kind === "style" ? PHOTO_STYLES : PHOTO_MOTIONS;
  return (
    <div className="p-1" data-testid="photo-presets" data-kind={kind}>
      <div className="mb-1.5 flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label={t("cards.image.backToActions", "Back to photo actions")} className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-selected hover:text-ink">
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
        </button>
        <span className="text-xs font-medium text-muted">{kind === "style" ? t("cards.image.pickStyle", "Pick a style") : t("cards.image.pickMotion", "Pick a motion · you approve the video first")}</span>
      </div>
      <ul className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto">
        {items.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              role="menuitem"
              title={p.blurb}
              data-preset={p.id}
              onClick={() => onPick(p.id)}
              className="flex w-full flex-col items-stretch overflow-hidden rounded-lg border border-line text-left transition hover:border-accent"
            >
              <span className="block h-8 w-full" style={{ background: p.art }} aria-hidden />
              <span className="truncate px-1.5 py-1 text-[11px] leading-tight text-ink">{p.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Like / dislike on a stored image (synced chats). Feeds the image routing
 * report; a failed save quietly reverts the button.
 */
export function ImageReaction({ assetId, onFeedback }) {
  const { t } = useTranslation("agents");
  const [reaction, setReaction] = useState(null); // "like" | "dislike" | null
  const choose = (next) => {
    const before = reaction;
    const value = before === next ? null : next;
    setReaction(value);
    Promise.resolve(onFeedback(assetId, value || "clear")).catch(() => setReaction(before));
  };
  return (
    <>
      <button
        type="button"
        aria-pressed={reaction === "like"}
        aria-label={t("cards.image.good", "Good image")}
        title={t("cards.image.good", "Good image")}
        data-testid="image-like"
        onClick={() => choose("like")}
        className={`${CARD_BUTTON.icon} ${reaction === "like" ? "text-accent" : ""}`}
      >
        <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
      </button>
      <button
        type="button"
        aria-pressed={reaction === "dislike"}
        aria-label={t("cards.image.bad", "Not what I wanted")}
        title={t("cards.image.bad", "Not what I wanted")}
        data-testid="image-dislike"
        onClick={() => choose("dislike")}
        className={`${CARD_BUTTON.icon} ${reaction === "dislike" ? "text-accent" : ""}`}
      >
        <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
      </button>
    </>
  );
}

/**
 * The version strip (R1 M2): an edited picture's chain (original → each
 * operation), each opening that version in Image Studio. Asked for only for
 * a picture that is itself an edit, so plain pictures cost no request.
 */
export function VersionStrip({ assetId, load }) {
  const { t } = useTranslation("agents");
  const [versions, setVersions] = useState([]);
  useEffect(() => {
    let live = true;
    Promise.resolve(load(assetId))
      .then((v) => live && Array.isArray(v) && setVersions(v.filter((x) => isAssetId(x?.id))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [assetId, load]);
  if (versions.length < 2) return null;
  return (
    <ol className="flex gap-1.5 overflow-x-auto px-3 pb-2" aria-label={t("cards.image.versions", "Versions")} data-testid="image-versions">
      {versions.map((v, i) => (
        <li key={v.id} className="shrink-0">
          <a href={openInStudioHref("image", v.id)} title={i === 0 ? t("cards.image.original", "Original") : t("cards.image.version", "Version {{number}}", { number: i + 1 })} aria-current={v.id === assetId ? "true" : undefined} className={`block h-10 w-10 overflow-hidden rounded-md border ${v.id === assetId ? "border-accent" : "border-line"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
            <img src={assetSrc(v.id)} alt={i === 0 ? t("cards.image.original", "Original") : t("cards.image.version", "Version {{number}}", { number: i + 1 })} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          </a>
        </li>
      ))}
    </ol>
  );
}

const UNSAVED_NOTE = {
  synced: {
    text: msg("agents:cards.image.notSaved", "Not saved"),
    title: msg("agents:cards.image.notSavedTitle", "Made with an end-to-end encrypted model: shown in this open chat only and not saved to your history."),
  },
  device: {
    text: msg("agents:cards.image.onDevice", "On this device"),
    title: msg("agents:cards.image.onDeviceTitle", "Saved only in this browser, not to your account."),
  },
  temporary: {
    text: msg("agents:cards.image.notSaved", "Not saved"),
    title: msg("agents:cards.image.temporaryTitle", "Temporary chat: this picture goes away when you leave."),
  },
};

export function ImageCard({ card, studioEnabled = isMediaStudioEnabled() }) {
  const { t } = useTranslation("agents");
  const { tagImage, mode, send, imageFeedback, media, soulChat } = useCardActions();
  const running = useCardRunning();
  const imageLabel = useImageLabeler();
  const { trySend, notice: sendNotice } = useCardSend();
  // The source that failed to load (a picture deleted from the library, an
  // expired link). Before the early return below — hook order must not change.
  const [failedSrc, setFailedSrc] = useState(null);
  const data = card.data || {};
  const src = imageSrc(data);
  /* The image loader and its reveal (2026-12-16, chat/image-reveal.jsx).
     Before the early return below — hook order must not change. */
  const imgRef = useRef(null);
  const reveal = useImageReveal(src || "", imgRef);
  const shown = reveal.phase === "done";
  /* A known size reserves the picture's own box (as the width/height
     attributes always did), so the loader covers exactly that and an old
     chat does not jump; only an unknown size waits in a square. */
  const squareWait = reveal.phase === "wait" && !(data.width > 0 && data.height > 0);
  if (!src) {
    const missing = soulChat
      ? t("cards.image.soulMissing", "That pic didn't come through. Ask again if you still want it.")
      : t("cards.image.missing", "This picture couldn't be saved.");
    return (
      <CardShell kind="image" className="w-fit max-w-sm" data-testid={data.unsaved ? "image-unsaved" : "image-missing"}>
        <p className="text-sm text-muted">
          {mode === "device"
            ? t("cards.image.deviceMissing", "This picture didn't reach this device before the chat was closed, so it wasn't kept.")
            : mode === "temporary"
              ? t("cards.image.temporaryMissing", "Temporary chat: pictures aren't kept once you leave.")
              : data.unsaved
                ? t("cards.image.unsaved", "This picture was made with an end-to-end encrypted model, so it wasn't saved. It was only shown while the chat was open.")
                : missing}
        </p>
      </CardShell>
    );
  }
  const label = imageLabel?.(card) || null;
  const alt = data.prompt ? t("cards.image.altWithPrompt", "Generated image: {{prompt}}", { prompt: data.prompt }) : t("cards.image.alt", "Generated image");
  const taggable = mode === "synced" && Boolean(data.asset_id) && Boolean(label) && typeof tagImage === "function";
  const img = { asset_id: data.asset_id, label, src };
  // Photo actions, styles and motions need a stored picture (never an unsaved one).
  const canAct = mode === "synced" && Boolean(data.asset_id) && !data.unsaved && Boolean(label) && typeof send === "function";
  const done = operationLabel(data);
  // Only a people-facing name from the model list; a raw model id never shows.
  const modelName = modelDisplayName(data.model);
  const canReact = mode === "synced" && Boolean(data.asset_id) && typeof imageFeedback === "function";
  const stored = mode === "synced" && isAssetId(data.asset_id) && !data.unsaved;
  const studioHref = studioEnabled && stored ? openInStudioHref("image", data.asset_id) : null;
  // Versions follow the studio flag, not the link: Image Studio is closed, so there is no link now.
  const showVersions = studioEnabled && stored && typeof media?.assetVersions === "function" && Boolean(data.operation || data.op || data.parent_asset_id);
  const unavailable = failedSrc === src;
  const meta =
    done || (!soulChat && modelName) || data.unsaved ? (
      <div className="min-w-0 truncate px-1" data-testid="image-meta">
        {done ? (
          <span className="mr-1.5">
            <StatusBadge tone="accent" data-testid="image-operation">
              {done}
            </StatusBadge>
          </span>
        ) : null}
        {!soulChat && modelName ? <span data-testid="image-model">{modelName}</span> : null}
        {data.unsaved ? (
          <span className={modelName ? "ml-1.5" : undefined} title={tm(t, (UNSAVED_NOTE[mode] || UNSAVED_NOTE.synced).title)} data-testid="image-not-saved">
            {modelName ? "· " : ""}{tm(t, (UNSAVED_NOTE[mode] || UNSAVED_NOTE.synced).text)}
          </span>
        ) : null}
      </div>
    ) : null;
  const labelBadge = label ? (
    <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white" data-testid="image-label">
      @{label}
    </span>
  ) : null;
  /*
   * ⚠️ ONE WIDTH FOR EVERY SHAPE. The card used to be `w-fit`, so its width
   * came from whichever child was widest — and for a portrait picture that
   * was the action row, which left a white strip beside the image. Now the
   * card is a fixed column — width min(100%, 32rem); CARD_SURFACE's
   * max-w-full would beat a max-w-[32rem] — and the picture is centred in a tinted frame:
   * landscape fills it, portrait and square sit on the tint.
   */
  if (unavailable) {
    return (
      <CardShell kind="image" as="figure" flush className="relative w-[min(100%,32rem)]" data-label={label || undefined} aria-label={alt} data-testid="image-unavailable">
        <div className="flex h-56 w-full flex-col items-center justify-center gap-2 bg-canvas px-6 text-center" role="status">
          <ImageOff className="h-6 w-6 text-muted" aria-hidden />
          <p className="text-sm font-medium text-ink">{t("cards.image.unavailable", "This image is no longer available")}</p>
          <p className="text-xs text-muted">{t("cards.image.unavailableHint", "It may have been deleted from your library.")}</p>
        </div>
        {labelBadge}
        {meta ? <figcaption className="px-3 py-2.5 text-sm text-muted">{meta}</figcaption> : null}
      </CardShell>
    );
  }
  const leftActions = taggable || canAct;
  return (
    <CardShell kind="image" as="figure" flush className="group relative w-[min(100%,32rem)]" data-label={label || undefined} aria-label={alt}>
      <div className="relative flex w-full justify-center bg-canvas" data-testid="image-frame">
        <span className={`relative block max-w-full ${squareWait ? "aspect-square w-full max-w-[400px]" : "w-fit"}`}>
          {shown ? null : <span className="absolute inset-0 isolate z-[1] block overflow-hidden">{reveal.overlay}</span>}
          {/* eslint-disable-next-line @next/next/no-img-element -- data:/signed URLs, not optimisable */}
          <img
            ref={imgRef}
            {...{ [CHAT_IMAGE_ATTR]: "" }}
            src={src}
            alt={alt}
            width={data.width || undefined}
            height={data.height || undefined}
            loading="lazy"
            decoding="async"
            className={`block h-auto max-h-[28rem] w-auto max-w-full object-contain ${shown ? "cursor-zoom-in" : squareWait ? "invisible absolute" : "invisible"}`}
            onClick={shown ? (e) => openImageViewerFrom(e.currentTarget) : undefined}
            onLoad={reveal.onLoad()}
            onError={reveal.onError(() => setFailedSrc(src))}
          />
        </span>
        {labelBadge}
      </div>
      <figcaption className="flex flex-col gap-1.5 px-3 py-2.5 text-sm text-muted">
        {meta}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1" data-testid="image-actions">
          {leftActions ? (
            <div className="flex flex-wrap items-center gap-1" data-testid="image-actions-compose">
              {taggable ? (
                <>
                  <button
                    type="button"
                    onClick={() => tagImage(img, { edit: true })}
                    className={CARD_BUTTON.ghost}
                    title={t("cards.image.editTitle", "Edit @{{label}}", { label })}
                  >
                    <PencilLine className="h-3.5 w-3.5" aria-hidden /> {t("common:actions.edit", "Edit")}
                  </button>
                  <button
                    type="button"
                    onClick={() => tagImage(img, { edit: false })}
                    className={CARD_BUTTON.ghost}
                    title={t("cards.image.useTitle", "Tag @{{label}} in your message", { label })}
                  >
                    <AtSign className="h-3.5 w-3.5" aria-hidden /> {t("cards.image.use", "Use")}
                  </button>
                </>
              ) : null}
              {canAct ? <PhotoActions label={label} disabled={Boolean(running)} onSend={(text) => trySend(text, { attachments: [{ asset_id: data.asset_id, label, preview: src, name: `@${label}` }] })} /> : null}
            </div>
          ) : null}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1" data-testid="image-actions-media">
            {canReact ? (
              <>
                <ImageReaction assetId={data.asset_id} onFeedback={imageFeedback} />
                <span className="mx-1 h-5 w-px bg-line" aria-hidden />
              </>
            ) : null}
            <MediaResultActions
              src={src}
              kind="image"
              className={CARD_BUTTON.icon}
              onDownloaded={canReact ? () => Promise.resolve(imageFeedback(data.asset_id, "download")).catch(() => {}) : undefined}
              // A stored picture with a label: pasted back into the chat box it is tagged (@imgN), not uploaded again.
              onImageCopying={mode === "synced" && data.asset_id && label ? (png) => rememberCopiedImage({ asset_id: data.asset_id, label, src }, png) : undefined}
            />
            {studioHref ? (
              <a href={studioHref} className={CARD_BUTTON.icon} title={t("cards.image.openInStudio", "Open in studio")} aria-label={t("cards.image.openInStudio", "Open in studio")} data-testid="open-in-studio">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            ) : null}
          </div>
        </div>
      </figcaption>
      {showVersions ? <VersionStrip assetId={data.asset_id} load={media.assetVersions} /> : null}
      <CardSendNotice notice={sendNotice} />
    </CardShell>
  );
}
