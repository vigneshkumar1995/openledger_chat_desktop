"use client";

/**
 * Photo styles (/agentic-chat/styles, `?tab=video` for Photo to video): a
 * grid of looks and motions. Tapping one asks for a picture (upload one,
 * or pick a recent one from the Library), then opens a new chat with the
 * picture attached and the message sent — a style goes straight to the
 * agent; a video gets the usual approval card first, so nothing is
 * charged without the user's say-so.
 *
 * The chat sends by itself only because this page armed a one-time nonce
 * in this tab (lib/agentic-v2/style-launch.js); a link from anywhere else
 * only fills the message box.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { GALLERY_TABS } from "@/lib/agentic-v2/photo-styles";
import { armStyleLaunch, styleLaunchHref } from "@/lib/agentic-v2/style-launch";
import { assetSrc } from "@/lib/agentic-v2/library";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { MAX_IMAGE_BYTES, imageType, isImageFile, uploadErrorText } from "@/lib/agentic-v2/files";
import { prepareImage } from "@/lib/agentic-v2/image-prepare";
import { Modal, btnPrimary } from "./modal";
import { ToolIcon } from "./tool-icons";
import { V2Page } from "./v2-page";


function initialTab() {
  if (typeof window === "undefined") return "styles";
  try {
    return new URLSearchParams(window.location.search).get("tab") === "video" ? "video" : "styles";
  } catch {
    return "styles";
  }
}

export function StylesScreen({ repo: injectedRepo, skipGates = false, navigate, tab: injectedTab }) {
  const { t } = useTranslation("agents");
  const repo = useMemo(() => injectedRepo || createStudioRepository(), [injectedRepo]);
  const [tab, setTab] = useState(() => injectedTab || initialTab());
  const [chosen, setChosen] = useState(null); // {kind, item}
  const current = GALLERY_TABS.find((g) => g.id === tab) || GALLERY_TABS[0];
  const go = useCallback(
    (href) => {
      if (navigate) return navigate(href);
      window.location.assign(href);
    },
    [navigate],
  );
  /** The picture is ready: arm the one-time auto-send, then open the new chat. */
  const launch = (assetId) => {
    if (!chosen) return;
    const target = { assetId, kind: chosen.kind, id: chosen.item.id };
    const href = styleLaunchHref(target);
    if (!href) return;
    armStyleLaunch(target);
    go(href);
  };
  const selectTab = (id) => {
    setTab(id);
    try {
      window.history.replaceState(window.history.state, "", id === "video" ? "?tab=video" : window.location.pathname);
    } catch {
      /* ignore */
    }
  };
  return (
    <V2Page
      title={tab === "video" ? t("stylesScreen.video.title", "Photo to video") : t("stylesScreen.styles.title", "Photo styles")}
      subtitle={tab === "video" ? t("stylesScreen.video.subtitle", "Bring a photo to life. You see the price and approve before the video is made.") : t("stylesScreen.styles.subtitle", "Turn a photo into a new look. Same people, same pose, a new style.")}
      skipGates={skipGates}
      testId="styles-screen"
    >
      <div className="mb-5 flex flex-wrap gap-1.5" role="tablist" aria-label={t("stylesScreen.gallery.aria", "Gallery")}>
        {GALLERY_TABS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={tab === g.id}
            onClick={() => selectTab(g.id)}
            className={`rounded-full border px-3 py-1 text-xs transition ${tab === g.id ? "border-transparent bg-selected text-ink" : "border-line text-muted hover:text-ink"}`}
            data-testid={`styles-tab-${g.id}`}
          >
            {g.name} <span className="text-faint">{g.items.length}</span>
          </button>
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="styles-grid">
        {current.items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setChosen({ kind: current.kind, item })}
              className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-raised text-left transition hover:border-accent focus-visible:border-accent"
              data-testid="style-card"
              data-kind={current.kind}
              data-id={item.id}
            >
              <span className="grid aspect-[4/3] w-full place-items-center" style={{ background: item.art }} aria-hidden>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-black/35 text-white">
                  <ToolIcon name={item.icon} className="h-5 w-5" />
                </span>
              </span>
              <span className="flex flex-col gap-0.5 p-3">
                <span className="text-sm font-medium text-ink">{item.title}</span>
                <span className="text-xs leading-snug text-muted">{item.blurb}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-xs text-faint">
        {tab === "video"
          ? t("stylesScreen.video.note", "Videos are 5 seconds and follow your photo's shape. The chat shows the price first; nothing is made until you approve.")
          : t("stylesScreen.styles.note", "Faces stay recognisable and no text or watermark is added. Each style makes one new picture in a new chat.")}
      </p>
      {chosen ? <PhotoChooser repo={repo} chosen={chosen} onClose={() => setChosen(null)} onReady={launch} /> : null}
    </V2Page>
  );
}

