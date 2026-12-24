"use client";

/**
 * One open document or deck in an editor (R2 O1/O4, plan §3.4).
 * ------------------------------------------------------------------
 *   load      GET the version with its spec; a kept local draft for it
 *             comes back (survives a reload) and says so
 *   edit      setSpec(); the draft is written to localStorage (debounced)
 *   save      PUT {spec, base_version} → a new version with its own id; the
 *             address bar follows it (replaceState, no remount)
 *   conflict  409 → {latest_version}: reload the latest (drops the draft)
 *             or save this draft on top of the latest as a new version
 *   versions  the chain; a newer one than the open one is offered; restore
 *             makes a new version copied from an old one
 *
 * Nothing here knows blocks or slides: `normalize`, `prepare` and
 * `problems` come from the editor's model.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { tx } from "@/lib/i18n/translate";
import { blockIdFromPath, clearDraft, loadDraft, sameJson, saveDraft } from "./doc-model";

export const editorHref = (kind, id) => `/agentic-chat/${kind === "slides" ? "slides" : "docs"}/${encodeURIComponent(id)}`;

const defaultNavigate = (href) => {
  try {
    window.history.replaceState(window.history.state, "", href);
  } catch {
    /* not in a browser */
  }
};

export function useOfficeDocument({ id, api, kind, normalize, prepare, problems, navigate = defaultNavigate, draftDelayMs = 300 }) {
  const [docId, setDocId] = useState(id);
  const [doc, setDoc] = useState(null);
  const [base, setBase] = useState(null);
  const [spec, setSpecState] = useState(null);
  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [problemId, setProblemId] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [notice, setNotice] = useState(null);
  const [versions, setVersions] = useState([]);
  const specRef = useRef(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refreshVersions = useCallback(
    async (forId) => {
      try {
        const list = await api.documentVersions(forId);
        if (live.current) setVersions(Array.isArray(list) ? list : []);
        return list;
      } catch {
        return null;
      }
    },
    [api],
  );

  /** Show `next` (a saved/restored version) as the open document. */
  const adopt = useCallback(
    (next, fallbackSpec, { keepDraftSpec = null } = {}) => {
      const nextId = next?.document_id || next?.id;
      const saved = normalize(next?.spec || fallbackSpec);
      setDoc(next);
      setBase(saved);
      const current = keepDraftSpec || saved;
      specRef.current = current;
      setSpecState(current);
      setConflict(null);
      setSaveError(null);
      setProblemId(null);
      setRestoredDraft(false);
      if (nextId) {
        setDocId(nextId);
        if (keepDraftSpec) saveDraft(nextId, { spec: keepDraftSpec, base_version: next.version });
        navigate(editorHref(kind, nextId));
        refreshVersions(nextId);
      }
    },
    [kind, navigate, normalize, refreshVersions],
  );

  /** Fetch and show `forId` (no state change before the request, so the mount effect may call it). */
  const fetchDoc = useCallback(
    async (forId) => {
      try {
        const d = await api.getEditableDocument(forId);
        if (!live.current) return;
        if (!d?.spec) throw Object.assign(new Error(tx("agents:office.document.notEditable", "This file can't be opened in the editor.")), { status: 409 });
        if (d.spec.kind !== kind) {
          setDoc(d);
          setStatus("wrong_kind");
          return;
        }
        const saved = normalize(d.spec);
        const draft = loadDraft(forId, kind);
        const draftSpec = draft ? normalize(draft.spec) : null;
        const useDraft = Boolean(draftSpec && !sameJson(draftSpec, saved));
        if (draft && !useDraft) clearDraft(forId);
        setDocId(forId);
        setDoc(d);
        setBase(saved);
        specRef.current = useDraft ? draftSpec : saved;
        setSpecState(specRef.current);
        setRestoredDraft(useDraft);
        setConflict(null);
        setSaveError(null);
        setStatus("ready");
        refreshVersions(forId);
      } catch (err) {
        if (!live.current) return;
        setStatus("error");
        setLoadError(err?.status === 404 ? tx("agents:office.document.unavailable", "This document isn't available. It may have been deleted.") : err?.message || tx("agents:office.document.loadFailed", "Could not load this document. Try again."));
      }
    },
    [api, kind, normalize, refreshVersions],
  );

  const load = useCallback(
    (forId) => {
      setStatus("loading");
      setLoadError(null);
      return fetchDoc(forId);
    },
    [fetchDoc],
  );

  useEffect(() => {
    // fetchDoc sets state only after its request resolves (never synchronously).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchDoc(id);
  }, [id, fetchDoc]);

  // One comparison per edit, not per render (a long document is ~100 KB of JSON).
  const dirty = useMemo(() => Boolean(spec && base && spec !== base && !sameJson(spec, base)), [spec, base]);

  // The local draft follows every edit (debounced); a clean editor has none.
  useEffect(() => {
    if (!spec || !doc || !docId) return undefined;
    if (!dirty) {
      clearDraft(docId);
      return undefined;
    }
    const t = setTimeout(() => saveDraft(docId, { spec, base_version: doc.version }), draftDelayMs);
    return () => clearTimeout(t);
  }, [spec, dirty, doc, docId, draftDelayMs]);

  const setSpec = useCallback((next) => {
    const value = typeof next === "function" ? next(specRef.current) : next;
    if (!value || value === specRef.current) return;
    specRef.current = value;
    setSpecState(value);
    setSaveError(null);
    setProblemId(null);
  }, []);

  const doSave = useCallback(
    async (baseVersion) => {
      const sent = specRef.current;
      if (!sent || saving) return false;
      const { spec: clean, dropped } = prepare(sent);
      const found = problems(clean);
      if (found.length) {
        setSaveError(found[0].message);
        setProblemId(found[0].id || null);
        return false;
      }
      setSaving(true);
      setSaveError(null);
      try {
        const next = await api.saveDocument(docId, { spec: clean, base_version: baseVersion });
        if (!live.current) return false;
        if (!next) throw new Error(tx("agents:office.document.saveFailed", "Could not save. Try again."));
        clearDraft(docId);
        // Typing during the save stays as an unsaved change on top of the new version.
        const editedMeanwhile = specRef.current !== sent ? specRef.current : null;
        adopt(next, clean, { keepDraftSpec: editedMeanwhile });
        setNotice(dropped ? tx("agents:office.document.savedDropped", { count: dropped, defaultValue_one: "Saved. One empty part was left out.", defaultValue_other: "Saved. {{count}} empty parts were left out." }) : tx("agents:office.document.saved", "Saved."));
        return true;
      } catch (err) {
        if (!live.current) return false;
        if (err?.status === 409) setConflict({ latest_version: err.latestVersion || null });
        else {
          setSaveError(err?.status === 422 ? tx("agents:office.document.invalidPart", "Part of this can't be saved. Check the highlighted part and try again.") : err?.message || tx("agents:office.document.saveFailedKept", "Could not save. Your changes are kept here; try again."));
          if (err?.path) setProblemId(blockIdFromPath(clean, err.path, kind === "slides" ? "slides" : "blocks"));
        }
        return false;
      } finally {
        if (live.current) setSaving(false);
      }
    },
    [adopt, api, docId, kind, prepare, problems, saving],
  );

  const save = useCallback(() => (doc ? doSave(doc.version) : Promise.resolve(false)), [doSave, doc]);

  /** After a clash: save this draft on top of the newest version (the other changes stay in the history). */
  const saveAsCopy = useCallback(async () => {
    let latest = conflict?.latest_version;
    if (!latest) {
      const list = await refreshVersions(docId);
      latest = Array.isArray(list) && list.length ? Math.max(...list.map((v) => v.version)) : null;
    }
    if (!latest) {
      setSaveError(tx("agents:office.document.noNewest", "Could not find the newest version. Reload the page."));
      return false;
    }
    return doSave(latest);
  }, [conflict, docId, doSave, refreshVersions]);

  /** Drop the draft and open the newest version. */
  const reloadLatest = useCallback(async () => {
    const list = await refreshVersions(docId);
    const newest = Array.isArray(list) && list.length ? list.reduce((a, b) => (b.version > a.version ? b : a)) : null;
    clearDraft(docId);
    const target = newest?.id || docId;
    if (target !== docId) navigate(editorHref(kind, target));
    await load(target);
  }, [docId, kind, load, navigate, refreshVersions]);

  /** Open another version (a newer one, or the list's latest) in the editor. */
  const openVersion = useCallback(
    async (versionId) => {
      navigate(editorHref(kind, versionId));
      await load(versionId);
    },
    [kind, load, navigate],
  );

  const discardDraft = useCallback(() => {
    clearDraft(docId);
    specRef.current = base;
    setSpecState(base);
    setRestoredDraft(false);
    setSaveError(null);
    setProblemId(null);
  }, [base, docId]);

  const restore = useCallback(
    async (version) => {
      try {
        const next = await api.restoreDocument(docId, version);
        if (!live.current || !next) return false;
        clearDraft(docId);
        adopt(next, base);
        setNotice(tx("agents:office.document.restored", "Version {{version}} restored as a new version.", { version }));
        return true;
      } catch (err) {
        if (live.current) setSaveError(err?.message || tx("agents:office.document.restoreFailed", "Could not restore that version. Try again."));
        return false;
      }
    },
    [adopt, api, base, docId],
  );

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const latest = versions.length ? versions.reduce((a, b) => (b.version > a.version ? b : a)) : null;
  const newerVersion = latest && doc && latest.version > doc.version && latest.id !== docId ? latest : null;

  return {
    docId,
    doc,
    base,
    spec,
    status,
    loadError,
    dirty,
    saving,
    saveError,
    problemId,
    conflict,
    restoredDraft,
    notice,
    versions,
    newerVersion,
    setSpec,
    save,
    saveAsCopy,
    reloadLatest,
    discardDraft,
    openVersion,
    restore,
    reload: () => load(docId),
  };
}
