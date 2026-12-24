/**
 * Browser client for Sheets and Meeting notes (R2 O6/O7, plan §3.2).
 * ------------------------------------------------------------------
 * Sheets go through the BFF (`/api/agentic/v2/sheets/**`, session cookie,
 * id and size checks, plain-words errors):
 *   getSheet(id)                 GET  /sheets/:id     → {document_id, version, title, kind, spec, computed, files}
 *   saveSheet(id, spec, base)    PUT  /sheets/:id     → the new version | throws 409 {latest_version} / 422
 *   versions(id)                 GET  /sheets/:id/versions → [{id, version, created_at, source}]
 *   compute(spec, {signal})      POST /sheets/compute → {computed}
 *   importSheet(assetId)         POST /sheets/import  → {document}
 *
 * Meeting notes use the existing chat flows: the recording is uploaded
 * as a chat file (Studio `/files/uploads`, as the composer does) and an
 * Agentic Chat run is started with it, asking for meeting notes; the
 * agent's `make_meeting_notes` tool does the rest. Earlier notes are the
 * user's documents with the `meeting_notes` template (Studio
 * `GET /agentic/documents`, with the user's own JWT like the library).
 */

import { API_BASE } from "./run-client";
import { friendlyError } from "./friendly-error";
import { isFileSettled } from "./files";
import { tx } from "@/lib/i18n/translate";

const enc = encodeURIComponent;

export class SheetsApiError extends Error {
  constructor(status, body) {
    super(friendlyError({ status, code: body?.code || null, message: body?.message || "" }));
    this.name = "SheetsApiError";
    this.status = status;
    this.code = body?.code || null;
    this.body = body && typeof body === "object" ? body : null;
  }
}

export function createSheetsApi({ fetch: fetchImpl, base = API_BASE, http } = {}) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const studioHttp = async () => http || (await import("@/lib/auth/node-server-axios")).default;

  async function bff(method, path, body, { signal } = {}) {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      cache: "no-store",
      signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* empty */
    }
    if (!res.ok) throw new SheetsApiError(res.status, data);
    return data;
  }

  return {
    getSheet: (id) => bff("GET", `/sheets/${enc(id)}`).then((b) => b?.document ?? b),
    /** 201 → the new version; 409 → SheetsApiError code version_conflict, body.latest_version. */
    saveSheet: (id, spec, baseVersion) => bff("PUT", `/sheets/${enc(id)}`, { spec, base_version: baseVersion }).then((b) => b?.document ?? b),
    /** Oldest → newest is not promised; callers sort. */
    versions: (id) => bff("GET", `/sheets/${enc(id)}/versions`).then((b) => (Array.isArray(b?.versions) ? b.versions : [])),
    compute: (spec, { signal } = {}) => bff("POST", "/sheets/compute", { spec }, { signal }).then((b) => b?.computed ?? {}),
    importSheet: (assetId) => bff("POST", "/sheets/import", { asset_id: assetId }).then((b) => b?.document ?? b),

    /** The user's meeting notes, newest first: [{document_id, title, version, created_at}]. */
    async listMeetingNotes({ limit = 50 } = {}) {
      const h = await studioHttp();
      const res = await h.get("/agentic/documents", { params: { template: "meeting_notes", limit } });
      const rows = res?.data?.documents ?? res?.data?.data?.documents ?? [];
      return (Array.isArray(rows) ? rows : []).filter(isMeetingNotes).map((d) => ({
        document_id: d.document_id || d.id,
        title: typeof d.title === "string" && d.title ? d.title : tx("agents:lib.sheetsApi.meetingNotes", "Meeting notes"),
        version: d.version ?? null,
        created_at: d.created_at || null,
      }));
    },
  };
}

/** Only rows that say they are meeting notes (a Studio that ignores the filter returns every document). */
export const isMeetingNotes = (d) => Boolean(d && (d.document_id || d.id) && (d.template === "meeting_notes" || d.meta?.template === "meeting_notes" || d.spec?.template === "meeting_notes"));

/** The message that asks the agent for meeting notes from an uploaded recording. */
export function meetingNotesMessage({ fileName, title, attendees }) {
  const lines = [`Make meeting notes from the recording I attached${fileName ? ` (${fileName})` : ""}: a summary, decisions, action items with owners and dates, and open questions.`];
  const t = String(title || "").trim();
  const a = String(attendees || "").trim();
  if (t) lines.push(`Title: ${t.slice(0, 200)}`);
  if (a) lines.push(`Attendees: ${a.slice(0, 500)}`);
  return lines.join("\n");
}

/**
 * Upload a recording and start an Agentic Chat run that makes notes from it.
 * Returns the chat's thread id (the page then opens that chat, which
 * picks the running answer up). Injected pieces keep it testable.
 *
 * @param {File} file
 * @param {{title?:string, attendees?:string}} info
 * @param {{repo:{uploadFile:Function, getFile?:Function, setActiveRun?:Function}, runClient:{create:Function}, ulid:() => string, onStage?:(stage:string)=>void, signal?:AbortSignal, waitMs?:number, sleep?:Function}} deps
 */
export async function startMeetingNotes(file, info, { repo, runClient, ulid, onStage = () => {}, signal, waitMs = 10 * 60_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }) {
  onStage("uploading");
  let stored = await repo.uploadFile(file, { lane: "standard", mime: info?.mime || file.type, signal });
  if (!stored?.id) throw new SheetsApiError(502, { code: "upload_failed", message: tx("agents:lib.sheetsApi.uploadFailed", "The recording didn't upload. Try again.") });
  // The agent reads a recording only once it is transcribed ("ready"), and it
  // doesn't wait itself, so the run starts after that: a few seconds for a
  // short clip, minutes for a long video.
  const started = now();
  let reading = false;
  let checks = 0;
  while (!isFileSettled(stored.status) && repo.getFile) {
    if (signal?.aborted) throw new SheetsApiError(0, { code: "aborted", message: tx("agents:lib.sheetsApi.stopped", "Stopped.") });
    if (now() - started >= waitMs) throw new SheetsApiError(408, { code: "file_slow", message: tx("agents:lib.sheetsApi.fileSlow", "The recording is taking a long time to read. Try again in a few minutes.") });
    if (!reading && stored.status !== "uploading") {
      reading = true;
      onStage("reading");
    }
    if (checks++) await sleep(now() - started < 30_000 ? 1500 : 5000);
    stored = (await repo.getFile(stored.id).catch(() => null)) || stored;
  }
  if (stored.status === "failed" || stored.status === "deleted") throw new SheetsApiError(422, { code: "file_failed", message: tx("agents:lib.sheetsApi.fileFailed", "This recording couldn't be read. Try another file.") });
  onStage("starting");
  const query = meetingNotesMessage({ fileName: file.name, title: info?.title, attendees: info?.attendees });
  const created = await runClient.create({ query, mode: "synced", lane: "standard", engine: "react", file_ids: [stored.id], timezone: browserTimezone() });
  if (!created?.thread_id) throw new SheetsApiError(502, { code: "run_failed", message: tx("agents:lib.sheetsApi.runFailed", "The notes couldn't be started. Try again.") });
  try {
    repo.setActiveRun?.(created.thread_id, { run_id: created.run_id, events_url: created.events_url, hv: created.harness_version, turn_id: ulid(), query });
  } catch {
    /* the chat still shows the notes once they are saved */
  }
  return { threadId: created.thread_id, fileId: stored.id };
}

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

let shared = null;
export const sheetsApi = () => (shared ||= createSheetsApi());
