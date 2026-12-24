"use client";

/**
 * BUG-067: a project chat's header lists the project's files (every chat in
 * the project reads them), each removable after a confirm, so a file added
 * by mistake can go without leaving the chat. Removing deletes the file in
 * Studio, as the projects page does.
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, FileText, X } from "lucide-react";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { fileStatusText } from "@/lib/agentic-v2/files";

/**
 * @param {object} props
 * @param {string} props.projectId
 * @param {{projectFiles:(id:string)=>Promise<object[]>, deleteFile:(id:string)=>Promise<unknown>}} props.api
 */
export function ProjectFiles({ projectId, api }) {
  const { t } = useTranslation("agents");
  const [loaded, setLoaded] = useState({ projectId: null, files: [] });
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.resolve(api.projectFiles(projectId))
      .then((list) => alive && setLoaded({ projectId, files: (Array.isArray(list) ? list : []).filter((f) => f?.id && f.status !== "deleted") }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId, api]);

  const files = loaded.projectId === projectId ? loaded.files : [];
  if (!files.length) return null;

  async function remove(file) {
    setConfirm(null);
    setError(null);
    setLoaded((cur) => ({ ...cur, files: cur.files.filter((f) => f.id !== file.id) }));
    try {
      await api.deleteFile(file.id);
    } catch (err) {
      if (err?.status === 404) return;
      setLoaded((cur) => (cur.files.some((f) => f.id === file.id) ? cur : { ...cur, files: [...cur.files, file] }));
      setError(friendlyError(err, t("projectEditor.files.removeFailed", "Could not remove {{name}}. Try again.", { name: file.name })));
    }
  }

  return (
    <div className="relative" data-testid="project-files">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-muted hover:text-ink"
        data-testid="project-files-toggle"
      >
        <FileText className="h-3 w-3" aria-hidden />
        {t("projectFiles.count", { count: files.length, defaultValue_one: "{{count}} project file", defaultValue_other: "{{count}} project files" })}
        <ChevronDown className={`h-3 w-3 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-1 w-72 rounded-xl border border-line bg-raised p-2 text-xs shadow-lg">
          <p className="px-1 pb-1 text-faint">{t("projectFiles.hint", "Every chat in this project reads these files.")}</p>
          <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto" data-testid="project-files-list">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-lg px-1 py-1" data-testid="project-file" data-id={f.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ink">{f.name}</span>
                  {f.status === "ready" ? null : <span className="block truncate text-faint">{fileStatusText(f)}</span>}
                </span>
                {confirm === f.id ? (
                  <span className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => remove(f)} className="rounded-md px-1.5 py-0.5 text-danger hover:bg-selected" data-testid="project-file-confirm">
                      {t("projectEditor.files.remove", "Remove")}
                    </button>
                    <button type="button" onClick={() => setConfirm(null)} className="rounded-md px-1.5 py-0.5 text-muted hover:bg-selected">
                      {t("common:actions.cancel", "Cancel")}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirm(f.id)}
                    aria-label={t("projectEditor.files.removeAria", "Remove {{name}}", { name: f.name })}
                    title={t("projectEditor.files.removeAria", "Remove {{name}}", { name: f.name })}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-faint hover:bg-selected hover:text-ink"
                    data-testid="project-file-remove"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {error ? (
            <p role="alert" className="px-1 pt-1 text-danger">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
