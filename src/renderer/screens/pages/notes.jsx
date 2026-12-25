/**
 * Meeting notes: record or drop a recording at the top, earlier notes in the
 * table below. Making notes is the web's own flow: the recording is uploaded and
 * a new Agentic Chat writes the document.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileAudio, FileText, Loader2, RefreshCw, Upload, X } from "lucide-react";
import { NotesRecorder } from "@/components/agentic-v2/office/notes-recorder";
import { useGate } from "@/components/agentic-v2/v2-page";
import { checkFile, classifyFile, formatMb, shortName, uploadErrorText } from "@/lib/agentic-v2/files";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { ulid } from "@/lib/agentic-v2/ids";
import { createRunClient } from "@/lib/agentic-v2/run-client";
import { sheetsApi, startMeetingNotes } from "@/lib/agentic-v2/sheets-api";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { popupActions } from "../../kit/actions";
import { useOnReconnect } from "../../app/connection";
import { PageFrame, PageState, Table } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { IconButton, SearchBox } from "../../workbench/controls";
import { go } from "../../workbench/history/history-provider";

const ACCEPT = ".mp3,.m4a,.wav,.webm,.ogg,.oga,.opus,.mp4,.m4v,.mov,audio/*,video/mp4,video/quicktime,video/webm";
const hrefOf = (note) => `/agentic-chat/docs/${encodeURIComponent(note.document_id)}`;

export function Notes() {
  const { t } = useTranslation("agents");
  const title = t("office.notesScreen.title", "Meeting notes");
  const gate = useGate();
  return gate ? <PageFrame title={title}>{gate}</PageFrame> : <Meetings title={title} />;
}

function Meetings({ title }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const api = useMemo(() => sheetsApi(), []);
  const [notes, setNotes] = useState(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    api.listMeetingNotes().then((all) => live && (setNotes(all), setFailed(false))).catch(() => live && (setNotes((now) => now ?? []), setFailed(true)));
    return () => {
      live = false;
    };
  }, [api, round]);
  useOnReconnect(() => setRound((n) => n + 1));
  const words = text.trim().toLowerCase();
  const shown = (notes ?? []).filter((n) => n.title.toLowerCase().includes(words));
  const open = (note, { newWindow } = {}) => (newWindow ? void window.heyopen.openWindow(hrefOf(note)) : go(hrefOf(note)));
  const collection = useCollection(shown, {
    keyOf: (n) => n.document_id,
    onOpen: open,
    onMenu: ([note]) => popupActions([{ id: "open", label: "Open", run: () => open(note) }, { id: "window", label: "Open in new window", run: () => open(note, { newWindow: true }) }]),
  });
  return (
    <PageFrame
      title={title}
      data-testid="notes-screen"
      tools={<>
        <SearchBox page className="kit-search" value={text} onChange={setText} placeholder="Search notes" onDown={collection.focus} />
        <IconButton label="Refresh" onClick={() => setRound((n) => n + 1)}><RefreshCw /></IconButton>
      </>}
      status={<span aria-live="polite">{`${shown.length} ${shown.length === 1 ? "document" : "documents"}`}</span>}
    >
      <NewNotes />
      {notes === null ? <PageState busy title={t("office.notesScreen.loading", "Loading…")} />
        : !shown.length ? <PageState icon={FileText} title={failed ? "Your earlier notes couldn’t be loaded." : notes.length ? "No notes match." : t("office.notesScreen.empty", "No meeting notes yet.")} action={failed ? <button type="button" className="wb-button" onClick={() => setRound((n) => n + 1)}>Try again</button> : null} />
        : <div data-testid="notes-list"><Table label={t("office.notesScreen.earlierNotes", "Earlier notes")} items={shown} collection={collection} columns={[
          { id: "title", label: t("office.notesScreen.earlierNotes", "Earlier notes"), cell: (n) => <span className="kit-cell-name"><FileText aria-hidden /><span className="truncate">{n.title}</span></span> },
          { id: "at", label: "Made", width: 160, min: 480, cell: (n) => (n.created_at ? new Date(n.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) : "") },
        ]} /></div>}
    </PageFrame>
  );
}

function NewNotes() {
  const { t } = useTranslation("agents");
  const repo = useMemo(() => createStudioRepository(), []);
  const runClient = useMemo(() => createRunClient(), []);
  const [file, setFile] = useState(null);
  const [name, setName] = useState("");
  const [attendees, setAttendees] = useState("");
  const [problem, setProblem] = useState(null);
  const [stage, setStage] = useState(null);
  const [over, setOver] = useState(false);
  const STAGES = { uploading: t("office.notesScreen.stage.uploading", "Uploading the recording…"), reading: t("office.notesScreen.stage.reading", "Reading the recording…"), starting: t("office.notesScreen.stage.starting", "Starting your notes…") };

  const choose = async (next) => {
    setProblem(null);
    if (!next) return undefined;
    if (!["audio", "video"].includes(classifyFile(next)?.kind)) return setProblem(t("office.notesScreen.pickRecording", "Pick an audio or video recording (MP3, M4A, WAV, OGG, WebM, MP4 or MOV)."));
    const issue = await checkFile(next);
    return issue ? setProblem(issue) : setFile(next);
  };
  const make = async (e) => {
    e.preventDefault();
    if (!file || stage) return;
    setProblem(null);
    const kind = classifyFile(file);
    try {
      const { threadId } = await startMeetingNotes(file, { title: name, attendees, mime: kind?.mime }, { repo, runClient, ulid, onStage: setStage });
      go(`/agentic-chat/${encodeURIComponent(threadId)}`);
    } catch (err) {
      setStage(null);
      setProblem(err?.name === "UploadError" ? uploadErrorText(err, { name: file.name, kind: kind?.kind }) : friendlyError(err, t("office.notesScreen.startFailed", "The notes couldn't be started. Try again.")));
    }
  };
  const hasFiles = (e) => [...e.dataTransfer.types].includes("Files");
  return (
    <section
      className="kit-drop"
      aria-label={t("office.notesScreen.newNotes", "New meeting notes")}
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!hasFiles(e) || stage) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!stage) void choose(e.dataTransfer.files[0]);
      }}
    >
      {file ? (
        <form onSubmit={make} data-testid="notes-form">
          <p className="flex items-center gap-2 text-[13px]"><FileAudio aria-hidden className="size-4 text-muted" /><b className="min-w-0 truncate font-medium" data-testid="notes-file-name">{shortName(file.name)}</b><span className="text-xs text-muted">{t("office.notesScreen.fileSizeMb", "{{size}} MB", { size: formatMb(file.size) })}</span>
            <button type="button" className="wb-icon" onClick={() => setFile(null)} disabled={Boolean(stage)} aria-label={t("office.notesScreen.removeRecording", "Remove this recording")} title={t("office.notesScreen.removeRecording", "Remove this recording")}><X /></button></p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <label>{t("office.notesScreen.titleOptional", "Title (optional)")}<input className="wb-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder={t("office.notesScreen.titlePlaceholder", "Weekly team meeting")} data-testid="notes-title" /></label>
            <label>{t("office.notesScreen.attendeesOptional", "Who was there (optional)")}<input className="wb-input" value={attendees} onChange={(e) => setAttendees(e.target.value)} maxLength={500} placeholder={t("office.notesScreen.attendeesPlaceholder", "Asha, Ben, Carlos")} data-testid="notes-attendees" /></label>
            <button type="submit" className="wb-button wb-primary kit-new" disabled={Boolean(stage)} data-testid="notes-make">{stage ? <Loader2 aria-hidden className="animate-spin" /> : <FileText aria-hidden />}{stage ? STAGES[stage] : t("office.notesScreen.make", "Make meeting notes")}</button>
          </div>
          <p className="mt-2 text-xs text-muted">{t("office.notesScreen.longRecordingPrice", "Recordings longer than 20 minutes show a price before anything is charged.")}</p>
        </form>
      ) : (
        <div className="kit-drop-choices">
          <NotesRecorder onRecorded={choose} disabled={Boolean(stage)} />
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">Or drop a recording here. {t("office.notesScreen.sizeLimits", "Audio up to 25 MB, video up to 100 MB.")}</p>
            <label className="wb-button kit-new cursor-default self-start"><Upload aria-hidden />{t("office.notesScreen.chooseFile", "Choose a file")}<input type="file" accept={ACCEPT} className="sr-only" data-testid="notes-file-input" onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }} /></label>
          </div>
        </div>
      )}
      {problem ? <p role="alert" className="mt-3 text-xs text-danger" data-testid="notes-problem">{problem}</p> : null}
    </section>
  );
}
