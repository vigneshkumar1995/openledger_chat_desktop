"use client";

/**
 * Meeting notes (/agentic-chat/notes, R2 O7).
 * ------------------------------------------------------------------
 * Record in the browser or pick an audio/video file, add a title and who
 * was there if you like, then "Make meeting notes". The recording is
 * uploaded as a chat file (the composer's own upload flow) and a new
 * Agentic Chat is started with it, asking for meeting notes; the agent's
 * `make_meeting_notes` tool turns the transcript into a notes document
 * (summary, decisions, action items, open questions). The page then opens
 * that chat, where the answer is already being written and the document
 * card links to the Docs editor. Long recordings show a price there first.
 *
 * Below: earlier meeting notes, each opening in /agentic-chat/docs/:id.
 */

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { FileAudio, FileText, Loader2, Upload, X } from "lucide-react";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { checkFile, classifyFile, formatMb, shortName, uploadErrorText } from "@/lib/agentic-v2/files";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { ulid } from "@/lib/agentic-v2/ids";
import { createRunClient } from "@/lib/agentic-v2/run-client";
import { sheetsApi as defaultApi, startMeetingNotes } from "@/lib/agentic-v2/sheets-api";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { BUTTON } from "../cards/card-shell";
import { input as INPUT } from "../modal";
import { V2Page } from "../v2-page";
import { NotesRecorder } from "./notes-recorder";

const ACCEPT = ".mp3,.m4a,.wav,.webm,.ogg,.oga,.opus,.mp4,.m4v,.mov,audio/*,video/mp4,video/quicktime,video/webm";
const STAGE_TEXT = {
  uploading: msg("agents:office.notesScreen.stage.uploading", "Uploading the recording…"),
  reading: msg("agents:office.notesScreen.stage.reading", "Reading the recording…"),
  starting: msg("agents:office.notesScreen.stage.starting", "Starting your notes…"),
};

export const docsHref = (id) => `${AGENTIC_CHAT_PATH}/docs/${encodeURIComponent(id)}`;

