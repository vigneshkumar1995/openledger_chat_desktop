/**
 * "Ask for changes" on a view-only document, deck or sheet: the message the
 * agent gets, and the chat it goes to (the one the file was made in, so
 * the agent has its context; a new chat when that is unknown). Pure.
 */

import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { isUuid } from "./ids";

export const MAX_CHANGE_REQUEST_CHARS = 4000;

const WHAT = { document: "document", slides: "presentation", sheet: "spreadsheet" };

/** "" when the request is empty, so the dialog can't send nothing. */
export function changeRequestMessage({ kind, title, documentId, version, request }) {
  const ask = String(request ?? "").trim().slice(0, MAX_CHANGE_REQUEST_CHARS);
  if (!ask || !documentId) return "";
  const name = String(title ?? "").trim().slice(0, 200) || "Untitled";
  return `Please change my ${WHAT[kind] || "document"} "${name}" (version ${Number(version) || 1}, id ${documentId}) and make a new version:\n${ask}`;
}

export const changeRequestHref = (threadId) => (isUuid(threadId) ? `${AGENTIC_CHAT_PATH}/${threadId}` : AGENTIC_CHAT_PATH);
