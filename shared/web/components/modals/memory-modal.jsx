/**
 * Memory — manage the browser-local memory store.
 * ------------------------------------------------------------------
 * Venice-style: every memory lives in this browser's IndexedDB (see
 * lib/memory). All the state, effects and handlers live in `MemoryPanel`,
 * which has no opinion about width or how it's framed; `MemoryModal` is
 * just chrome (backdrop + header + scroll container) around it, used as
 * a standalone dialog. `MemoryPanel` is also mounted directly as a tab
 * inside SettingsModal — same component, same logic, no duplication.
 */

"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { useIsClient } from "@/lib/use-is-client";
import { SHEET_TALL, sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";
import { X, Trash2, Plus, Brain, FileText, Upload } from "lucide-react";
import {
  listMemories,
  addManualMemory,
  removeMemory,
  setMemoryEnabled,
  clearAllMemories,
  listFiles,
  uploadFile,
  removeFile,
  setFileEnabled,
} from "@/lib/memory/store";
import {
  refreshMemorySettings,
  patchMemorySetting,
  useMemorySettings,
} from "@/lib/memory/settings-store";
import { ACCEPTED_FILE_ACCEPT_ATTR, MAX_FILE_BYTES } from "@/lib/memory/constants";
import { scopeFor } from "@/lib/memory/policy";
import { ConfirmDialog } from "@/components/chat/confirm-dialog";
import { relativeTime } from "@/lib/feed/adapt";
import {
  Chip,
  EmptyState,
  IconAction,
  NoteList,
  NoteRow,
  PageHeader,
  SectionHeader,
  SettingGroup,
  SettingRow,
  buttonPrimary,
  buttonSecondary,
  linkDanger,
  textInput,
} from "./settings-ui";

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  // No trailing ".0": the style guide asks for "10 MB", not "10.0 MB".
  const mb = bytes / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

/**
 * One qualitative line for the last background pass, or "" before the
 * first one has ever run. Deliberately never shows `detail` verbatim for
 * an error - that field exists for debugging, not as user-facing text,
 * so an error only ever reads "Last attempt failed".
 *
 * ⚠️ DEPENDS ON A FORCED RE-READ ON MOUNT. The write this reflects
 * (lib/memory/store.js's recordStatus) goes straight through patchSettings,
 * the same path another browser tab's write would take - not through
 * patchMemorySetting - so useMemorySettings only ever sees it via an
 * actual IndexedDB re-read, never from the settings-store's in-memory
 * cache. That's why this panel's mount effect calls
 * refreshMemorySettings(), not the cached loadMemorySettings() - without
 * that, reopening this panel in a tab that already loaded settings once
 * would keep showing whatever was true at that first load, forever.
 */
function describeStatus(status, { noneLabel, t }) {
  if (!status || !status.at) return noneLabel;
  const when = relativeTime(new Date(status.at).toISOString());
  switch (status.outcome) {
    case "added":
    case "updated":
      return t("app:memory.status.saved", "Last checked {{when}} — {{detail}}.", {
        when,
        detail: status.detail || t("app:memory.status.savedDefault", "saved something new"),
      });
    case "skipped":
      return t("app:memory.status.skipped", "Last checked {{when}} — nothing new.", { when });
    case "error":
      return t("app:memory.status.error", "Last attempt failed {{when}}.", { when });
    default:
      return noneLabel;
  }
}

/**
 * The switch itself.
 *
 * ⚠️ EXPORTED, because the chat header reuses it (components/chat/
 * memory-toggle.jsx). Two switches for the same setting drawn by two
 * different components would drift apart the first time either was
 * restyled.
 *
 * `role="switch"` + `aria-checked` rather than a bare button: without
 * them a screen reader announces "button" and says nothing about
 * whether the thing is on, which is the only information it carries.
 * Extra props pass through for the same reason — inside the panel a
 * heading names each row, in the header nothing does.
 */
export function Toggle({ checked, onChange, disabled = false, ...rest }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      {...rest}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface motion-reduce:transition-none ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      } ${checked ? "bg-accent" : "bg-selected shadow-[inset_0_0_0_0.0625rem_var(--border-default)]"}`}
    >
      <span
        aria-hidden
        className={`absolute left-0 top-0.5 size-5 rounded-full transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none ${
          checked
            ? "translate-x-[1.375rem] bg-on-accent shadow-[0_0.0625rem_0.125rem_rgba(0,0,0,0.25)]"
            : "translate-x-[0.125rem] bg-surface shadow-[0_0.0625rem_0.125rem_rgba(0,0,0,0.2),0_0_0_0.03125rem_rgba(0,0,0,0.06)] dark:bg-muted"
        }`}
      />
    </button>
  );
}

/**
 * All memory UI + behavior, framing-agnostic. Loads on mount, so it works
 * whether it's mounted by opening a modal or by switching to a settings tab.
 * @param {{ heading?: string }} props  pass a heading when there's no modal
 *   title bar already showing "Memory" (e.g. inside SettingsModal).
 */
export function MemoryPanel({ heading }) {
  const { t } = useTranslation("app");
  const [memories, setMemories] = useState([]);
  /**
   * ⚠️ FROM THE STORE, NOT useState. This panel is no longer the only
   * thing showing these switches — the chat header carries "Use
   * memory" too — and a local copy means whichever control was flipped
   * is right while the other keeps showing what it read on mount. See
   * lib/memory/settings-store.js.
   */
  const settings = useMemorySettings();
  /**
   * ⚠️ null UNTIL RESOLVED, NEVER A HARDCODED FALLBACK. Memory used to be
   * one shared pool (the constant "chat") for every account that ever
   * used this browser - this panel is exactly where that cross-account
   * leak was most visible (listing, adding, deleting someone else's
   * memories). scopeFor() (lib/memory/policy.js) now resolves the real
   * per-account pool, mirroring chat history's own scoping - while it's
   * still resolving (null), every list/add/delete action below is a
   * deliberate no-op rather than guessing.
   */
  const [scope, setScope] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [files, setFiles] = useState([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState("");
  const [fileNotice, setFileNotice] = useState("");
  const [confirmingClearAll, setConfirmingClearAll] = useState(false);
  const fileInputRef = useRef(null);

  const refresh = useCallback(async (s) => {
    const target = s || scope;
    if (!target) return;
    const [m, f] = await Promise.all([listMemories(target), listFiles(target)]);
    setMemories(m);
    setFiles(f);
  }, [scope]);

  useEffect(() => {
    let alive = true;
    (async () => {
      // Resolved fresh on every mount, same reasoning as
      // refreshMemorySettings() just below: an account switch while this
      // panel was last closed must never leave it showing a stale scope.
      const s = await scopeFor({});
      if (!alive) return;
      setScope(s);

      // Async load from IndexedDB — state is only set after the await, so
      // this is not a synchronous setState-in-effect.
      //
      // ⚠️ refreshMemorySettings, NOT loadMemorySettings. This panel is
      // where someone comes specifically to see what a background pass
      // just did (lastExtractionStatus/lastSummaryStatus) - a cached read
      // would keep showing whatever the settings-store last had at FIRST
      // load in this tab, since recordStatus (lib/memory/store.js) writes
      // straight to IndexedDB without going through patchMemorySetting and
      // so never updates that cache on its own. Opening this panel must
      // force the real re-read, the same one a tab regaining focus gets.
      refreshMemorySettings();
      if (!s) return;
      const [m, f] = await Promise.all([listMemories(s), listFiles(s)]);
      if (!alive) return;
      setMemories(m);
      setFiles(f);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // The store does the optimistic update and the write-through, so
  // both doors to this setting behave identically.
  const patchSetting = (key, value) => patchMemorySetting(key, value);

  const onAdd = async () => {
    const text = draft.trim();
    if (!text || busy || !scope) return;
    setBusy(true);
    setError("");
    try {
      await addManualMemory(text, scope);
      setDraft("");
      await refresh();
    } catch (e) {
      setError(e?.message || t("memory.errors.save", "Could not save that memory."));
    } finally {
      setBusy(false);
    }
  };

  const onToggleRow = async (id, enabled) => {
    await setMemoryEnabled(id, enabled);
    await refresh();
  };

  const onDelete = async (id) => {
    await removeMemory(id);
    await refresh();
  };

  /**
   * ⚠️ A REAL DIALOG, NOT window.confirm(). This was the last
   * native prompt in the app: it ignores the theme, says the origin's
   * hostname instead of the product's name, and places its own buttons
   * — so the one destructive action here looked nothing like the three
   * identical confirmations in Settings → Storage, the sidebar and the
   * thread. The shared component is the same one those use.
   */
  const onClearAll = () => setConfirmingClearAll(true);

  const clearAll = async () => {
    try {
      if (scope) await clearAllMemories(scope);
      await refresh();
    } finally {
      // Closed either way: a failure must not leave the dialog hanging
      // over a list that may or may not have changed.
      setConfirmingClearAll(false);
    }
  };

  const onPickFile = () => fileInputRef.current?.click();

  const onFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file || fileBusy || !scope) return;
    setFileBusy(true);
    setFileError("");
    setFileNotice("");
    try {
      const { file: saved, truncated } = await uploadFile(file, scope);
      setFileNotice(
        truncated
          ? t("memory.files.savedTruncated", "Saved \"{{name}}\". This document exceeds the size limit, so only the first part was added to your memory.", { name: saved.name })
          : t("memory.files.saved", "Saved \"{{name}}\" ({{count}} chunks).", { name: saved.name, count: saved.chunkCount }),
      );
      await refresh();
    } catch (err) {
      setFileError(err?.message || t("memory.errors.file", "Could not add that file."));
    } finally {
      setFileBusy(false);
    }
  };

  const onToggleFile = async (id, enabled) => {
    await setFileEnabled(id, enabled);
    await refresh();
  };

  const onDeleteFile = async (id) => {
    await removeFile(id);
    await refresh();
  };

  return (
    <div className="space-y-8">
      {heading ? <PageHeader title={heading} /> : null}

      <p className="text-[13px] text-muted">
        {t("memory.intro", "Your memory is stored in this browser. It does not sync across devices. Clearing your browser data may delete it.")}
      </p>

      {settings && (
        <SettingGroup>
          <SettingRow
            title={t("memory.settings.extract.title", "Save memories from chats")}
            description={
              <>
                <p>{t("memory.settings.extract.description", "Automatically save useful details about you as you chat.")}</p>
                {/* shouldExtract (lib/memory/policy.js) also needs memoryEnabled, so this switch alone saves nothing. */}
                {!settings.memoryEnabled && (
                  <p className="mt-1 text-[12px] text-muted/80">{t("memory.settings.extract.needsMemory", "Turn on “Use memory” below to save memories.")}</p>
                )}
                {settings.extractionEnabled && (
                  <div className="mt-2 space-y-0.5 text-[12px] text-muted/80">
                    <p>{t("memory.settings.extract.facts", "Facts: {{status}}", { status: describeStatus(settings.lastExtractionStatus, { noneLabel: t("memory.status.none", "Nothing checked yet."), t }) })}</p>
                    <p>{t("memory.settings.extract.recaps", "Conversation recaps: {{status}}", { status: describeStatus(settings.lastSummaryStatus, { noneLabel: t("memory.status.none", "Nothing checked yet."), t }) })}</p>
                  </div>
                )}
              </>
            }
          >
            <Toggle
              checked={settings.extractionEnabled}
              disabled={!settings.memoryEnabled}
              onChange={(v) => patchSetting("extractionEnabled", v)}
              aria-label={t("memory.settings.extract.title", "Save memories from chats")}
            />
          </SettingRow>
          <SettingRow title={t("memory.settings.use.title", "Use memory")} description={t("memory.settings.use.description", "Allow the assistant to use your saved memories in new chats.")}>
            <Toggle checked={settings.memoryEnabled} onChange={(v) => patchSetting("memoryEnabled", v)} aria-label={t("memory.settings.use.title", "Use memory")} />
          </SettingRow>
          <SettingRow
            title={t("memory.settings.share.title", "Share memory with external models")}
            description={t("memory.settings.share.description", "On by default. While off, your memory is only used with models we host ourselves and private (TEE) models, never with models hosted by outside providers.")}
          >
            <Toggle
              checked={settings.shareWithExternalModels}
              onChange={(v) => patchSetting("shareWithExternalModels", v)}
              aria-label={t("memory.settings.share.title", "Share memory with external models")}
            />
          </SettingRow>
        </SettingGroup>
      )}

      <div className="space-y-3">
        <SectionHeader title={t("memory.add.title", "Add a memory")} />
        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onAdd()}
            placeholder={t("memory.add.placeholder", "For example: I prefer short, direct answers")}
            aria-label={t("memory.add.aria", "New memory")}
            className={textInput}
          />
          <button type="button" onClick={onAdd} disabled={busy || !draft.trim() || !scope} className={buttonPrimary}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t("memory.add.button", "Add")}
          </button>
        </div>
        {error && <p className="text-[13px] text-danger">{error}</p>}
      </div>

      <div className="space-y-3">
        <SectionHeader
          title={t("memory.saved.title", "Saved memories")}
          count={memories.length}
          action={
            memories.length > 0 ? (
              <button type="button" onClick={onClearAll} className={linkDanger}>
                {t("memory.saved.deleteAll", "Delete all")}
              </button>
            ) : null
          }
        />
        {memories.length === 0 ? (
          <EmptyState>{t("memory.saved.empty", "No memories yet. They will appear here as you chat.")}</EmptyState>
        ) : (
          <NoteList>
            {memories.map((m) => (
              <NoteRow
                key={m.id}
                text={m.text}
                muted={!m.enabled}
                chips={<Chip>{m.source === "manual" ? t("memory.saved.manual", "Added by you") : t("memory.saved.fromChats", "From your chats")}</Chip>}
                meta={t("memory.saved.importance", "Importance {{value}}", { value: m.importance })}
                actions={
                  <>
                    <Toggle checked={m.enabled} onChange={(v) => onToggleRow(m.id, v)} aria-label={t("memory.saved.useThis", "Use this memory")} />
                    <IconAction label={t("common:actions.delete", "Delete")} onClick={() => onDelete(m.id)} danger>
                      <Trash2 className="h-4 w-4" />
                    </IconAction>
                  </>
                }
              />
            ))}
          </NoteList>
        )}
      </div>

      <div className="space-y-3">
        <SectionHeader
          title={t("memory.files.title", "Files")}
          count={files.length}
          description={t("memory.files.description", "Upload a PDF or text file (up to {{size}}). Its content is searched alongside your memories.", { size: formatBytes(MAX_FILE_BYTES) })}
          action={
            <button type="button" onClick={onPickFile} disabled={fileBusy || !scope} className={buttonSecondary}>
              <Upload className="h-3.5 w-3.5" aria-hidden />
              {fileBusy ? t("memory.files.adding", "Adding…") : t("memory.files.upload", "Upload")}
            </button>
          }
        />
        <input ref={fileInputRef} type="file" accept={ACCEPTED_FILE_ACCEPT_ATTR} onChange={onFileSelected} className="hidden" />
        {fileError && <p className="text-[13px] text-danger">{fileError}</p>}
        {fileNotice && <p className="text-[13px] text-muted">{fileNotice}</p>}

        {files.length === 0 ? (
          <EmptyState>{t("memory.files.empty", "No files yet. Upload a PDF or text file to add it to your memory.")}</EmptyState>
        ) : (
          <NoteList>
            {files.map((f) => (
              <NoteRow
                key={f.id}
                leading={<FileText className="h-4 w-4" aria-hidden />}
                text={f.name}
                title={f.name}
                muted={!f.enabled}
                meta={t("memory.files.meta", "{{size}} · {{count}} chunks", { size: formatBytes(f.size), count: f.chunkCount })}
                actions={
                  <>
                    <Toggle checked={f.enabled} onChange={(v) => onToggleFile(f.id, v)} aria-label={t("memory.files.useThis", "Use this file")} />
                    <IconAction label={t("common:actions.delete", "Delete")} onClick={() => onDeleteFile(f.id)} danger>
                      <Trash2 className="h-4 w-4" />
                    </IconAction>
                  </>
                }
              />
            ))}
          </NoteList>
        )}
      </div>

      <ConfirmDialog
        open={confirmingClearAll}
        title={t("memory.clearAll.title", "Delete all memories on this device?")}
        message={t("memory.clearAll.message", "Every memory stored in this browser will be permanently deleted. This cannot be undone.")}
        confirmLabel={t("memory.clearAll.confirm", "Delete All")}
        onCancel={() => setConfirmingClearAll(false)}
        onConfirm={clearAll}
      />
    </div>
  );
}

/** Standalone dialog chrome around MemoryPanel — backdrop, header, close
 *  button, escape-to-close, scroll-lock. Used when Memory is opened as its
 *  own modal rather than as a SettingsModal tab. */
export function MemoryModal({ isOpen, onClose }) {
  const mounted = useIsClient();
  const { t } = useTranslation("app");
  // A bottom sheet on a phone (components/ui/sheet.jsx): Escape and the X
  // slide it down first.
  const { closing, close: dismiss } = useSheetExit(onClose);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e) => e.key === "Escape" && dismiss();
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "auto";
    };
  }, [isOpen, dismiss]);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div className={`fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-200 ${sheetOverlay(closing)}`}>
      <div
        className={`flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-surface text-ink shadow-2xl border border-line animate-in zoom-in-95 duration-200 ${sheetPanel(closing)} ${SHEET_TALL}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5 text-accent" strokeWidth={1.75} />
            <h2 className="text-lg font-medium text-ink">{t("memory.title", "Memory")}</h2>
          </div>
          <button
            onClick={dismiss}
            className="rounded-md p-1.5 text-muted hover:bg-raised hover:text-ink transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          <MemoryPanel />
        </div>
      </div>
    </div>,
    document.body,
  );
}
