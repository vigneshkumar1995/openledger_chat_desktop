"use client";

/**
 * "Open in Sheets" next to a CSV/XLSX the user sent in a saved chat (R2 O5:
 * "an uploaded CSV/XLSX can be opened as a sheet"). Studio turns the upload
 * into a new sheet (values and formulas kept, styles dropped), then the page
 * goes to it. Only in saved chats: importing stores a sheet in the library.
 *
 * A second click on the same file in this tab (reloads included) opens the
 * sheet already made, instead of making another copy.
 */

import { useState } from "react";
import { Loader2, Sheet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isDocumentId } from "@/lib/agentic-v2/documents";
import { sheetsApi } from "@/lib/agentic-v2/sheets-api";
import { BUTTON } from "../cards/card-shell";

const IMPORTABLE = /\.(csv|xlsx)$/i;

/** A sent file Studio can open as a sheet: a .csv or .xlsx that finished uploading. */
export function canOpenAsSheet(file) {
  return Boolean(file && typeof file.id === "string" && IMPORTABLE.test(String(file.name || "")) && file.status !== "uploading" && file.status !== "failed");
}

// file id → sheet document id: in memory, and in this tab's sessionStorage
// so a reload doesn't make a second copy either.
const opened = new Map();
const STORE_KEY = "agentic-office:opened-sheets";
const MAX_REMEMBERED = 50;

function remembered(fileId) {
  if (opened.has(fileId)) return opened.get(fileId);
  try {
    const id = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || "{}")[fileId];
    return isDocumentId(id) ? id : null;
  } catch {
    return null;
  }
}

function remember(fileId, docId) {
  opened.set(fileId, docId);
  try {
    const all = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || "{}");
    const next = Object.fromEntries([...Object.entries(all && typeof all === "object" ? all : {}).filter(([k]) => k !== fileId), [fileId, docId]].slice(-MAX_REMEMBERED));
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    /* memory only */
  }
}

export const sheetPath = (documentId) => `/agentic-chat/sheets/${documentId}`;

/**
 * @param {object} p
 * @param {{id:string, name:string, status?:string}} p.file
 * @param {{importSheet:(id:string)=>Promise<any>}} [p.api]   injected in tests
 * @param {(path:string)=>void} [p.go]                       injected in tests
 */
export function OpenAsSheet({ file, api, go }) {
  const { t } = useTranslation("agents");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  if (!canOpenAsSheet(file)) return null;
  const navigate = go || ((path) => window.location.assign(path));

  async function open() {
    if (busy) return;
    const known = remembered(file.id);
    if (known) return navigate(sheetPath(known));
    setBusy(true);
    setProblem(null);
    try {
      const doc = await (api || sheetsApi()).importSheet(file.id);
      const id = doc?.document_id;
      if (!isDocumentId(id)) throw new Error(t("office.openAsSheet.failed", "This file couldn't be opened as a sheet. Try again."));
      remember(file.id, id);
      navigate(sheetPath(id));
    } catch (err) {
      setProblem(err?.message || t("office.openAsSheet.failed", "This file couldn't be opened as a sheet. Try again."));
    } finally {
      // Not left spinning: a page restored by Back must work again (the
      // sheet made is remembered above, so no second copy is made).
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <button type="button" className={BUTTON.ghost} onClick={open} disabled={busy} data-testid="open-as-sheet" aria-label={t("office.openAsSheet.label", "Open {{name}} in Sheets", { name: file.name })}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sheet className="h-3.5 w-3.5" aria-hidden />} {t("office.common.openInSheets", "Open in Sheets")}
      </button>
      {problem ? (
        <span role="alert" className="max-w-[16rem] text-[11px] text-danger" data-testid="open-as-sheet-error">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

/** Test hook: forget which files were opened. */
export function _resetOpenedSheets() {
  opened.clear();
  try {
    window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* none */
  }
}
