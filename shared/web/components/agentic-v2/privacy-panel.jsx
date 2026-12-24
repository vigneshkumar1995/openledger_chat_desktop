"use client";

/**
 * Agentic Chat privacy (M3, plan §3.3), shown in Settings → Privacy & data.
 * The settings come first (user, 2026-12-14): the account's Mature content
 * switch (Unfiltered answers, images, videos); how long synced chats are
 * kept (retention); "Export all my data" (a ZIP built in the background,
 * polled until its link is ready). Then where things are kept, in plain
 * words, and last "Delete all my data" behind a typed confirmation.
 */

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, Loader2, Trash2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { DATA_PATHS, DELETE_ALL_PHRASE, RETENTION_OPTIONS, cleanRetention, deleteConfirmed, pollExport } from "@/lib/agentic-v2/privacy";
import { btn, btnDanger, input } from "./modal";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { matureStatusText, useMatureSetting } from "./mature-toggle";

/**
 * `matureAllowed` false (a plan without Mature content): the switch shows off
 * and can't be changed; runs refuse Unfiltered anyway, so a stored "on" would
 * only mislead (and switch itself on after an upgrade without asking).
 */
export function AgenticPrivacyBody({ api, pollMs = 2000, onDeleted, onMatureChange, matureAllowed = true }) {
  const { t } = useTranslation("agents");
  const [retention, setRetention] = useState(undefined); // undefined = loading
  const [mature, setMature] = useState(undefined);
  /* The same save, silent age confirmation and roll-back as the top-bar switch (mature-toggle.jsx). */
  const { saving: matureSaving, status: matureSaved, change: changeMature } = useMatureSetting({ api, value: mature, setValue: setMature, onChange: onMatureChange });
  const matureProblem = matureStatusText(t, matureSaved);
  const [saved, setSaved] = useState(null); // "saved" | "error"
  const [exp, setExp] = useState({ status: "idle" }); // idle|pending|ready|failed|error
  const [typed, setTyped] = useState("");
  const [del, setDel] = useState({ status: "idle" }); // idle|deleting|done|error
  const abort = useRef(null);

  useEffect(() => {
    api
      .preferences()
      .then((p) => {
        setRetention(cleanRetention(p?.retention_days) ?? null);
        setMature(p?.mature_content === true);
      })
      .catch(() => {
        setRetention(null);
        setMature(false);
      });
    return () => abort.current?.abort();
  }, [api]);

  async function changeRetention(raw) {
    const value = cleanRetention(raw);
    if (value === undefined) return;
    const prev = retention;
    setRetention(value);
    setSaved(null);
    try {
      const out = await api.setPreferences({ retention_days: value });
      setRetention(cleanRetention(out?.retention_days) ?? null);
      setSaved("saved");
    } catch {
      setRetention(prev);
      setSaved("error");
    }
  }

  async function startExport() {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setExp({ status: "pending" });
    try {
      const out = await pollExport({ start: () => api.startExport(), status: (id) => api.exportStatus(id), intervalMs: pollMs, signal: ac.signal, onUpdate: (u) => !ac.signal.aborted && setExp(u) });
      if (!ac.signal.aborted) setExp(out);
    } catch (err) {
      if (!ac.signal.aborted) setExp({ status: "error", message: friendlyError(err, t("privacyPanel.export.failed", "The export failed. Try again.")) });
    }
  }

  async function deleteAll() {
    if (!deleteConfirmed(typed)) return;
    setDel({ status: "deleting" });
    try {
      const counts = await api.deleteAllData();
      setDel({ status: "done", counts });
      setTyped("");
      onDeleted?.(counts);
    } catch {
      setDel({ status: "error" });
    }
  }

  return (
    <div data-testid="agentic-privacy">
      <section className="mb-6" data-testid="mature-section">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="mature-label" className="mb-1 text-[15px] font-medium text-ink">
              {t("privacyPanel.mature.title", "Mature content")}
            </h3>
            <p id="mature-help" className="text-xs text-muted">
              {matureAllowed ? t("privacyPanel.mature.help", "Allow unfiltered answers and images. Videos need a Pro plan. Off by default.") : "Unfiltered answers, images and videos are part of the Pro plan."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={matureAllowed && mature === true}
            aria-labelledby="mature-label"
            aria-describedby="mature-help"
            disabled={!matureAllowed || mature === undefined || matureSaving}
            aria-busy={matureSaving}
            onClick={() => changeMature(!mature)}
            data-testid="mature-toggle"
            className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-60 ${matureAllowed && mature ? "bg-accent" : "bg-line-strong"}`}
          >
            <span aria-hidden className={`inline-block h-4 w-4 rounded-full bg-canvas shadow transition ${matureAllowed && mature ? "translate-x-4" : "translate-x-0.5"}`} />
          </button>
        </div>
        {matureSaved === "saved" ? <span className="text-xs text-faint">{t("privacyPanel.saved", "Saved")}</span> : null}
        {matureProblem ? <span className="text-xs text-danger" role="alert">{matureProblem}</span> : null}
      </section>

      <section className="mb-6 border-t border-line pt-5">
        <h3 className="mb-1 text-[15px] font-medium text-ink">{t("privacyPanel.retention.title", "Keep synced chats for")}</h3>
        <p className="mb-2 text-xs text-muted">{t("privacyPanel.retention.help", "Older chats, with their files and generated pictures and videos, are deleted every night. Pinned chats and project files are kept.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          {/* Native select, browser arrow removed (appearance-none) and drawn
              inside the box instead: the default one sat on the rounded edge. */}
          <span className="relative inline-flex shrink-0">
            <select
              aria-label={t("privacyPanel.retention.title", "Keep synced chats for")}
              data-testid="retention"
              disabled={retention === undefined}
              value={retention === undefined ? "" : retention === null ? "forever" : String(retention)}
              onChange={(e) => changeRetention(e.target.value)}
              className="w-full cursor-pointer appearance-none rounded-lg border border-line bg-canvas py-1 pl-2.5 pr-8 text-sm text-ink transition-colors hover:border-line-strong focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {RETENTION_OPTIONS.map((o) => (
                <option key={o.label} value={o.value === null ? "forever" : String(o.value)}>
                  {o.label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" strokeWidth={1.8} />
          </span>
          {saved === "saved" ? <span className="text-xs text-faint">{t("privacyPanel.saved", "Saved")}</span> : null}
          {saved === "error" ? <span className="text-xs text-danger">{t("privacyPanel.saveFailed", "Could not save. Try again.")}</span> : null}
        </div>
      </section>

      <section className="mb-6 border-t border-line pt-5">
        <h3 className="mb-1 text-[15px] font-medium text-ink">{t("privacyPanel.export.title", "Export all my data")}</h3>
        <p className="mb-2 text-xs text-muted">{t("privacyPanel.export.help", "A ZIP with your synced chats, memory, assistants, projects, files and generated media. Chats kept only on this device are not included.")}</p>
        <div className="flex flex-wrap items-center gap-2" data-testid="export-status" data-status={exp.status}>
          {exp.status === "ready" ? (
            <a href={exp.url} className={btn} rel="noopener noreferrer" data-testid="export-download">
              <Download className="h-3.5 w-3.5" aria-hidden /> {t("privacyPanel.export.download", "Download ZIP")}
            </a>
          ) : (
            <button type="button" className={btn} onClick={startExport} disabled={exp.status === "pending"} data-testid="export-start">
              {exp.status === "pending" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" aria-hidden />}
              {exp.status === "pending" ? t("privacyPanel.export.preparing", "Preparing your export…") : t("privacyPanel.export.start", "Export")}
            </button>
          )}
          {exp.status === "ready" ? <span className="text-xs text-faint">{t("privacyPanel.export.linkExpiry", "The link works for an hour.")}</span> : null}
          {exp.status === "failed" || exp.status === "error" ? <span className="text-xs text-danger">{exp.message || t("privacyPanel.export.failed", "The export failed. Try again.")}</span> : null}
        </div>
      </section>

      <section className="mb-6 border-t border-line pt-5">
        <h3 className="mb-2 text-[15px] font-medium text-ink">{t("privacyPanel.paths.title", "Where your chats are kept")}</h3>
        <dl className="flex flex-col gap-2" data-testid="data-paths">
          {DATA_PATHS.map((d) => (
            <div key={d.id}>
              <dt className="text-sm font-medium text-ink">{d.title}</dt>
              <dd className="text-xs text-muted">{d.body}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted" data-testid="media-storage">
          {t(
            "privacyPanel.paths.media",
            "Pictures and videos in synced chats are saved to your account, except ones made with end-to-end encrypted models. In chats kept on this device they stay in this browser, and Temporary chats aren't saved to your history.",
          )}
        </p>
      </section>

      <section className="border-t border-line pt-5">
        <h3 className="mb-1 text-[15px] font-medium text-danger">{t("privacyPanel.delete.title", "Delete all my data")}</h3>
        <p className="mb-2 text-xs text-muted">
          <Trans
            t={t}
            i18nKey="privacyPanel.delete.help"
            defaults="Deletes every synced chat, memory note, assistant, project, file and generated picture or video. This can’t be undone. Type <b>{{phrase}}</b> to confirm."
            values={{ phrase: DELETE_ALL_PHRASE }}
            components={{ b: <strong className="text-ink" /> }}
          />
        </p>
        {del.status === "done" ? (
          <p className="text-sm text-ink" data-testid="delete-done">
            {t("privacyPanel.delete.done", "All your data was deleted.")}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${input} max-w-xs`} aria-label={t("privacyPanel.delete.inputAria", "Type the confirmation")} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={DELETE_ALL_PHRASE} data-testid="delete-confirm-input" />
            <button type="button" className={btnDanger} disabled={!deleteConfirmed(typed) || del.status === "deleting"} onClick={deleteAll} data-testid="delete-all">
              {del.status === "deleting" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />} {t("privacyPanel.delete.button", "Delete everything")}
            </button>
            {del.status === "error" ? <span className="text-xs text-danger">{t("privacyPanel.delete.failed", "Could not delete. Try again.")}</span> : null}
          </div>
        )}
      </section>
    </div>
  );
}
