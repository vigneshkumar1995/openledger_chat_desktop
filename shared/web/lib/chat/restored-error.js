/**
 * Legacy data-part name for a FAILED turn's error text.
 *
 * New saves fold the error into message `text` (see toStored /
 * toUIMessages in chat-runtime-provider.jsx), so restored chats render
 * failures as normal assistant replies. This constant remains only for
 * any in-session data parts that still use the old shape.
 *
 * Shared by the consumer (components/chat/thread.jsx).
 */
export const RESTORED_ERROR_PART = "restored-error";
