import { readRunEvents } from "./ndjson";
import { buildRunRequest } from "./request";
import { banner, failureFromEvent, failureFromResponse } from "./errors";

/** Mirrors RUN_ID_HEADER in lib/tools-hub/server/run.js. */
export const RUN_ID_HEADER = "X-Tool-Run-Id";

const isAbort = (err, signal) => signal?.aborted || err?.name === "AbortError";

/**
 * Runs a tool and streams its events into `onEvent`. The id the server saved the run
 * under (X-Tool-Run-Id) comes first, as a `run` event made here, not by the stream.
 * @returns {Promise<{status:"ok"} | {status:"aborted"} | {status:"failed", failure:object}>}
 *   An in-stream `error` event ends the run as failed with that failure.
 */
export async function runTool({ slug, fields, values, extra, fetch: doFetch, signal, onEvent }) {
  const { url, init } = buildRunRequest({ slug, fields, values, extra });
  let res;
  try {
    res = await doFetch(url, { ...init, signal });
  } catch (err) {
    return isAbort(err, signal) ? { status: "aborted" } : { status: "failed", failure: banner("offline") };
  }
  if (!res.ok) return { status: "failed", failure: await failureFromResponse(res) };
  if (!res.body) return { status: "failed", failure: banner("generic") };
  const runId = res.headers?.get?.(RUN_ID_HEADER);
  if (runId) onEvent({ type: "run", run_id: runId });

  let failure = null;
  try {
    await readRunEvents(res.body, (event) => {
      if (event.type === "error" && !failure) failure = failureFromEvent(event);
      onEvent(event);
    });
  } catch (err) {
    if (isAbort(err, signal)) return { status: "aborted" };
    return { status: "failed", failure: failure ?? banner("dropped") };
  }
  return failure ? { status: "failed", failure } : { status: "ok" };
}
