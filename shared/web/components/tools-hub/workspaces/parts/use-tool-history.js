"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addHistory, clearHistory, fetchToolHistory, fileNames, loadHistory, newHistoryId, removeHistory, restoreHistory, runFromSnapshot, runKind } from "@/lib/tools-hub/client/history";
import { entryFromRecord, hideRun, hideRunsBefore, loadHidden, mergeHistory, recordsOf, unhideRun } from "@/lib/tools-hub/client/server-history";
import { hydrateEntry, pruneHistoryMedia, shrinkPicture, stashRunMedia, stashUpload } from "@/lib/tools-hub/client/history-media";

/** How long "Deleted · Undo" stays. The entry's media is kept until it goes. */
export const UNDO_MS = 6000;
/** "2 min ago" is read again this often while the list or a saved result is open. */
const TICK_MS = 60_000;

const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** The cards sit one above the other (phones, narrow windows): the result is below the list, out of sight. */
function stackedBelow(out) {
  const form = out?.previousElementSibling;
  if (!out || !form) return false;
  return out.getBoundingClientRect().top >= form.getBoundingClientRect().bottom - 1;
}

/** The first picture uploaded in the form, for a saved photo edit's before/after. */
function firstUpload(fields, values) {
  const field = fields.find((f) => f.type === "image");
  const file = field && Array.isArray(values?.[field.id]) ? values[field.id][0] : null;
  return file ? { field, file } : null;
}

/** The server records runs of tools it runs itself; agent and in-browser tools have nothing there. */
const serverRecords = (tool) => !tool.free && tool.config?.engine !== "agent";
const NONE = Object.freeze([]);

/**
 * The recent-runs list of one tool, shared by every tool layout (shell.jsx and the
 * agent tools): the list, the saved result being looked at (its media loaded from the
 * media store), delete with Undo, Clear all, and `save()` for a finished run.
 * The list is this browser's runs plus the server's first page (other devices), one row per run.
 * Signed out there is nothing: no list, no saving.
 */
/**
 * Write one finished run to this browser's tool History (its media to
 * IndexedDB, the entry to storage) and return the new list. Used by the
 * page (save below) and by the tab-wide run store when a run finishes while
 * no page is open (lib/tools-hub/client/run-registry.js).
 */
export async function writeToolHistoryEntry({ userId, slug, toolName, values, run, fields, kind, threadId, shrink = shrinkPicture }) {
  const id = newHistoryId();
  const kept = threadId ? run : await stashRunMedia({ userId, slug, entryId: id, run });
  const uploads = {};
  const upload = !threadId && runKind(kept) === "image" ? firstUpload(fields, values) : null;
  if (upload) {
    const slot = await stashUpload({ userId, slug, entryId: id, fieldId: upload.field.id, blob: await shrink(upload.file) });
    if (slot) uploads[upload.field.id] = slot;
  }
  return addHistory(userId, slug, { id, values, run: kept, fields, files: fileNames(fields, values), toolName, kind, threadId, uploads, runId: run.runId });
}

/** writeToolHistoryEntry, then drop media no entry uses any more — for a save with no page open. */
export async function saveToolRunAway(o) {
  const list = await writeToolHistoryEntry(o);
  await pruneHistoryMedia({ userId: o.userId, slug: o.slug, keepIds: list.map((e) => e.id) }).catch(() => 0);
}

