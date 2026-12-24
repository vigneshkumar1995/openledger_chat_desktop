"use client";

/**
 * Agentic Chat memory (M1, plan §3.1), shown in Settings → Memory: the
 * memory mode (auto / ask / off), every note with edit, pin and delete, a
 * manual "Add a note", and "Delete all" (Studio `DELETE /agentic/memory
 * {confirm:"DELETE"}`).
 */

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Loader2, Pencil, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { KIND_LABELS, MEMORY_KINDS, MEMORY_MODES, MEMORY_MODE_LABELS, MEMORY_TEXT_MAX, cleanMemoryMode, cleanMemoryText, normalizeNotes } from "@/lib/agentic-v2/memory";
import { Chip, EmptyState, IconAction, NoteList, NoteRow, OptionGroup, SectionHeader, SettingGroup, SettingRow, buttonDanger, buttonPrimary, buttonSecondary, linkDanger, textInput } from "@/components/modals/settings-ui";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";

export function AgenticMemoryBody({ api }) {
  const { t } = useTranslation("agents");
  const [notes, setNotes] = useState(null);
  const [mode, setMode] = useState(null);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState({ text: "", kind: "fact" });
  const [editing, setEditing] = useState(null); // {id, text}
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(
    () =>
      api
        .listMemory()
        .then((b) => setNotes(normalizeNotes(b)))
        .catch(() => {
          setNotes([]);
          setError(t("memoryPanel.errors.load", "Could not load your memory. Try again."));
        }),
    [api, t],
  );

  useEffect(() => {
    reload();
    api
      .preferences()
      .then((p) => setMode(cleanMemoryMode(p?.memory_mode)))
      .catch(() => setMode("auto"));
  }, [api, reload]);

  async function act(fn, failMsg) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(friendlyError(err, failMsg));
    } finally {
      setBusy(false);
    }
  }

  const changeMode = (m) =>
    act(async () => {
      const prev = mode;
      setMode(m);
      try {
        const out = await api.setPreferences({ memory_mode: m });
        setMode(cleanMemoryMode(out?.memory_mode ?? m));
      } catch (err) {
        setMode(prev);
        throw err;
      }
    }, t("memoryPanel.errors.mode", "Could not change the memory setting."));

  const add = () =>
    act(async () => {
      const { value, error: e } = cleanMemoryText(draft.text);
      if (e) throw Object.assign(new Error(e), { status: 400 });
      await api.addMemory({ text: value, kind: draft.kind });
      setDraft({ text: "", kind: draft.kind });
      await reload();
    }, t("memoryPanel.errors.add", "Could not save the note."));

  const saveEdit = () =>
    act(async () => {
      const { value, error: e } = cleanMemoryText(editing.text);
      if (e) throw Object.assign(new Error(e), { status: 400 });
      await api.updateMemory(editing.id, { text: value });
      setNotes((cur) => cur.map((n) => (n.id === editing.id ? { ...n, text: value } : n)));
      setEditing(null);
    }, t("memoryPanel.errors.edit", "Could not save the change."));

  const togglePin = (n) =>
    act(async () => {
      await api.updateMemory(n.id, { pinned: !n.pinned });
      setNotes((cur) => normalizeNotes(cur.map((x) => (x.id === n.id ? { ...x, pinned: !n.pinned } : x))));
    }, t("memoryPanel.errors.pin", "Could not pin the note."));

  const remove = (n) =>
    act(async () => {
      await api.deleteMemory(n.id);
      setNotes((cur) => cur.filter((x) => x.id !== n.id));
    }, t("memoryPanel.errors.delete", "Could not delete the note."));

  const removeAll = () =>
    act(async () => {
      await api.deleteAllMemory();
      setNotes([]);
      setConfirmAll(false);
    }, t("memoryPanel.errors.deleteAll", "Could not delete your memory."));

  const modeOptions = MEMORY_MODES.map((m) => ({ value: m, label: MEMORY_MODE_LABELS[m].label, hint: MEMORY_MODE_LABELS[m].hint }));

  return (
    <div className="space-y-8" data-testid="agentic-memory">
      <p className="text-[13px] text-muted">{t("memoryPanel.intro", "Notes the assistant keeps about you so it doesn’t have to ask again. You decide what stays.")}</p>

      <SettingGroup>
        <SettingRow title={t("memoryPanel.mode.title", "Memory mode")} description={mode ? MEMORY_MODE_LABELS[mode].hint : t("memoryPanel.loading", "Loading…")}>
          <OptionGroup name="memory-mode" label={t("memoryPanel.mode.label", "Memory setting")} options={modeOptions} value={mode} onChange={changeMode} disabled={mode === null || busy} testIdPrefix="memory-mode-" />
        </SettingRow>
      </SettingGroup>

      <div className="space-y-3">
        <SectionHeader title={t("memoryPanel.add.title", "Add a note")} />
        <div className="flex gap-2">
          <input
            className={textInput}
            placeholder={t("memoryPanel.add.placeholder", "Add a note, e.g. I'm vegetarian")}
            aria-label={t("memoryPanel.add.aria", "New note")}
            maxLength={MEMORY_TEXT_MAX}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && draft.text.trim() && add()}
          />
          {/* Native select, browser arrow removed (appearance-none) and drawn
              inside the box instead: the default one sat on the rounded edge. */}
          <span className="relative inline-flex shrink-0">
            <select
              aria-label={t("memoryPanel.add.kind", "Kind")}
              className="w-full cursor-pointer appearance-none rounded-lg border border-line bg-canvas py-2 pl-3 pr-9 text-[0.8125rem] text-ink transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
            >
              {MEMORY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" strokeWidth={1.8} />
          </span>
          <button type="button" className={buttonPrimary} disabled={busy || !draft.text.trim()} onClick={add} data-testid="memory-add">
            <Plus className="h-3.5 w-3.5" aria-hidden /> {t("memoryPanel.add.button", "Add")}
          </button>
        </div>
        {error ? (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        ) : null}
      </div>

      <div className="space-y-3">
        <SectionHeader
          title={t("memoryPanel.saved.title", "Saved notes")}
          count={notes?.length ?? 0}
          action={
            notes?.length && !confirmAll ? (
              <button type="button" className={linkDanger} onClick={() => setConfirmAll(true)} data-testid="memory-delete-all">
                {t("memoryPanel.deleteAll", "Delete all")}
              </button>
            ) : null
          }
        />

        {confirmAll && notes?.length ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger/5 p-3 text-[13px]" data-testid="memory-confirm-all">
            <span className="mr-auto text-ink">
              {t("memoryPanel.confirmAll", {
                count: notes.length,
                defaultValue_one: "Delete all {{count}} notes? This can’t be undone.",
                defaultValue_other: "Delete all {{count}} notes? This can’t be undone.",
              })}
            </span>
            <button type="button" className={buttonSecondary} onClick={() => setConfirmAll(false)}>
              {t("common:actions.cancel", "Cancel")}
            </button>
            <button type="button" className={buttonDanger} onClick={removeAll} disabled={busy} data-testid="memory-delete-all-confirm">
              {t("memoryPanel.deleteAll", "Delete all")}
            </button>
          </div>
        ) : null}

        {notes === null ? (
          <EmptyState>
            <Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden /> {t("memoryPanel.loading", "Loading…")}
          </EmptyState>
        ) : notes.length === 0 ? (
          <EmptyState testId="memory-empty">{t("memoryPanel.empty", "Nothing saved yet.")}</EmptyState>
        ) : (
          <NoteList testId="memory-list">
            {notes.map((n) => (
              <NoteRow
                key={n.id}
                data-testid="memory-note"
                data-pinned={n.pinned ? "1" : "0"}
                text={n.text}
                editor={
                  editing?.id === n.id ? (
                    <div className="flex flex-wrap gap-2">
                      <input className={textInput} aria-label={t("memoryPanel.edit.aria", "Edit note")} maxLength={MEMORY_TEXT_MAX} value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} onKeyDown={(e) => e.key === "Enter" && saveEdit()} />
                      <button type="button" className={buttonPrimary} onClick={saveEdit} disabled={busy} data-testid="memory-save-edit">
                        {t("common:actions.save", "Save")}
                      </button>
                      <button type="button" className={buttonSecondary} onClick={() => setEditing(null)}>
                        {t("common:actions.cancel", "Cancel")}
                      </button>
                    </div>
                  ) : undefined
                }
                chips={
                  <>
                    <Chip>{KIND_LABELS[n.kind]}</Chip>
                    {n.source === "consolidation" ? (
                      <Chip title={t("memoryPanel.autoSaved.title", "Saved automatically from your chats")} testId="memory-auto-badge">
                        {t("memoryPanel.autoSaved.label", "auto-saved")}
                      </Chip>
                    ) : null}
                  </>
                }
                meta={<NoteProvenance note={n} />}
                actions={
                  editing?.id !== n.id ? (
                    <>
                      <IconAction label={n.pinned ? t("memoryPanel.unpin", "Unpin") : t("memoryPanel.pin", "Pin")} onClick={() => togglePin(n)} disabled={busy}>
                        {n.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                      </IconAction>
                      <IconAction label={t("common:actions.edit", "Edit")} onClick={() => setEditing({ id: n.id, text: n.text })} disabled={busy}>
                        <Pencil className="h-4 w-4" />
                      </IconAction>
                      <IconAction label={t("common:actions.delete", "Delete")} onClick={() => remove(n)} disabled={busy} danger>
                        <Trash2 className="h-4 w-4" />
                      </IconAction>
                    </>
                  ) : null
                }
              />
            ))}
          </NoteList>
        )}
      </div>
    </div>
  );
}

function NoteProvenance({ note }) {
  const { t } = useTranslation("agents");
  const parts = [
    note.lane === "uncensored" ? t("memoryPanel.provenance.private", "From a private chat") : null,
    note.source_thread_id ? (
      <a key="chat" className="underline hover:text-ink" href={`${AGENTIC_CHAT_PATH}/${note.source_thread_id}`}>
        {t("memoryPanel.provenance.chat", "From a chat")}
      </a>
    ) : note.source === "user" ? (
      t("memoryPanel.provenance.user", "Added by you")
    ) : null,
  ].filter(Boolean);
  if (!parts.length) return null;
  return parts.map((part, i) => (
    <span key={i}>
      {i > 0 ? " · " : ""}
      {part}
    </span>
  ));
}
