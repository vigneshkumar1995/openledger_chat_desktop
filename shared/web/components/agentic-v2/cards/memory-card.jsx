"use client";

/**
 * The `memory` card (M1, plan §3.1).
 *   saved     (auto mode)  "Saved to memory: <text> · Undo"
 *   proposed  (ask mode)   "Save this to memory? <text>  [Save] [Dismiss]"
 * The decision is kept in the card's state (undone / accepted / dismissed)
 * so a reload shows it as decided. Save and Undo go through the BFF
 * (`memory/accept`, `memory/undo`); the card never calls Studio itself.
 * A proposal that corrects one of the user's notes (`replaces_id`) shows the
 * old text, and Save replaces that note instead of adding a second one.
 */

import { useState } from "react";
import { Brain, Check, Loader2, Undo2, X } from "lucide-react";
import { KIND_LABELS, memoryCardView } from "@/lib/agentic-v2/memory";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON, CardShell, StatusBadge } from "./card-shell";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { useTranslation } from "react-i18next";

export function MemoryCard({ card }) {
  const { t } = useTranslation("agents");
  const { memory, setCardState, threadId } = useCardActions();
  const [local, setLocal] = useState(null); // {state, note_id?}
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const view = memoryCardView(local ? { ...card, state: local.state, state_entry: local } : card);
  if (view.view === "hidden" || !view.text) return null;

  async function run(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(friendlyError(err, t("cards.memory.failed", "That didn't work. Try again.")));
    } finally {
      setBusy(false);
    }
  }

  const undo = () =>
    run(async () => {
      if (view.noteId && memory?.undo) await memory.undo(view.noteId);
      setLocal({ state: "undone" });
      setCardState?.(card, "undone");
    });
  const accept = () =>
    run(async () => {
      if (!memory?.accept) throw new Error(t("cards.memory.unavailable", "Memory isn't available here."));
      // The proposing run's lane (live cards): the BFF only uses it to save a note as uncensored.
      const res = await memory.accept({
        text: view.text,
        kind: view.kind,
        thread_id: threadId || undefined,
        ...(card.lane ? { lane: card.lane } : {}),
        ...(view.replaces ? { replaces_id: view.replaces.id } : {}),
      });
      const entry = { state: "accepted", note_id: res?.note?.id || null, ...(res?.replaced === true ? { replaced: true } : {}) };
      setLocal(entry);
      setCardState?.(card, entry);
    });
  const dismiss = () => {
    setLocal({ state: "dismissed" });
    setCardState?.(card, "dismissed");
  };

  if (view.view === "undone" || view.view === "dismissed") {
    return <CardShell kind="memory" data-state={view.view} tone="muted" icon={Brain} title={<span className="font-normal text-muted">{view.view === "undone" ? t("cards.memory.removed", "Removed from memory.") : t("cards.memory.notSaved", "Not saved.")}</span>} />;
  }
  const errorLine = error ? (
    <p role="alert" className="mt-3 text-sm text-danger">
      {error}
    </p>
  ) : null;
  if (view.view === "saved") {
    return (
      <CardShell
        kind="memory"
        data-state="saved"
        icon={Brain}
        title={view.replaced ? t("cards.memory.updated", "Memory updated") : t("cards.memory.saved", "Saved to memory")}
        subtitle={view.text}
        badge={<StatusBadge tone="accent">{KIND_LABELS[view.kind] || t("cards.memory.kind", "Memory")}</StatusBadge>}
        actions={
          memory?.undo && view.noteId ? (
            <button type="button" onClick={undo} disabled={busy} className={CARD_BUTTON.ghost} data-testid="memory-undo">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Undo2 className="h-3.5 w-3.5" aria-hidden />} {t("cards.memory.undo", "Undo")}
            </button>
          ) : null
        }
        footer={errorLine}
      />
    );
  }
  return (
    <CardShell
      kind="memory"
      data-state="proposed"
      icon={Brain}
      title={t("cards.memory.propose", "Save this to memory?")}
      subtitle={
        view.replaces ? (
          <>
            {view.text}
            <span className="mt-1 block text-xs text-info" data-testid="memory-replaces">
              {t("cards.memory.replaces", "Replaces: {{text}}", { text: view.replaces.text })}
            </span>
          </>
        ) : (
          view.text
        )
      }
      badge={<StatusBadge>{KIND_LABELS[view.kind] || t("cards.memory.kind", "Memory")}</StatusBadge>}
      actions={
        <>
          <button type="button" onClick={accept} disabled={busy} className={CARD_BUTTON.primary} data-testid="memory-save">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />} {t("common:actions.save", "Save")}
          </button>
          <button type="button" onClick={dismiss} disabled={busy} className={CARD_BUTTON.ghost} data-testid="memory-dismiss">
            <X className="h-3.5 w-3.5" aria-hidden /> {t("cards.memory.dismiss", "Dismiss")}
          </button>
        </>
      }
      footer={errorLine}
    />
  );
}
