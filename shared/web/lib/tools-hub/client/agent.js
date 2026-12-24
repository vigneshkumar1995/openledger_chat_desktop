/**
 * `agent` tools: one Agentic Chat run started from the tool page with the
 * chat's own client, controller and reducer (lib/agentic-v2). This module
 * holds only what is specific to the tool page: the message built from the
 * form, the `tool` field on the run body, uploads, and refusal mapping.
 */

import { isFileSettled } from "@/lib/agentic-v2/files";
import { banner } from "./errors";
import { tx } from "@/lib/i18n/translate";

const MESSAGE_FIELD_IDS = Object.freeze(["brief", "request"]);
const DOCUMENT_TYPES = Object.freeze(new Set(["file", "audio", "video"]));
const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);

export const messageField = (fields) =>
  MESSAGE_FIELD_IDS.map((id) => fields.find((f) => f.id === id)).find(Boolean) ?? fields.find((f) => f.type === "textarea") ?? fields.find((f) => f.type === "text") ?? null;

function shownValue(field, value) {
  if (field.type === "toggle") return value === true ? "Yes" : null;
  if (field.type === "select" || field.type === "segmented") return field.options.find((o) => o.value === String(value))?.label ?? null;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

const PLAIN_TYPES = new Set(["text", "textarea", "url", "number", "select", "segmented", "toggle"]);

/** The chat message: the main text, then every other filled-in field as a "Label: value" line. */
export function agentMessage(fields, values) {
  const main = messageField(fields);
  const lines = fields
    .filter((f) => f !== main && PLAIN_TYPES.has(f.type))
    .map((f) => [f.label, shownValue(f, values[f.id])])
    .filter(([, shown]) => shown)
    .map(([label, shown]) => `${label}: ${shown}`);
  const head = main ? String(values[main.id] ?? "").trim() : "";
  return [head, lines.join("\n")].filter(Boolean).join("\n\n");
}

/** The chat's run client with the tool page's slug on every run it creates (the runs route applies the tools rule). */
export const withToolSlug = (client, slug) => ({ ...client, create: (body) => client.create({ ...body, tool: slug }) });

export class AgentUploadError extends Error {}

async function waitUntilRead(repo, stored, { sleep, now, maxMs }) {
  const started = now();
  let file = stored;
  while (!isFileSettled(file.status) && repo.getFile) {
    if (now() - started >= maxMs) throw new AgentUploadError(tx("tools:agent.slowRead", "Your file is taking a long time to read. Try again in a few minutes."));
    await sleep(now() - started < 30_000 ? 1500 : 5000);
    file = (await repo.getFile(file.id).catch(() => null)) || file;
  }
  if (file.status === "failed" || file.status === "deleted") throw new AgentUploadError(tx("tools:agent.unreadable", "That file couldn't be read. Try another one."));
  return file;
}

/**
 * Uploads the form's pictures (as run attachments) and documents (as thread
 * files, read before the run starts, the way the chat's composer sends them).
 * @returns {Promise<{attachments: object[], files: object[]}>}
 */
export async function uploadAgentInputs(fields, values, repo, { onStage = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, maxMs = 10 * 60_000, preview = () => undefined } = {}) {
  const images = fields.filter((f) => f.type === "image").flatMap((f) => asList(values[f.id]));
  const documents = fields.filter((f) => DOCUMENT_TYPES.has(f.type)).flatMap((f) => asList(values[f.id]));
  if (!images.length && !documents.length) return { attachments: [], files: [] };
  onStage("uploading");
  try {
    const attachments = await Promise.all(
      images.map(async (file) => ({ ...(await repo.uploadImage(file, { mime: file.type })), name: file.name, preview: preview(file) })),
    );
    const stored = await Promise.all(documents.map((file) => repo.uploadFile(file, { lane: "standard", mime: file.type })));
    if (stored.length) onStage("reading");
    const files = await Promise.all(stored.map((file) => waitUntilRead(repo, file, { sleep, now, maxMs })));
    return { attachments, files };
  } catch (err) {
    if (err instanceof AgentUploadError) throw err;
    throw new AgentUploadError(tx("tools:agent.uploadFailed", "Your file didn't upload. Try again."));
  }
}

/** A failed run start (controller state.error) as a workspace failure: a sheet to open or a banner. */
export function agentFailure(error) {
  const code = error?.code ?? null;
  if (error?.status === 401 || code === "unauthenticated") return { kind: "sign_in", code: "sign_in_required" };
  if (code === "no_credits") return { kind: "credits", code };
  if (error?.status === 402 || code === "upgrade_required" || code === "plan_required" || code === "allowance_used") return { kind: "upgrade", code: "upgrade_required" };
  return banner(code ?? "generic", typeof error?.message === "string" && error.message ? error.message : undefined);
}
