"use client";

/**
 * Report Quick Chat's generations to the leave warning
 * (lib/generation/active-generations.js) for as long as they run.
 *
 * Read-only: text answers come from the run registry, pictures and videos
 * from the media jobs store. Neither is started, stopped or changed here.
 * Video wins over image, image over text, so the warning names the
 * heaviest thing that would be lost.
 *
 * ⚠️ TAB-WIDE, NOT SCREEN-WIDE (2026-12-11). Both stores outlive the chat
 * screen — an answer keeps arriving after the reader opens another chat or
 * page. The report used to be a hook that cleared itself on unmount, so
 * leaving mid-answer and then closing the tab or logging out warned about
 * nothing. The screen now only STARTS one subscription for the tab; it is
 * never torn down, and it reports from the stores themselves.
 *
 * ⚠️ NOT `holdsNavigation`: these generations survive in-app navigation,
 * so moving between pages and chats never asks.
 */

import { useEffect } from "react";
import { anyRunning, subscribe } from "@/lib/chat/chat-run-registry";
import { mediaJobsSnapshot, subscribeMediaJobs } from "@/lib/chat/media-jobs";
import { setGeneration } from "@/lib/generation/active-generations";

/** The id Quick Chat reports under. One entry for the whole tab. */
export const QUICK_CHAT_GENERATION_ID = "quick-chat";

/** @param {Array<{status?: string, model?: {kind?: string}}>} jobs */
export function quickChatGenerationKind(jobs, textRunning) {
  const running = (jobs || []).filter((job) => job?.status === "running");
  if (running.some((job) => job.model?.kind === "video")) return "video";
  if (running.length) return "image";
  return textRunning ? "text" : null;
}

function report() {
  setGeneration(QUICK_CHAT_GENERATION_ID, quickChatGenerationKind(mediaJobsSnapshot(), anyRunning()));
}

let started = false;

/** Start reporting for this tab. Idempotent; never stopped. Called from an effect, so never on the server. */
export function startQuickChatGenerationReporter() {
  if (started) return;
  started = true;
  subscribe(report);
  subscribeMediaJobs(report);
  report();
}

/** Mounted by the Quick Chat screen: makes sure the tab-wide reporter is running. */
export function useQuickChatGeneration() {
  useEffect(() => {
    startQuickChatGenerationReporter();
  }, []);
}

export function __resetQuickChatReporterForTests() {
  started = false;
}