/** "Upload a photo" or one of your recent pictures (the Library's ready images). */
export function PhotoChooser({ repo, chosen, onClose, onReady, intro }) {
  const { t } = useTranslation("agents");
  const [library, setLibrary] = useState(() => ({ state: repo?.listLibraryImages ? "loading" : "ready", assets: [] }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    repo?.listLibraryImages?.({ limit: 24 })
      .then((r) => alive.current && setLibrary({ state: "ready", assets: r?.assets || [] }))
      .catch(() => alive.current && setLibrary({ state: "error", assets: [] }));
    return () => {
      alive.current = false;
    };
  }, [repo]);

  async function upload(file) {
    if (!file) return;
    setError(null);
    if (!isImageFile(file)) return setError(t("photoChooser.error.notImage", "Pick a photo (JPEG, PNG, WebP or GIF)."));
    if (!repo?.uploadImage) return setError(t("photoChooser.error.unavailable", "Uploading isn't available right now."));
    setBusy(true);
    try {
      // Over 6 MB or 4096 px: shrunk here, not refused.
      let ready;
      try {
        ({ file: ready } = await prepareImage(file, { synced: true }));
      } catch (err) {
        if (alive.current) setError(err?.userMessage || t("photoChooser.error.unreadable", "That photo couldn't be opened. Try another one."));
        return;
      }
      const r = await repo.uploadImage(ready, { mime: imageType(ready) });
      if (!r?.asset_id) throw new Error("no asset");
      if (alive.current) onReady(r.asset_id);
    } catch (err) {
      if (alive.current) setError(uploadErrorText(err, { name: file.name, kind: "image", maxBytes: MAX_IMAGE_BYTES }));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const video = chosen.kind === "motion";
  return (
    <Modal title={t("photoChooser.title", "{{style}}: pick a photo", { style: chosen.item.title })} onClose={onClose} testId="photo-chooser">
      <p className="mb-3 text-sm text-muted">
        {intro || (video ? t("photoChooser.intro.video", "We'll open a new chat and show you the price. The video is made only after you approve.") : t("photoChooser.intro.style", "We'll open a new chat and restyle your photo straight away."))}
      </p>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        data-testid="photo-chooser-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          upload(f);
        }}
      />
      <button type="button" className={`${btnPrimary} w-full justify-center py-2 text-sm`} disabled={busy} onClick={() => fileRef.current?.click()} data-testid="photo-chooser-upload">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
        {busy ? t("photoChooser.uploading", "Uploading…") : t("photoChooser.upload", "Upload a photo")}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-xs text-danger" data-testid="photo-chooser-error">
          {error}
        </p>
      ) : null}
      <h3 className="mb-2 mt-4 text-xs font-medium text-muted">{t("photoChooser.recent.title", "Or pick a recent picture")}</h3>
      {library.state === "loading" ? (
        <p className="py-3 text-xs text-faint" data-testid="photo-chooser-loading">
          {t("photoChooser.recent.loading", "Loading your pictures…")}
        </p>
      ) : library.state === "error" ? (
        <p className="py-3 text-xs text-danger" data-testid="photo-chooser-library-error">
          {t("photoChooser.recent.error", "Could not load your pictures. You can still upload one.")}
        </p>
      ) : library.assets.length ? (
        <ul className="grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto sm:grid-cols-4" aria-label={t("photoChooser.recent.aria", "Your recent pictures")}>
          {library.assets.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onReady(a.id)}
                className="block w-full overflow-hidden rounded-lg border border-line transition hover:border-accent disabled:opacity-50"
                title={a.prompt || t("photoChooser.recent.picture", "Picture")}
                data-testid="photo-chooser-recent"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- proxied asset */}
                <img src={assetSrc(a.id)} alt={a.prompt ? t("photoChooser.recent.alt", "Picture: {{prompt}}", { prompt: a.prompt }) : t("photoChooser.recent.altEmpty", "Your picture")} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-3 text-xs text-faint" data-testid="photo-chooser-empty">
          {t("photoChooser.recent.empty", "No pictures yet. Upload one to start.")}
        </p>
      )}
    </Modal>
  );
}
