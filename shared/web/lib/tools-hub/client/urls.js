const MEDIA_DATA =/^data:(image|audio|video)\/[a-z0-9.+-]+;base64,/i;

function protocolOf(url) {
  try {
    return new URL(url).protocol;
  } catch {
    return null;
  }
}

/** A result URL we may put in src/href: same-origin path, http(s), blob, or a media data URL. */
export function safeMediaUrl(url) {
  if (typeof url !== "string" || !url) return null;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  if (MEDIA_DATA.test(url)) return url;
  return ["https:", "http:", "blob:"].includes(protocolOf(url)) ? url : null;
}

const TEXT_FILE_DATA = /^data:(text\/plain|text\/vtt|text\/markdown|application\/x-subrip)(;charset=[a-z0-9-]+)?(;base64)?,/i;

/** A downloadable result file: anything safeMediaUrl allows, plus plain-text data URLs (SRT, VTT, TXT). */
export const safeFileUrl = (url) => safeMediaUrl(url) ?? (typeof url === "string" && TEXT_FILE_DATA.test(url) ? url : null);

/** A source link we may render: http(s) only. */
export const safeLinkUrl = (url) => (["https:", "http:"].includes(protocolOf(url)) ? url : null);
