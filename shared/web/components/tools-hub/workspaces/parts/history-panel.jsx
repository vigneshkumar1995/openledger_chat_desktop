"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlignLeft, ArrowLeft, AudioLines, Clock, CornerUpLeft, FileText, Film, History as HistoryIcon, ImageIcon, Sparkles, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HoverTooltip } from "@/components/chat/hover-tooltip";
import { msg, tm } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";
import { groupByDay, timeAgo } from "@/lib/tools-hub/client/history";

const USE_PROMPT = msg("tools:history.usePrompt.label", "Reuse the input");
const USE_PROMPT_TIP = msg("tools:history.usePrompt.hint", "Put this input and its settings back in the form, ready to generate again.");
/** The English, for the tests that pin it. */
export const USE_PROMPT_LABEL = USE_PROMPT.defaultValue;
export const USE_PROMPT_HINT = USE_PROMPT_TIP.defaultValue;

const KIND_ICON = Object.freeze({ image: ImageIcon, audio: AudioLines, video: Film, file: FileText, agent: Sparkles, text: AlignLeft });
const NAV_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

/* One whole sentence per kind of upload, so each language words it its own way. */
const UPLOAD_AGAIN = Object.freeze({
  image: msg("tools:history.uploadAgain.image", "Add your photo again before you generate."),
  audio: msg("tools:history.uploadAgain.audio", "Add your recording again before you generate."),
  video: msg("tools:history.uploadAgain.video", "Add your video again before you generate."),
  file: msg("tools:history.uploadAgain.file", "Add your file again before you generate."),
});
const isEmptyUpload = (v) => (Array.isArray(v) ? v.length === 0 : !v);

/** Tools that need an upload say so next to "Use this prompt": history never keeps the file itself. */
/** `t`: the component's t() when it renders the note; tx() in an event handler. */
export function uploadReminder(fields, t = tx) {
  const field = fields.find((f) => f.required && UPLOAD_AGAIN[f.type]);
  return field ? tm(t, UPLOAD_AGAIN[field.type]) : null;
}

/** What "Use this prompt" confirms, given the form as it is now (uploads are left as they are). */
export function restoredMessage(fields, values, t = tx) {
  const note = uploadReminder(fields, t);
  const missing = note && fields.some((f) => f.required && UPLOAD_AGAIN[f.type] && isEmptyUpload(values?.[f.id]));
  return missing ? t("tools:history.restoredNeedsUpload", "Prompt is back in the form. {{note}}", { note }) : t("tools:history.restored", "Prompt and settings are back in the form.");
}

/** "Today", "Yesterday", "Earlier" (groupByDay's labels) in the reader's language. */
const dayLabel = (t, label) =>
  label === "Today" ? t("tools:history.day.today", "Today") : label === "Yesterday" ? t("tools:history.day.yesterday", "Yesterday") : label === "Earlier" ? t("tools:history.day.earlier", "Earlier") : label;

/** The History button at the top right of the form card. */
export function HistoryButton({ count, onOpen, buttonRef }) {
  const { t } = useTranslation("tools");
  return (
    <div className="ws-card-head">
      <button ref={buttonRef} type="button" className="ws-btn ws-btn-sm ws-hist-open" onClick={onOpen} aria-label={count ? t("tools:history.buttonAria", "History, {{n}} saved", { n: count }) : t("tools:history.buttonAriaEmpty", "History, nothing saved yet")}>
        <Clock className="h-4 w-4" aria-hidden />
        {t("tools:history.button", "History")}
        {count ? <span className="ws-hist-count">{count}</span> : null}
      </button>
    </div>
  );
}

/** The row's picture: the result itself for a picture on our asset store, else the kind of result. */
function Thumb({ entry }) {
  const [broken, setBroken] = useState(false);
  const kind = KIND_ICON[entry.kind] ? entry.kind : "text";
  const Icon = KIND_ICON[kind];
  const pic = kind === "image" && !broken ? entry.run?.images?.find((i) => typeof i?.url === "string" && !i.url.startsWith("data:"))?.url : null;
  return (
    <span className={`ws-hist-thumb ws-hist-thumb-${kind}`} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- a saved result served by our API */}
      {pic ? <img src={pic} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <Icon className="h-[18px] w-[18px]" />}
    </span>
  );
}

