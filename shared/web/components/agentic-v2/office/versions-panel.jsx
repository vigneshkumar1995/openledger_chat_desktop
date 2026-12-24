"use client";

/**
 * Versions (R2 O1/O4): every version in the chain, newest first. Picking
 * one shows it read-only (`renderPreview(spec)`); "Restore this version"
 * makes a new version copied from it.
 */

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BUTTON, StatusBadge } from "../cards/card-shell";

const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

export function VersionsPanel({ api, versions, current, dirty, onRestore, onOpen, renderPreview }) {
  const { t } = useTranslation("agents");
  const [picked, setPicked] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const list = [...versions].sort((a, b) => b.version - a.version);

  useEffect(() => {
    if (!picked) return undefined;
    let alive = true;
    const forId = picked.id;
    api
      .getEditableDocument(forId)
      .then((d) => alive && setPreview(d?.spec ? { id: forId, spec: d.spec } : { id: forId, error: t("office.versions.cantShow", "This version can't be shown.") }))
      .catch(() => alive && setPreview({ id: forId, error: t("office.versions.loadFailed", "Could not load this version.") }));
    return () => {
      alive = false;
    };
  }, [api, picked, t]);

  async function restore() {
    setBusy(true);
    const ok = await onRestore(picked.version);
    setBusy(false);
    setConfirm(false);
    if (ok) setPicked(null);
  }

  return (
    <div className="flex flex-col gap-3" data-testid="versions-panel">
      {list.length === 0 ? <p className="text-xs text-faint">{t("office.versions.loading", "Loading versions…")}</p> : null}
      <ol className="flex flex-col gap-1">
        {list.map((v) => (
          <li key={v.id}>
            <button
              type="button"
              onClick={() => (v.version === current ? setPicked(null) : setPicked(v))}
              aria-current={v.version === current ? "true" : undefined}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-selected ${picked?.id === v.id ? "bg-selected" : ""}`}
              data-testid="version-item"
            >
              <span className="font-medium text-ink">{t("office.versions.versionN", "Version {{version}}", { version: v.version })}</span>
              {v.version === current ? <StatusBadge tone="accent">{t("office.versions.open", "Open")}</StatusBadge> : null}
              <span className="ml-auto text-[11px] text-faint">
                {v.source === "editor" ? t("office.versions.edited", "Edited") : t("office.versions.byAgent", "By the agent")} · {when(v.created_at)}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {picked ? (
        <div className="rounded-xl border border-line bg-canvas p-2" data-testid="version-preview">
          <p className="mb-2 text-xs font-medium text-muted">{t("office.versions.versionN", "Version {{version}}", { version: picked.version })}</p>
          {preview?.id !== picked.id ? (
            <p className="text-xs text-faint">
              <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden /> {t("office.common.loading", "Loading…")}
            </p>
          ) : preview.error ? (
            <p className="text-xs text-danger">{preview.error}</p>
          ) : (
            <div className="max-h-80 overflow-y-auto">{renderPreview(preview.spec)}</div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {confirm ? (
              <>
                <span className="w-full text-xs text-muted">{dirty ? t("office.versions.restoreConfirmDirty", "Your unsaved changes will be dropped. This makes a new version copied from version {{version}}.", { version: picked.version }) : t("office.versions.restoreConfirm", "This makes a new version copied from version {{version}}.", { version: picked.version })}</span>
                <button type="button" className={BUTTON.primary} onClick={restore} disabled={busy} data-testid="restore-confirm">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null} {t("office.versions.restore", "Restore")}
                </button>
                <button type="button" className={BUTTON.ghost} onClick={() => setConfirm(false)}>
                  {t("office.common.cancel", "Cancel")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className={BUTTON.secondary} onClick={() => setConfirm(true)} data-testid="restore-version">
                  {t("office.versions.restoreThis", "Restore this version")}
                </button>
                {onOpen ? (
                  <button type="button" className={BUTTON.ghost} onClick={() => onOpen(picked.id)}>
                    {t("office.versions.openIt", "Open it")}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
