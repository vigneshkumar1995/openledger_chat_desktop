"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { IDLE_RUN } from "@/lib/tools-hub/client/run-state";
import { getToolRun, startToolRun, subscribeToolRun, toolRunAction } from "@/lib/tools-hub/client/run-registry";

const serverSnapshot = () => IDLE_RUN;

/**
 * The page's view of this tool's run: the NDJSON stream, then job polling
 * when the stream hands back a job.
 *
 * ⚠️ THE RUN IS NOT THE PAGE'S. It lives in lib/tools-hub/client/run-registry.js
 * for the tab, so leaving the page no longer aborts it (it used to: the
 * server then stopped the model call and the work was lost). Coming back
 * subscribes to the same run — still going, or finished.
 *
 * `start({fields, values, submitted, kind, saveWhenAway})`: `values` is what
 * is sent (masks prepared), `submitted` what the page shows as asked,
 * `saveWhenAway` saves the finished run to History if no page is open then.
 */
export function useToolRun(slug, deps) {
  const subscribe = useCallback((fn) => subscribeToolRun(slug, fn), [slug]);
  const snapshot = useCallback(() => getToolRun(slug), [slug]);
  const state = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  const start = useCallback(
    ({ fields, values, submitted = values, kind, saveWhenAway }) => startToolRun(slug, { fields, values, submitted, kind, saveWhenAway, fetch: deps.fetch, sleep: deps.sleep }),
    [slug, deps],
  );
  const openGate = useCallback((gate) => toolRunAction(slug, { type: "gate", gate }), [slug]);
  const closeGate = useCallback(() => toolRunAction(slug, { type: "gate", gate: null }), [slug]);
  const dismissError = useCallback(() => toolRunAction(slug, { type: "dismiss" }), [slug]);
  // A sign-in / upgrade gate belongs to the visit, as it did when the run lived here: it closes with the page.
  useEffect(() => () => toolRunAction(slug, { type: "gate", gate: null }), [slug]);

  return { state, start, openGate, closeGate, dismissError };
}