function Row({ entry, active, now, onSelect, onRemove }) {
  const { t } = useTranslation("tools");
  const meta = [timeAgo(entry.at, now, t), ...(entry.details ?? [])].join(" · ");
  return (
    <li className="ws-hist-row">
      <button type="button" className="ws-hist-item" data-id={entry.id} aria-current={active ? "true" : undefined} onClick={() => onSelect(entry)}>
        <Thumb entry={entry} />
        <span className="ws-hist-main">
          <span className="ws-hist-text">{entry.title}</span>
          <span className="ws-hist-time">{meta}</span>
        </span>
      </button>
      <button type="button" className="ws-hist-del" aria-label={t("tools:history.deleteAria", "Delete “{{title}}” from history", { title: entry.title })} onClick={() => onRemove(entry.id)}>
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
}

function Empty() {
  const { t } = useTranslation("tools");
  return (
    <div className="ws-hist-empty">
      <span className="ws-hist-empty-icon" aria-hidden>
        <HistoryIcon className="h-5 w-5" />
      </span>
      <p className="ws-hist-empty-title">{t("tools:history.emptyTitle", "No runs yet")}</p>
      <p className="ws-hist-empty-text">{t("tools:history.emptyBody", "Your recent runs will show up here. They’re kept in this browser, so you can open them again.")}</p>
    </div>
  );
}

/**
 * The recent-runs list that takes the form card's place: day sections, a picture and a
 * second line (when, and the choices made) per run, delete with Undo, Clear all with a
 * confirm step. Keys: ↑ ↓ Home End move between runs, Esc goes back to the form.
 */
export function HistoryList({ entries, activeId, now, undo = null, onBack, onSelect, onRemove, onUndo, onClear }) {
  const { t } = useTranslation("tools");
  const [confirming, setConfirming] = useState(false);
  const rootRef = useRef(null);
  const confirmShown = useRef(false);
  // Where focus goes once the list has re-rendered after a delete ({index}) or an Undo ({id}).
  const focusNext = useRef(null);

  // Opening the list puts focus on the run on screen, else the newest, else Back.
  useEffect(() => {
    const root = rootRef.current;
    const target = root?.querySelector('.ws-hist-item[aria-current="true"]') ?? root?.querySelector(".ws-hist-item") ?? root?.querySelector(".ws-hist-back");
    target?.focus({ preventScroll: true });
  }, []);

  // The button pressed is gone after a delete, an Undo or Clear all: focus moves on instead of
  // falling back to the page (where Esc and the arrow keys would stop working).
  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const root = rootRef.current;
    const items = [...(root?.querySelectorAll(".ws-hist-item") ?? [])];
    const target = want.id ? items.find((el) => el.dataset.id === want.id) : items[Math.min(want.index, items.length - 1)];
    (target ?? root?.querySelector(".ws-hist-back"))?.focus({ preventScroll: true });
  }, [entries]);

  // The Clear all question opens on Cancel (the safe answer) and gives focus back when it closes.
  useEffect(() => {
    const root = rootRef.current;
    if (confirming) {
      confirmShown.current = true;
      root?.querySelector(".ws-hist-confirm-cancel")?.focus({ preventScroll: true });
      return;
    }
    if (!confirmShown.current) return;
    confirmShown.current = false;
    (root?.querySelector(".ws-hist-clear") ?? root?.querySelector(".ws-hist-back"))?.focus({ preventScroll: true });
  }, [confirming]);

  const remove = (id) => {
    focusNext.current = { index: Math.max(0, entries.findIndex((e) => e.id === id)) };
    onRemove(id);
  };
  const restore = () => {
    if (undo) focusNext.current = { id: undo.entry.id };
    onUndo();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirming) setConfirming(false);
      else onBack();
      return;
    }
    if (!NAV_KEYS.has(e.key)) return;
    const items = [...(rootRef.current?.querySelectorAll(".ws-hist-item") ?? [])];
    const at = items.indexOf(document.activeElement);
    if (!items.length || at < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
    items[next].focus();
  };

  return (
    <div ref={rootRef} className="ws-hist" onKeyDown={onKeyDown}>
      <div className="ws-hist-head">
        <button type="button" className="ws-btn ws-btn-sm ws-hist-back" onClick={onBack} aria-label={t("tools:history.backAria", "Back to the form")}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t("common:actions.back", "Back")}
        </button>
        <h2 className="ws-hist-title">
          {t("tools:history.title", "Recent history")}
          {entries.length ? <span className="ws-hist-count">{entries.length}</span> : null}
        </h2>
        {entries.length && !confirming ? (
          <button type="button" className="ws-hist-clear" onClick={() => setConfirming(true)}>
            {t("tools:history.clearAll", "Clear all")}
          </button>
        ) : null}
      </div>
      {confirming ? (
        <div className="ws-hist-confirm" role="group" aria-label={t("tools:history.clearAria", "Clear all history")}>
          <p>
            {t("tools:history.clearConfirm", {
              count: entries.length,
              defaultValue_one: "Clear all {{count}} saved run? This can’t be undone.",
              defaultValue_other: "Clear all {{count}} saved runs? This can’t be undone.",
            })}
          </p>
          <span className="ws-hist-confirm-actions">
            <button
              type="button"
              className="ws-btn ws-btn-sm ws-hist-clear-yes"
              onClick={() => {
                setConfirming(false);
                onClear();
              }}
            >
              {t("tools:history.clearAll", "Clear all")}
            </button>
            <button type="button" className="ws-btn ws-btn-sm ws-hist-confirm-cancel" onClick={() => setConfirming(false)}>
              {t("common:actions.cancel", "Cancel")}
            </button>
          </span>
        </div>
      ) : null}
      {undo ? (
        <div className="ws-hist-undo" role="status">
          <span className="min-w-0 truncate">{t("tools:history.deleted", "Deleted “{{title}}”", { title: undo.entry.title })}</span>
          <button type="button" className="ws-hist-undo-btn" onClick={restore}>
            {t("tools:history.undo", "Undo")}
          </button>
        </div>
      ) : null}
      {entries.length === 0 ? (
        <Empty />
      ) : (
        <div className="ws-hist-scroll">
          {groupByDay(entries, now).map((g) => (
            <section key={g.label} className="ws-hist-group" aria-label={dayLabel(t, g.label)}>
              <h3 className="ws-hist-day">{dayLabel(t, g.label)}</h3>
              <ul className="ws-hist-list">
                {g.entries.map((e) => (
                  <Row key={e.id} entry={e} active={e.id === activeId} now={now} onSelect={onSelect} onRemove={remove} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The strip above a saved result in the result card. "Use this prompt" (shown when the
 * tool has a prompt) puts the run's prompt and settings back in the form; its tooltip says
 * so, and `uploadNote` adds that an upload has to be picked again.
 */
export function HistoryBanner({ entry, now, canUsePrompt = true, uploadNote = null, onUsePrompt, onClose }) {
  const { t } = useTranslation("tools");
  const hintId = useId();
  const hint = uploadNote ? `${tm(t, USE_PROMPT_TIP)} ${uploadNote}` : tm(t, USE_PROMPT_TIP);
  return (
    <div className="ws-hist-banner" role="status">
      <span className="ws-hist-banner-info">
        <span className="ws-hist-banner-icon" aria-hidden>
          <Clock className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0">
          <span className="ws-hist-banner-label">{t("tools:history.fromHistory", "From your history")}</span>
          <span className="ws-hist-banner-time"> · {timeAgo(entry.at, now, t)}</span>
        </span>
      </span>
      <span className="ws-hist-banner-actions">
        {canUsePrompt ? (
          <HoverTooltip content={hint} focusable={false}>
            <button type="button" className="ws-btn ws-btn-sm ws-btn-dk ws-hist-use" onClick={onUsePrompt} aria-describedby={hintId}>
              <CornerUpLeft className="h-4 w-4" aria-hidden />
              {tm(t, USE_PROMPT)}
            </button>
          </HoverTooltip>
        ) : null}
        <button type="button" className="ws-btn ws-btn-sm ws-hist-close" onClick={onClose} aria-label={t("tools:history.closeAria", "Close this saved result")}>
          <X className="h-4 w-4" aria-hidden />
          {t("common:actions.close", "Close")}
        </button>
      </span>
      {canUsePrompt ? (
        <span id={hintId} className="sr-only">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