function when(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/**
 * @param {object} p
 * @param {object} [p.api]        sheets-api (listMeetingNotes)
 * @param {object} [p.repo]       {uploadFile, getFile, setActiveRun}
 * @param {object} [p.runClient]  {create}
 * @param {(href:string) => void} [p.navigate]
 * @param {boolean} [p.skipGates]
 * @param {object} [p.recorderProps]  test hooks for the recorder
 */
export function NotesScreen({ api: injectedApi, repo: injectedRepo, runClient: injectedRun, navigate, skipGates = false, recorderProps }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || defaultApi(), [injectedApi]);
  const repo = useMemo(() => injectedRepo || createStudioRepository(), [injectedRepo]);
  const runClient = useMemo(() => injectedRun || createRunClient(), [injectedRun]);
  const go = navigate || ((href) => window.location.assign(href));
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [attendees, setAttendees] = useState("");
  const [problem, setProblem] = useState(null);
  const [stage, setStage] = useState(null); // uploading | starting
  const [notes, setNotes] = useState(null);
  const [notesError, setNotesError] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .listMeetingNotes()
      .then((list) => live && setNotes(list))
      .catch(() => {
        if (!live) return;
        setNotes([]);
        setNotesError(true);
      });
    return () => {
      live = false;
    };
  }, [api]);

  async function choose(f) {
    setProblem(null);
    if (!f) return;
    const kind = classifyFile(f)?.kind;
    if (kind !== "audio" && kind !== "video") return setProblem(t("office.notesScreen.pickRecording", "Pick an audio or video recording (MP3, M4A, WAV, OGG, WebM, MP4 or MOV)."));
    const issue = await checkFile(f);
    if (issue) return setProblem(issue);
    setFile(f);
    return undefined;
  }

  async function make(e) {
    e.preventDefault();
    if (!file || stage) return;
    setProblem(null);
    try {
      const { threadId } = await startMeetingNotes(file, { title, attendees, mime: classifyFile(file)?.mime }, { repo, runClient, ulid, onStage: setStage });
      go(`${AGENTIC_CHAT_PATH}/${encodeURIComponent(threadId)}`);
    } catch (err) {
      setStage(null);
      const kind = classifyFile(file)?.kind;
      setProblem(err?.name === "UploadError" ? uploadErrorText(err, { name: file.name, kind }) : friendlyError(err, t("office.notesScreen.startFailed", "The notes couldn't be started. Try again.")));
    }
  }

  return (
    <V2Page title={t("office.notesScreen.title", "Meeting notes")} subtitle={t("office.notesScreen.subtitle", "Record a meeting or upload a recording. You get a summary, decisions, action items with owners and dates, and open questions.")} skipGates={skipGates} testId="notes-screen">
      <section className="rounded-2xl border border-line bg-raised p-4" aria-label={t("office.notesScreen.newNotes", "New meeting notes")}>
        {!file ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-8">
            <div className="flex-1">
              <h2 className="mb-2 text-sm font-medium text-ink">{t("office.notesScreen.recordHere", "Record here")}</h2>
              <NotesRecorder onRecorded={choose} disabled={Boolean(stage)} {...recorderProps} />
            </div>
            <div className="flex-1">
              <h2 className="mb-2 text-sm font-medium text-ink">{t("office.notesScreen.orUpload", "Or upload a recording")}</h2>
              <label className={`${BUTTON.secondary} cursor-pointer`}>
                <Upload className="h-3.5 w-3.5" aria-hidden /> {t("office.notesScreen.chooseFile", "Choose a file")}
                <input type="file" accept={ACCEPT} className="sr-only" data-testid="notes-file-input" onChange={(e) => choose(e.target.files?.[0] || null).finally(() => (e.target.value = ""))} />
              </label>
              <p className="mt-2 text-xs text-faint">{t("office.notesScreen.sizeLimits", "Audio up to 25 MB, video up to 100 MB.")}</p>
            </div>
          </div>
        ) : (
          <form onSubmit={make} className="flex flex-col gap-3" data-testid="notes-form">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-sm">
              <FileAudio className="h-4 w-4 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-ink" data-testid="notes-file-name">
                {shortName(file.name)}
              </span>
              <span className="text-xs text-faint">{t("office.notesScreen.fileSizeMb", "{{size}} MB", { size: formatMb(file.size) })}</span>
              <button type="button" className={BUTTON.ghost} onClick={() => setFile(null)} disabled={Boolean(stage)} aria-label={t("office.notesScreen.removeRecording", "Remove this recording")}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t("office.notesScreen.titleOptional", "Title (optional)")}
              <input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={t("office.notesScreen.titlePlaceholder", "Weekly team meeting")} data-testid="notes-title" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t("office.notesScreen.attendeesOptional", "Who was there (optional)")}
              <input className={INPUT} value={attendees} onChange={(e) => setAttendees(e.target.value)} maxLength={500} placeholder={t("office.notesScreen.attendeesPlaceholder", "Asha, Ben, Carlos")} data-testid="notes-attendees" />
            </label>
            <p className="text-xs text-faint">{t("office.notesScreen.longRecordingPrice", "Recordings longer than 20 minutes show a price before anything is charged.")}</p>
            <div>
              <button type="submit" className={BUTTON.primary} disabled={Boolean(stage)} data-testid="notes-make">
                {stage ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileText className="h-3.5 w-3.5" aria-hidden />}
                {stage ? tm(t, STAGE_TEXT[stage]) : t("office.notesScreen.make", "Make meeting notes")}
              </button>
            </div>
          </form>
        )}
        {problem ? (
          <p role="alert" className="mt-3 text-xs text-danger" data-testid="notes-problem">
            {problem}
          </p>
        ) : null}
      </section>

      <section className="mt-6" aria-label={t("office.notesScreen.earlierNotesLabel", "Earlier meeting notes")}>
        <h2 className="mb-2 text-sm font-medium text-ink">{t("office.notesScreen.earlierNotes", "Earlier notes")}</h2>
        {notes === null ? <p className="text-xs text-faint">{t("office.notesScreen.loading", "Loading…")}</p> : null}
        {notes && !notes.length ? <p className="text-xs text-faint">{notesError ? t("office.notesScreen.loadFailed", "Your earlier notes couldn't be loaded. Reload the page to try again.") : t("office.notesScreen.empty", "No meeting notes yet.")}</p> : null}
        {notes?.length ? (
          <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-raised" data-testid="notes-list">
            {notes.map((n) => (
              <li key={n.document_id}>
                <a href={docsHref(n.document_id)} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-selected">
                  <FileText className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-ink">{n.title}</span>
                  <span className="shrink-0 text-xs text-faint">{when(n.created_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </V2Page>
  );
}
