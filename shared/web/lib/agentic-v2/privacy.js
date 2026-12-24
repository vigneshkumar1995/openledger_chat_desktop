/**
 * Privacy and data controls (M3, plan §3.3): retention choices, the plain
 * words for where things live, the typed phrase for "delete everything",
 * and the export poller.
 */

import { tx } from "@/lib/i18n/translate";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";

export const RETENTION_OPTIONS = [
  lazyText({ value: 30, label: msg("agents:lib.privacy.retention.days30", "30 days") }),
  lazyText({ value: 90, label: msg("agents:lib.privacy.retention.days90", "90 days") }),
  lazyText({ value: 365, label: msg("agents:lib.privacy.retention.year", "1 year") }),
  lazyText({ value: null, label: msg("agents:lib.privacy.retention.forever", "Forever") }),
];

/** 30 | 90 | 365 | null (forever, the default). Anything else → undefined (not a valid choice). */
export function cleanRetention(v) {
  if (v === null || v === "forever" || v === "") return null;
  const n = Number(v);
  return [30, 90, 365].includes(n) ? n : undefined;
}

export const DELETE_ALL_PHRASE = "DELETE MY DATA";
export const deleteConfirmed = (typed) => String(typed || "").trim() === DELETE_ALL_PHRASE;

/** What is stored where, in plain words (no internal names). */
export const DATA_PATHS = [
  lazyText({
    id: "synced",
    title: msg("agents:lib.privacy.paths.synced.title", "Synced chats"),
    body: msg("agents:lib.privacy.paths.synced.body", "Saved to your account so you can open them on any device. Messages, pictures, videos and files you add are kept until you delete them or your retention setting removes them."),
  }),
  lazyText({
    id: "device",
    title: msg("agents:lib.privacy.paths.device.title", "On this device"),
    body: msg("agents:lib.privacy.paths.device.body", "Kept only in this browser. They are never uploaded to your account, so they disappear if you clear this browser's data. Answers are still written by our service while you chat."),
  }),
  lazyText({
    id: "temporary",
    title: msg("agents:lib.privacy.paths.temporary.title", "Temporary chats"),
    body: msg("agents:lib.privacy.paths.temporary.body", "Not saved anywhere. When you leave the page the chat is gone. Memory is not used or updated."),
  }),
  lazyText({
    id: "memory",
    title: msg("agents:lib.privacy.paths.memory.title", "Memory"),
    body: msg("agents:lib.privacy.paths.memory.body", "Short notes the assistant keeps about you, like your name or preferences. You can see, edit and delete every note in Memory."),
  }),
];

/**
 * Start an export and wait for its ZIP.
 *   start() → {export_id};  status(id) → {status, url?}
 * Resolves {status:"ready", url} or {status:"failed"}; rejects on abort/timeout.
 */
export async function pollExport({ start, status, onUpdate = () => {}, intervalMs = 2000, timeoutMs = 10 * 60_000, signal, sleep } = {}) {
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const { export_id: id } = (await start()) || {};
  if (!id) throw new Error(tx("agents:lib.privacy.exportNotStarted", "The export could not be started."));
  onUpdate({ status: "pending", export_id: id });
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (signal?.aborted) throw new Error("aborted");
    let s = null;
    try {
      s = await status(id);
    } catch {
      /* transient: keep polling */
    }
    const st = s?.status;
    if (st === "ready" || st === "done" || st === "complete") {
      if (typeof s.url === "string" && /^https?:\/\//.test(s.url)) {
        const out = { status: "ready", url: s.url, export_id: id };
        onUpdate(out);
        return out;
      }
    }
    if (st === "failed" || st === "error") {
      onUpdate({ status: "failed", export_id: id });
      return { status: "failed", export_id: id };
    }
    if (st) onUpdate({ status: "pending", export_id: id });
    await wait(intervalMs);
  }
  throw new Error(tx("agents:lib.privacy.exportSlow", "The export is taking longer than expected. Try again later."));
}
