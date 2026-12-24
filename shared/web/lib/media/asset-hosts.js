/**
 * Our own media hosts — the one list every URL-taking path checks.
 * ------------------------------------------------------------------
 * ⚠️ EXACT HOSTNAMES, NO GENERIC STORAGE WILDCARDS. `r2.dev` and
 * `r2.cloudflarestorage.com` are shared by every Cloudflare customer, so
 * a suffix match on them allowed any attacker's public bucket. Only the
 * hosts below (and any configured) are ours.
 *
 *   - MEDIA_DOWNLOAD_HOSTS (existing, comma-separated) replaces the CDN
 *     defaults, as it always has.
 *   - MEDIA_BUCKET_HOSTS (comma-separated) adds our own bucket hostnames,
 *     e.g. `pub-<id>.r2.dev` or `<account>.r2.cloudflarestorage.com`.
 *
 *   - NEXT_PUBLIC_MEDIA_HOSTS (comma-separated) is the BROWSER's copy of
 *     the two above. Server-only variables never reach the browser, so
 *     without it a picture on our own bucket rendered as a bare link. It
 *     is read in the browser only and must mirror the server's hosts;
 *     the server's list is never widened by it.
 *
 * A bare generic storage domain in any of them is ignored, so a config
 * value cannot re-open the wildcard.
 */

/** Where the feed and landing media are served from (see lib/feed/adapt.js). */
export const DEFAULT_CDN_HOSTS = Object.freeze(["cdnopenchat.openledger.xyz", "cdnopenchat.openledger.dev"]);

const GENERIC_STORAGE = new Set([
  "r2.dev",
  "r2.cloudflarestorage.com",
  "amazonaws.com",
  "s3.amazonaws.com",
  "storage.googleapis.com",
  "blob.core.windows.net",
]);

const list = (raw) =>
  String(raw || "")
    .split(",")
    .map((s) => s.trim().toLowerCase().replace(/^\*?\./, ""))
    .filter((h) => h && !GENERIC_STORAGE.has(h));

/* Spelled out in full so Next inlines it into the browser bundle. */
const BROWSER_MEDIA_HOSTS = typeof window === "undefined" ? "" : process.env.NEXT_PUBLIC_MEDIA_HOSTS;

/** @returns {string[]} our media bucket / CDN hostnames. */
export function mediaHosts(env = process.env, { publicHosts = BROWSER_MEDIA_HOSTS } = {}) {
  const base = env.MEDIA_DOWNLOAD_HOSTS && env.MEDIA_DOWNLOAD_HOSTS.trim() ? list(env.MEDIA_DOWNLOAD_HOSTS) : [...DEFAULT_CDN_HOSTS];
  return [...new Set([...base, ...list(env.MEDIA_BUCKET_HOSTS), ...list(publicHosts)])];
}

/** Is `hostname` exactly one of our media hosts? */
export function isOurMediaHost(hostname, env = process.env, opts) {
  const host = String(hostname || "").toLowerCase();
  return Boolean(host) && mediaHosts(env, opts).includes(host);
}

/**
 * An https URL on a media host the server and the browser both know: the
 * CDN defaults plus NEXT_PUBLIC_MEDIA_HOSTS (inlined into both bundles).
 * For what renders on screen, so server HTML and the hydrated page agree.
 */
export function isPublicMediaUrl(url) {
  return isOurMediaUrl(url, {}, { publicHosts: process.env.NEXT_PUBLIC_MEDIA_HOSTS });
}

/** An https URL on one of our media hosts. */
export function isOurMediaUrl(url, env = process.env, opts) {
  try {
    const u = new URL(String(url || ""));
    return u.protocol === "https:" && isOurMediaHost(u.hostname, env, opts);
  } catch {
    return false;
  }
}
