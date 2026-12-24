"use client";

/** Pick a picture from the library (R2 O1/O4): the user's ready images, newest first. */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { assetSrc, assetTitle } from "@/lib/agentic-v2/library";
import { Modal, btn } from "../modal";

export function PicturePicker({ api, onPick, onClose }) {
  const { t } = useTranslation("agents");
  const [assets, setAssets] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .listMediaAssets({ kind: "image" })
      .then((r) => {
        if (!alive) return;
        setAssets(r.assets.filter((a) => a.kind === "image" || !a.kind));
        setCursor(r.next_cursor);
      })
      .catch(() => {
        if (!alive) return;
        setAssets([]);
        setError(t("office.picturePicker.loadFailed", "Could not load your pictures. Try again."));
      });
    return () => {
      alive = false;
    };
  }, [api, t]);

  async function loadMore() {
    setMore(true);
    try {
      const r = await api.listMediaAssets({ kind: "image", cursor });
      setAssets((cur) => [...(cur || []), ...r.assets]);
      setCursor(r.next_cursor);
    } catch {
      setError(t("office.picturePicker.loadMoreFailed", "Could not load more. Try again."));
    } finally {
      setMore(false);
    }
  }

  return (
    <Modal title={t("office.picturePicker.title", "Pick a picture")} onClose={onClose} testId="picture-picker" wide>
      {error ? (
        <p role="alert" className="mb-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {assets === null ? (
        <p className="py-8 text-center text-sm text-faint">
          <Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden /> {t("office.common.loading", "Loading…")}
        </p>
      ) : assets.length === 0 ? (
        <p className="py-8 text-center text-sm text-faint">{t("office.picturePicker.empty", "No pictures in your library yet. Make or upload one in Agentic Chat first.")}</p>
      ) : (
        <ul className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {assets.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onPick(a.id)} className="block aspect-square w-full overflow-hidden rounded-lg border border-line bg-sunken hover:border-accent focus-visible:border-accent" aria-label={t("office.picturePicker.use", "Use {{name}}", { name: assetTitle(a) })} data-testid="picker-item">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed redirect */}
                <img src={assetSrc(a.id)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <div className="mt-3 text-center">
          <button type="button" className={btn} onClick={loadMore} disabled={more}>
            {more ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} {t("office.picturePicker.loadMore", "Load more")}
          </button>
        </div>
      ) : null}
    </Modal>
  );
}
