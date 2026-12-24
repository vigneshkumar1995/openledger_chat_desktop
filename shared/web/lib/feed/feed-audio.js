/**
 * Which Community Feed video may play sound (user, 2026-12-18).
 * ------------------------------------------------------------------
 * At most ONE. Every feed video starts muted (that is what lets it
 * autoplay at all); unmuting one makes it the audible video and so mutes
 * whichever had sound before. Unmuting it again — the same button — mutes
 * it, leaving the feed silent.
 *
 * ⚠️ ONE STORE, NOT A PROP PER TILE. Each tile reads this through
 * useFeedAudio, so the icons and the actual `muted` state of every
 * video in the feed can never disagree, whichever tile was touched.
 *
 * Per tab, like every module singleton here; nothing is persisted, so a
 * reload starts silent.
 */

"use client";

import { useSyncExternalStore } from "react";

let audibleId = null;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export const feedAudio = {
  /** The id of the video playing sound, or null. */
  get: () => audibleId,
  /** Give this video the sound (muting any other), or take it away again. */
  toggle(id) {
    audibleId = audibleId === id ? null : id;
    emit();
  },
  /** Make this video the audible one (muting any other); no toggle. */
  give(id) {
    if (audibleId === id) return;
    audibleId = id;
    emit();
  },
  /** Mute this video if it is the audible one (e.g. the browser refused sound). */
  mute(id) {
    if (audibleId !== id) return;
    audibleId = null;
    emit();
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Tests only. */
  reset() {
    audibleId = null;
    emit();
  },
};

/** True while this video is the one allowed to play sound. */
export function useFeedAudible(id) {
  return useSyncExternalStore(feedAudio.subscribe, () => feedAudio.get() === id, () => false);
}
