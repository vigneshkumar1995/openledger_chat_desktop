/**
 * Actions that would send end-to-end encrypted text out in plain text.
 * ------------------------------------------------------------------
 * ⚠️ AN E2EE ANSWER IS DECRYPTED ONLY IN THIS BROWSER. "Generate image /
 * video" from an answer posts the answer's text as an ordinary prompt
 * (our server, then an image or video provider), and Share posts the
 * whole conversation to our server to publish it. Both are reasonable
 * things to want — but in an E2EE chat they take the text out of the
 * encryption the chat promised, so the reader is asked first
 * (ConfirmDialog) rather than having it happen silently.
 */

import { isE2eeConversation, isE2eeMessage, messagesUseE2ee } from "@/lib/memory/e2ee-guard";

/** This answer (a live assistant-ui message) came back encrypted. */
export function answerWasEncrypted(message) {
  if (!message) return false;
  return isE2eeMessage(message) || messagesUseE2ee([message]);
}

/**
 * Any turn of this conversation went out or came back encrypted. Reads
 * the live/stored messages (answer model ids, the stored `e2ee` flag on
 * a user turn) and the per-conversation mark kept across reloads.
 */
export function conversationHasEncryptedTurns({ conversationId = null, messages = [] } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  if (list.some((m) => m?.e2ee === true || isE2eeMessage(m))) return true;
  return isE2eeConversation({ conversationId, messages: list });
}

export const LEAVE_ENCRYPTION_COPY = {
  media: {
    title: "Send this answer unencrypted?",
    message:
      "This answer was end-to-end encrypted. Generating from it sends its text in plain text to our server and the image or video provider.",
    confirmLabel: "Send and generate",
  },
  share: {
    title: "Share an encrypted chat?",
    message:
      "This chat was end-to-end encrypted. Sharing uploads it in plain text to create a public link anyone with the link can read.",
    confirmLabel: "Share anyway",
  },
};
