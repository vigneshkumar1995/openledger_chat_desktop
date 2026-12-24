/**
 * The Classic video jobs a page load was following, kept in localStorage
 * per storage scope (`u_<id>` or `g_<guestId>`, the conversation store's
 * scopes) so a reload resumes them. A record carries the prompt, so one
 * account must never read another's: the key is scoped, the old global
 * key is dropped unread, and sign-out clears the account's list.
 *
 * No heavy imports: the sign-out path loads this on every page.
 */

"use client";

import { getStore } from "@/lib/redux/store";

const LEGACY_KEY = "heyopen:pending-video-jobs:v1";
export const PENDING_VIDEO_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const pendingVideosKey = (scope) => `heyopen:${scope}:pending-video-jobs`;

export function readPendingVideos(scope) {
  if (!scope) return [];
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(pendingVideosKey(scope)) || "[]");
    return Array.isArray(list)
      ? list.filter((r) => r?.jobId && r?.videoId && Date.now() - (r.startedAt || 0) < PENDING_VIDEO_MAX_AGE_MS)
      : [];
  } catch {
    return [];
  }
}

export function writePendingVideos(scope, list) {
  if (!scope) return;
  try {
    if (list.length) globalThis.localStorage?.setItem(pendingVideosKey(scope), JSON.stringify(list));
    else globalThis.localStorage?.removeItem(pendingVideosKey(scope));
  } catch {
    /* private mode or full: the video still finishes, it just won't resume */
  }
}

export function dropLegacyPendingVideos() {
  try {
    globalThis.localStorage?.removeItem(LEGACY_KEY);
  } catch {
    /* nothing to drop */
  }
}

/** Call before the auth state is cleared: it reads whose list to drop. */
export function clearPendingVideosOnSignOut() {
  dropLegacyPendingVideos();
  let id;
  try {
    id = getStore().getState().auth?.userInfo?.id;
  } catch {
    return;
  }
  if (id != null) writePendingVideos(`u_${id}`, []);
}
