/** What a broken connection is called. The main process sends these words as errors; the window recognises them and offers Retry. */
export const UNREACHABLE = "Could not reach HeyOpen. Check your connection and try again.";
export const DROPPED = "The connection dropped before the answer finished. Try again.";
export const isConnectionFailure = (text) => typeof text === "string" && [UNREACHABLE, DROPPED].includes(text.trim());