export function useToolHistory({ tool, signedIn, userId, outRef, shrink = shrinkPicture, loadServer = fetchToolHistory }) {
  const slug = tool.slug;
  const [rev, setRev] = useState(0);
  // `rev` changes after each write so the list is read again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => (signedIn ? loadHistory(userId, slug) : []), [signedIn, userId, slug, rev]);
  const [server, setServer] = useState({ key: null, entries: NONE });
  // Waits for the user id: a read before it arrives would be thrown away when it does.
  const serverKey = signedIn && userId != null && serverRecords(tool) ? `${userId}:${slug}` : null;
  // The server's list is read once per tool page; if it can't be read, this browser's list is all there is.
  useEffect(() => {
    if (!serverKey) return undefined;
    const controller = new AbortController();
    loadServer({ slug, signal: controller.signal }).then(
      (body) => {
        if (controller.signal.aborted) return;
        const mapped = recordsOf(body).map((r) => entryFromRecord(r, { slug, fields: tool.inputs, toolName: tool.name })).filter(Boolean);
        setServer({ key: serverKey, entries: mapped });
      },
      () => {},
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one read per user and tool
  }, [serverKey]);
  const serverEntries = server.key === serverKey ? server.entries : NONE;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `local` changes with every write, which is when the hidden list changes too
  const entries = useMemo(() => (signedIn ? mergeHistory(local, serverEntries, loadHidden(userId, slug)) : []), [local, serverEntries]);
  const refresh = useCallback(() => setRev((n) => n + 1), []);
  const [listOpen, setListOpen] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [shown, setShown] = useState(null);
  const [undo, setUndo] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const release = useRef(null);

  const view = signedIn ? viewing : null;
  const ticking = (signedIn && listOpen) || Boolean(view);
  useEffect(() => {
    if (!ticking) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [ticking]);

  // A saved result's stored media becomes object URLs while it is on screen, and is freed after.
  useEffect(() => {
    if (!view) return undefined;
    let live = true;
    hydrateEntry({ userId, slug, entry: view }).then(
      (h) => {
        if (!live) return h.release();
        release.current?.();
        release.current = h.release;
        setShown({ id: view.id, run: runFromSnapshot(h.run), uploads: h.uploads, missing: h.missing });
      },
      () => live && setShown({ id: view.id, run: runFromSnapshot(view.run), uploads: {}, missing: 0 }),
    );
    return () => {
      live = false;
    };
  }, [view, userId, slug]);
  useEffect(() => () => release.current?.(), []);

  /** Drops stored media no listed entry uses; `alsoKeep`: ids still wanted (an entry waiting on Undo). */
  const prune = useCallback((list, alsoKeep = []) => pruneHistoryMedia({ userId, slug, keepIds: [...list.map((e) => e.id), ...alsoKeep] }).catch(() => 0), [userId, slug]);

  // After the Undo window the deleted entry's media goes too.
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => {
      setUndo(null);
      prune(loadHistory(userId, slug));
    }, UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo, prune, userId, slug]);

  const openList = () => {
    setNow(Date.now());
    setListOpen(true);
  };
  const closeList = () => setListOpen(false);

  const select = (entry) => {
    setNow(Date.now());
    setViewing(entry);
    const out = outRef?.current;
    if (!out || !stackedBelow(out)) return;
    requestAnimationFrame(() => {
      out.scrollIntoView?.({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
      out.focus?.({ preventScroll: true });
    });
  };
  const closeViewing = () => setViewing(null);

  // A server run can't be deleted there, so it is hidden in this browser; a run made here is
  // hidden there too, or its server copy would take the deleted row's place.
  const remove = (id) => {
    const index = entries.findIndex((e) => e.id === id);
    if (index < 0) return;
    const entry = entries[index];
    if (!entry.server) removeHistory(userId, slug, id);
    if (entry.runId) hideRun(userId, slug, entry.runId);
    if (viewing?.id === id) setViewing(null);
    setUndo({ entry, index: Math.max(0, local.findIndex((e) => e.id === id)) });
    refresh();
  };
  const undoRemove = () => {
    if (!undo) return;
    if (undo.entry.runId) unhideRun(userId, slug, undo.entry.runId);
    if (!undo.entry.server) restoreHistory(userId, slug, undo.entry, undo.index);
    setUndo(null);
    refresh();
  };
  const clear = () => {
    hideRunsBefore(userId, slug, Date.now(), entries.map((e) => e.runId).filter(Boolean));
    clearHistory(userId, slug);
    setViewing(null);
    setUndo(null);
    refresh();
    prune([]);
  };

  /**
   * Keeps a finished run. Media that would not last goes to the media store first, and a
   * photo edit keeps a small copy of the uploaded photo for its before/after.
   * `threadId`: an agent run (its thread holds the result in full).
   */
  const save = async ({ values, run, fields, kind, threadId }) => {
    if (!signedIn) return;
    const list = await writeToolHistoryEntry({ userId, slug, toolName: tool.name, values, run, fields, kind, threadId, shrink });
    refresh();
    await prune(list, undo ? [undo.entry.id] : []);
  };

  return {
    entries,
    now,
    listOpen: signedIn && listOpen,
    openList,
    closeList,
    viewing: view,
    shown: view && shown?.id === view.id ? shown : null,
    select,
    closeViewing,
    remove,
    undo,
    undoRemove,
    clear,
    save,
  };
}
