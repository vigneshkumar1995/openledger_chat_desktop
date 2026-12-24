"use client";

import { useEffect, useState } from "react";
import { followVideoJob, isVideoJobId, markVideoJobFinished } from "./video-job";

/**
 * Where a Classic video job is, for a turn the chat runtime streamed (the
 * route ended its stream with a `data-video-job` part) or restored while
 * its job was pending. Polls until the job ends; stops when the component
 * goes away.
 * @returns {{status: string, progress: number|null, error?: string, reason?: string}}
 */
export function useVideoJob(videoId, model) {
  const [state, setState] = useState({ status: "queued", progress: null });
  useEffect(() => {
    if (!isVideoJobId(videoId)) return undefined;
    const controller = new AbortController();
    followVideoJob({
      videoId,
      model,
      immediate: true,
      signal: controller.signal,
      onUpdate: (next) => setState(next),
    }).then((outcome) => {
      if (outcome.status === "completed") {
        markVideoJobFinished(videoId);
        setState({ status: "completed", progress: 100 });
      }
      else if (outcome.status === "failed") setState({ status: "failed", progress: null, error: outcome.error, reason: outcome.reason });
    });
    return () => controller.abort();
  }, [videoId, model]);
  return state;
}
