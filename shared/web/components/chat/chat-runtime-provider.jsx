/**
 * ChatRuntimeProvider
 * ------------------------------------------------------------------
 * Wires assistant-ui to our /api/chat route and:
 *   - injects the currently selected model + Redux userApiKey into every
 *     request (body: () => ({ model, apiKey, options }))
 *   - mints the conversation id lazily on the FIRST send (client-side)
 *     and tags every request with it, so the gateway records it as the
 *     spend-log session_id (an unvalidated grouping label)
 *   - seeds the first message when arriving from the landing hero (?q=)
 *   - persists the thread to the on-device store (IndexedDB)
 *
 * Remount this component with a new `key={threadId}` to switch threads.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AssistantRuntimeProvider,
  useAui,
  WebSpeechDictationAdapter,
} from "@assistant-ui/react";
import { createContinuousDictationAdapter, withSpeechActivity } from "@/lib/chat/activity-dictation-adapter";
import { avoidsSecondCapture } from "@/lib/chat/speech-activity";
import { useChatRuntime, AssistantChatTransport } from "@assistant-ui/react-ai-sdk";
import { setGuestLimit, setChatQuota, setGuestCredits, setGuestBlocked, setGuestInsufficient } from "@/lib/chat/guest-limit-store";
import { isGuestCreditsMode, refreshGuestCredits } from "@/lib/guest/credits";
import { isGuestLimitText } from "@/lib/chat/guest-limit-marker";
import { endSlowResponse, touchSlowResponse } from "@/lib/chat/slow-response";
import { GUEST_LIMIT_MARKER } from "@/lib/chat/guest-limit-marker";
import {
  attach as attachRun,
  clearCompleted as clearCompletedRun,
  isMounted as isChatMounted,
  markMounted as markChatMounted,
  markUnmounted as markChatUnmounted,
  peekCompleted as peekCompletedRun,
  registerAbort as registerRunAbort,
  endRequest as endRunRequest,
} from "@/lib/chat/chat-run-registry";
import { useSendGate } from "@/lib/chat/send-gate";
import { modelStore } from "@/lib/chat/model-store";
import { askAfterMatureRefusal } from "@/lib/chat/mature-store";
import { agentStore } from "@/lib/chat/agent-store";
import { recentModelsStore } from "@/lib/chat/recent-models-store";
import { isAutoModel } from "@/lib/ai/auto-model-client";
import { ResizedImageAttachmentAdapter } from "@/lib/chat/image-attachment-adapter";
import { VideoAttachmentAdapter } from "@/lib/chat/video-attachment-adapter";
import { GatedTextAttachmentAdapter } from "@/lib/chat/text-attachment-adapter";
import { setComposerAttachmentAdapter } from "@/lib/chat/attachment-adapter-ref";
import {
  AudioAttachmentAdapter,
  LiveAcceptCompositeAdapter,
} from "@/lib/chat/audio-attachment-adapter";
import { getStore } from "@/lib/redux/store";
import { VIDEO_REF_PART } from "@/lib/chat/video-ref";
import { restoredVideoParts, storedVideoItem, subscribeVideoJobsFinished, VIDEO_JOB_PART_NAME } from "@/lib/chat/video-job";
import { noteSpendUsd } from "@/lib/billing/usage-store";
import { planStore } from "@/lib/chat/plan-store";
import { RESTORED_ERROR_PART } from "@/lib/chat/restored-error";
import { GENERIC_REPLY_ERROR, isLegacyGenericError } from "@/lib/chat/generic-error";
import { CONTEXT_LIMIT_MESSAGE, markContextLimit } from "@/lib/chat/context-limit-store";
import { isContextLimitRefusal } from "@/lib/chat/payload-limit";
import {
  memoriesForSend,
  extractAfterRun,
  backfillConversationSummariesForActiveScope,
  markE2eeConversation,
} from "@/lib/memory/session";
import { modeStore } from "@/lib/chat/mode-store";
import { awaitGuestApiKey } from "@/lib/guest/session";
import { isE2eeModel } from "@/lib/e2ee/constants";
import { redactE2eeHistory } from "@/lib/e2ee/redact-history";
import {
  isE2eeConversation,
  isE2eeMessage,
  markE2eeMessage,
} from "@/lib/memory/e2ee-guard";
import { noteE2eeRedaction } from "@/lib/chat/e2ee-redaction-notice-store";
import {
  dropFinishedJobsFor,
  isMediaJobRunning,
  storedMessagesFromJobs,
  subscribeMediaJobs,
} from "@/lib/chat/media-jobs";
import {
  usePublishActiveConversation,
  setConversationEnsurer,
  releaseConversationEnsurer,
} from "@/lib/chat/active-conversation";
import { resetStampsTo, stampAll, stampFor } from "@/lib/chat/turn-stamps";
import { encryptLastUserMessage } from "@/lib/e2ee/session";
import { createDebouncedSave } from "@/lib/chat/debounced-save";
import { decryptResponseStream } from "@/lib/e2ee/response-transform";

/**
 * Hand the attach button the adapter the runtime will use.
 *
 * Returns it so the registration sits inside the adapters object rather
 * than as a statement whose only effect is invisible from the call
 * site. See lib/chat/attachment-adapter-ref.js for why the button
 * cannot read this from composer state.
 */
function registerAttachmentAdapter(adapter) {
  setComposerAttachmentAdapter(adapter);
  return adapter;
}

/**
 * Stored {role,text,media?}[] -> AI SDK UIMessage[] for restoring a thread.
 *
 * `media` carries generated images restored from history; they become
 * file parts, which the Thread already knows how to render (see
 * AssistantFilePart). Without this a restored image conversation shows
 * only its prompts.
 */
/**
 * The response-metadata bits worth persisting: which model answered and
 * how long it took.
 *
 * ⚠️ WITHOUT THIS THE HEADER EMPTIES ON REFRESH. Both are computed per
 * stream — the model arrives as message metadata from the route, the
 * duration from assistant-ui's client-side timing tracker — so a
 * conversation rebuilt from storage or from the spend log has neither
 * unless it is carried across explicitly.
 */
function metadataOf(message) {
  const meta = message?.metadata;
  const model = meta?.custom?.model;
  const durationMs = meta?.timing?.totalStreamTime;
  const out = {};
  if (model?.id) out.model = { id: model.id, label: model.label || model.id };
  if (typeof durationMs === "number" && Number.isFinite(durationMs)) {
    out.durationMs = durationMs;
  }
  return out;
}

/**
 * The citations an answer carried, flattened for storage.
 *
 * Small on purpose — a URL, a title, a domain. Unlike generated media
 * (1–3 MB an image, see toStored) a few dozen of these fit in the
 * localStorage budget without evicting real conversations.
 */
function sourcesOf(message) {
  const out = [];
  const seen = new Set();
  for (const part of message?.content || []) {
    if (part?.type !== "source" || part.sourceType !== "url" || !part.url) continue;
    if (seen.has(part.url)) continue;
    seen.add(part.url);
    out.push({
      url: part.url,
      ...(part.title ? { title: part.title } : {}),
      ...(part.id ? { id: part.id } : {}),
    });
  }
  return out;
}

/**
 * Why a turn failed, if it did.
 *
 * ⚠️ THE TEXT IS ON `status`, NOT IN THE CONTENT. A failed run produces
 * `status: {type:"incomplete", reason:"error", error: "..."}` and NO
 * parts at all — which is why it used to persist as an empty assistant
 * message. Callers fold this into `text` so the failure reads as the
 * assistant's reply on reload.
 */
function errorOf(message) {
  const status = message?.status;
  if (status?.type !== "incomplete" || status.reason !== "error") return null;
  const raw = status.error;
  const text = typeof raw === "string" ? raw : raw?.message;
  return text?.trim() ? text.trim() : null;
}

/** What a generation that was still running when the page went away restores as. */
const INTERRUPTED_GENERATION = "This generation was interrupted before it finished.";

/**
 * A stored row as the thread should get it: rows of a generation still
 * running in this tab are left to its live card, and a `pending` answer
 * whose generation is gone (the page reloaded) restores as a failed turn
 * that offers a retry.
 */
function restorableRow(row) {
  if (row?.jobId && isMediaJobRunning(row.jobId)) return null;
  if (!row?.pending) return row;
  const { pending: _pending, ...rest } = row;
  return { ...rest, failed: true, text: rest.text || INTERRUPTED_GENERATION };
}

function toUIMessages(stored) {
  if (!stored?.length) return undefined;
  const restored = stored.map((raw, i) => {
    const m = restorableRow(raw);
    if (!m) return null;
    /*
     * Round-trips the ordering key: without this the runtime stamps a
     * restored message with the time it was LOADED, and the next save
     * would write that back — a conversation would re-order itself a
     * little more on every reopen.
     */
    const createdAt = Number.isFinite(m?.at) ? new Date(m.at) : undefined;
    const parts = [];
    /**
     * Prefer message text. Legacy rows stored failures under `error`
     * (red card on restore); fold those into text so they render as a
     * normal assistant reply.
     */
    /**
     * ⚠️ THE LAST FALLBACK IS WHAT STOPS A FAILURE RENDERING AS A BLANK
     * TURN. A row marked `failed` with no words — however it got that way
     * — used to restore as a bare model header with empty space under it,
     * which reads as a broken app rather than as a generation that did
     * not happen. The storage side fills the gap too (toStored), but that
     * only lands on the NEXT save; this is what puts something on screen
     * the first time the conversation is opened.
     */
    const body =
      (typeof m.text === "string" && m.text.trim() && m.text) ||
      (typeof m.error === "string" && m.error.trim() && m.error) ||
      (m.failed ? GENERIC_REPLY_ERROR : "") ||
      "";
    if (body) parts.push({ type: "text", text: body });
    for (const item of m.media || []) {
      if (item?.kind === "video" && item.videoId) {
        // Videos stay on the gateway (behind auth) rather than being
        // inlined like images, so they replay through our proxy — a
        // <video> element can send the session cookie but not a header.
        parts.push(...restoredVideoParts(item));
        continue;
      }
      if (!item?.url) continue;
      parts.push({
        type: "file",
        mediaType: item.mediaType || "image/png",
        url: item.url,
      });
    }

    /**
     * The failure that ended a turn which had ALREADY answered. `body`
     * is the answer; this is what went wrong after it.
     *
     * Skipped when the error IS the body — a turn that produced nothing
     * but a failure folds the message into `text`, and re-adding it here
     * would print it twice.
     *
     * A data part rather than an error status, because the run it
     * describes is over: an error status would render assistant-ui's
     * Retry, offering to re-run something that finished long ago. See
     * lib/chat/restored-error.js.
     */
    if (typeof m.error === "string" && m.error.trim() && m.error !== body) {
      parts.push({ type: `data-${RESTORED_ERROR_PART}`, data: { error: m.error } });
    }

    // A message with no renderable parts would break the thread; keep an
    // empty text part as a floor.
    if (parts.length === 0) parts.push({ type: "text", text: m.text || "" });

    /**
     * Citations. Source parts render nothing on their own — assistant-ui
     * renders them as `() => null` — and are picked up as a group by
     * SourceCitations, so their position among the parts does not matter.
     */
    for (const source of m.sources || []) {
      if (!source?.url) continue;
      parts.push({
        type: "source-url",
        sourceId: source.id || source.url,
        url: source.url,
        ...(source.title ? { title: source.title } : {}),
        ...(source.provider
          ? { providerMetadata: { openledger: { provider: source.provider } } }
          : {}),
      });
    }

    /**
     * `custom` is the only bucket that survives assistant-ui's metadata
     * allow-list; `timing` is on that list in its own right. The client
     * timing tracker holds nothing for a restored id, so what is set
     * here is what the header reads.
     */
    const metadata = {};
    // Both live in `custom` because it is the only bucket that survives;
    // built as one object so neither can overwrite the other.
    const custom = {};
    if (m.model?.id) custom.model = m.model;
    // An image's prompt rating, for the Share gate (lib/chat/media-share-gate.js).
    if (typeof m.contentPolicy === "string") custom.contentPolicy = m.contentPolicy;
    // Sent E2EE: kept so a later send to a normal model leaves it out
    // (lib/e2ee/redact-history.js) — the user turn records no model.
    if (m.e2ee === true) custom.e2ee = true;
    /**
     * Carried so the action row can hide Image/Video on a restored
     * failure exactly as it does on a live one.
     *
     * ⚠️ THE SECOND TEST IS FOR HISTORY WRITTEN BEFORE THE FLAG EXISTED.
     * Those rows hold the failure as ordinary text and nothing else, so
     * without recognising the sentence they come back indistinguishable
     * from an answer — and the row offers to generate a picture from the
     * apology. Recognised at READ time only; nothing stored is rewritten.
     */
    if (m.failed || isLegacyGenericError(m)) custom.failed = true;
    /**
     * ⚠️ WHY it failed, carried alongside THAT it failed. A blocked
     * generation is drawn as its own card rather than as an error
     * notice, and the card branches on this — never on the sentence,
     * which is copy for a human and gets reworded. Rows written before
     * this existed simply have no code, which reads as "no claim" and
     * falls back to the notice, exactly as they do today.
     *
     * The options come back for the same reason: a retry offered on a
     * restored card replays the shape that was originally asked for,
     * not whatever the composer shows now.
     */
    if (m.failed && typeof m.errorCode === "string") custom.errorCode = m.errorCode;
    if (m.failed && m.options && typeof m.options === "object") {
      custom.options = m.options;
    }
    if (m.failed && typeof m.prompt === "string" && m.prompt) {
      custom.prompt = m.prompt;
    }
    if (typeof m.jobId === "string") custom.jobId = m.jobId;
    if (Object.keys(custom).length) metadata.custom = custom;
    if (typeof m.durationMs === "number") {
      metadata.timing = { totalStreamTime: m.durationMs };
    }

    return {
      id: `restored-${i}`,
      role: m.role,
      parts,
      ...(createdAt ? { createdAt } : {}),
      ...(Object.keys(metadata).length ? { metadata } : {}),
    };
  });
  const kept = restored.filter(Boolean);
  return kept.length ? kept : undefined;
}

/**
 * The media a message carries, pulled out of its parts and normalised.
 *
 * Shared by toStored (persistence) and toShareable (sharing) so both see
 * media the same way — a stored conversation and a shared one must not
 * disagree about what pictures a turn had.
 *
 * ⚠️ THAT AGREEMENT COVERS GENERATED MEDIA ONLY. Pictures the READER
 * attached are not in `content` at all (see attachedMediaOf) and the two
 * callers deliberately differ on them: persistence keeps them, sharing
 * does not. Publishing a conversation must not publish a photo somebody
 * uploaded into it.
 *
 * Items are one of:
 *   { kind: "image", mediaType, url }   url is a data: URL
 *   { kind: "video", videoId }          the DURABLE gateway id
 *   { kind: "video", mediaUrl }         freshly generated, no durable id
 *
 * ⚠️ THE PART FIELDS ARE RENAMED ON THE WAY IN. The route writes
 * `{url, mediaType}`; assistant-ui hands back `{data, mimeType}` — the
 * same rename that turns `data-media-progress` into a part NAMED
 * "media-progress". Both spellings are accepted.
 */
function mediaPartsOf(message) {
  const parts = message?.content || [];
  const media = [];

  for (const part of parts) {
    if (part?.type === "data" && part.name === VIDEO_REF_PART) {
      const videoId = part.data?.videoId;
      if (typeof videoId === "string" && videoId) media.push({ kind: "video", videoId });
      continue;
    }
    if (part?.type !== "file") continue;

    const src = typeof part.data === "string" ? part.data : part.url;
    const mime = part.mimeType || part.mediaType || "";
    if (typeof src !== "string" || !src) continue;

    if (src.startsWith("data:image/")) {
      media.push({ kind: "image", mediaType: mime || "image/png", url: src });
      continue;
    }
    // Bare base64 with the type alongside it — see AssistantFilePart,
    // which rebuilds the data: URL the same way.
    if (mime.startsWith("image/") && !src.startsWith("/") && !/^https?:/i.test(src)) {
      media.push({ kind: "image", mediaType: mime, url: `data:${mime};base64,${src}` });
      continue;
    }
    // A RESTORED video: toUIMessages rebuilds it as this proxy URL, and
    // the id inside is the durable one.
    const restored = src.match(/^\/api\/video\?id=([^&]+)/);
    if (restored) {
      media.push({ kind: "video", videoId: decodeURIComponent(restored[1]) });
      continue;
    }
    /**
     * A freshly generated video: /api/media/<id>, which expires in an
     * hour. `?v=` carries the durable id for anything generated since
     * that was added; older messages have only the ephemeral URL, kept
     * as a marker for handleShare to resolve.
     */
    const ephemeral = src.match(/^\/api\/media\/(m_[\w-]+)(?:\?(.*))?$/);
    if (ephemeral && (mime.startsWith("video/") || !mime)) {
      const durable = new URLSearchParams(ephemeral[2] || "").get("v");
      media.push(
        durable
          ? { kind: "video", videoId: durable }
          : { kind: "video", mediaUrl: `/api/media/${ephemeral[1]}` },
      );
    }
  }

  // One video can arrive twice (file part `?v=` AND the data-video-ref
  // part) — de-dupe so it doesn't become two players downstream.
  const seen = new Set();
  return media.filter((item) => {
    const key = item.videoId || item.mediaUrl || item.url;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Images the READER attached to their own message.
 * ------------------------------------------------------------------
 * ⚠️ A USER'S PICTURE IS NOT IN `content`, WHICH IS WHY IT WAS BEING
 * LOST. assistant-ui's ThreadUserMessage carries `content` AND a
 * separate `attachments` array, and the AI SDK converter deliberately
 * filters file parts OUT of a user message's content and rebuilds them
 * as attachments (@assistant-ui/ai-sdk convertMessage). mediaPartsOf
 * reads content, so it never saw them: measured, a vision chat sent
 * `file(url)` and stored `{"role":"user","text":"..."}` — the picture
 * was gone from history on the next reload, and from every later
 * request made from that history.
 *
 * ⚠️ PERSISTENCE ONLY. toShareable does NOT call this, on purpose.
 * Sharing a chat publishes it, and a reader who uploaded a personal
 * photo to ask about it has not agreed to publish the photo. Storage is
 * local to their own device; the feed is not.
 *
 * Both attachment shapes are accepted: the composer's image adapter
 * produces `{type:"image", image}`, the restore path's file parts come
 * back as `{type:"file", data, mimeType}`.
 */
function attachedMediaOf(message) {
  const out = [];
  for (const attachment of message?.attachments || []) {
    for (const part of attachment?.content || []) {
      const src = part?.type === "image" ? part.image : part?.type === "file" ? part.data : null;
      /* Only data: images round-trip. A remote URL would be stored as a
         link we cannot guarantee still resolves, and a non-image
         attachment has nothing to render. */
      if (typeof src !== "string" || !src.startsWith("data:image/")) continue;
      out.push({
        kind: "image",
        /* Read from the URL itself rather than from the attachment:
           it is the one copy of the type that cannot disagree with the
           bytes it precedes. */
        mediaType: /^data:([^;,]+)/.exec(src)?.[1] || "image/png",
        url: src,
      });
    }
  }
  return out;
}

/**
 * ThreadMessage[] -> {role, text, media?, ...}[] for the IndexedDB store.
 *
 * Images ride along as inline data: URLs; the store extracts them into
 * content-addressed blob rows on write (see conversation-store-idb
 * saveMessages). Videos keep only their durable id — the bytes stay on
 * the gateway. An ephemeral-only video (no durable id) is dropped: it
 * cannot be replayed after the hour is up.
 *
 * Failed turns store the error string as `text` (the assistant reply),
 * not a separate `error` field — so reload shows them as normal answers.
 */
/**
 * ⚠️ `createdAt` IS NO LONGER CONSULTED FOR ORDER, AND DROPPING IT IS
 * THE FIX.
 *
 * This file used to own a `stampOf` that read
 * `if (m?.createdAt) return +new Date(m.createdAt)`, with a first-seen
 * map behind it for messages that arrived without one. The runtime
 * always supplies a createdAt — but REWRITES it on every update, so all
 * four messages of a two-turn conversation came out carrying one
 * identical instant (measured), the fallback never ran, and every row
 * was saved with the same `at`. A media generation has a real start
 * time, so sorting it against that could not work: the values all tied
 * and the tiebreak is array index, which is what put a picture outside
 * its place on screen and in storage alike.
 *
 * The first-seen map that was always meant to do this now does it
 * alone, in lib/chat/turn-stamps.js — where the live thread reads the
 * SAME values instead of deriving its own.
 */

/**
 * A message's text, as the markdown it will be rendered from.
 *
 * ⚠️ THE SEPARATOR IS THE WHOLE FUNCTION. These used to be joined
 * with "", which silently deleted the line break between two blocks and
 * broke every answer that paused for a tool call. An answer arrives as
 * SEVERAL text parts, and live the renderer draws each as its own
 * markdown block — so joining with nothing made the stored copy render
 * differently from the one the reader just watched arrive.
 *
 * It was not only cosmetic. Markdown opens a fenced block only when the
 * fence starts a line, so when a part boundary fell immediately before
 * one, the stored text read
 *
 *     …price for October 2026:```chart
 *
 * and the chart came back as literal text with the rest of the answer
 * swallowed into a code block. Measured: identical input renders a
 * chart live and prose after reload, and the two differ by exactly the
 * newline this join removed. See lib/chat/open-glued-fence.js, which
 * repairs the conversations already written that way.
 *
 * The rule is "exactly one blank line between blocks": trailing and
 * leading whitespace AT THE SEAM is normalised so a part that already
 * ended with a newline does not gain a third. The FIRST block's head
 * and the LAST block's tail are left exactly as they are — leading
 * indentation there is content, and four spaces is a code block.
 */
function markdownOfParts(message) {
  const blocks = (message?.content || [])
    .filter((p) => p.type === "text")
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .filter((t) => t.trim().length > 0);
  if (blocks.length === 0) return "";
  return blocks.reduce(
    (acc, block) => `${acc.replace(/\s+$/, "")}\n\n${block.replace(/^\s+/, "")}`,
  );
}

const videoJobPartOf = (message) =>
  (message?.content || []).find((p) => p?.type === "data" && p.name === VIDEO_JOB_PART_NAME)?.data;

function toStored(messages) {
  return messages.map((m) => {
    const sources = sourcesOf(m);
    const videoJob = videoJobPartOf(m);
    /* Generated media AND whatever the reader attached. De-duplicated
       because mediaPartsOf only de-dupes within itself; the two lists
       cannot normally overlap (a user file part is filtered out of
       content) but a future converter change must not silently double
       a picture in history. */
    const seenMedia = new Set();
    const media = [...mediaPartsOf(m), ...attachedMediaOf(m)]
      .filter((item) => {
        const key = item.videoId || item.mediaUrl || item.url;
        if (!key || seenMedia.has(key)) return false;
        seenMedia.add(key);
        return true;
      })
      .map((item) =>
        item.kind === "image"
          ? { kind: "image", mediaType: item.mediaType, dataUrl: item.url }
          : item.videoId
            ? storedVideoItem(item.videoId, videoJob)
            : null,
      )
      .filter(Boolean);
    const textFromParts = markdownOfParts(m);
    const err = errorOf(m);
    /**
     * ⚠️ A RESTORED FAILURE HAS NO ERROR STATUS LEFT TO READ, AND THAT IS
     * WHY THIS SECOND SOURCE EXISTS.
     *
     * `errorOf` reads `m.status`, which only a LIVE turn carries. Once a
     * conversation is reloaded the failure lives in metadata instead
     * (toUIMessages sets custom.failed). Deriving the flag from status
     * alone meant the FIRST re-save after any reload wrote the row back
     * without it — silently downgrading a failed turn to an ordinary
     * reply. Measured: stored `failed: true`, reload, stored `failed:
     * null`, and by the second load the moderation notice rendered as
     * prose with Copy, Regenerate and Generate video beside it — the row
     * offering to make a video out of the refusal that stopped one.
     *
     * The generic wording survived this because isLegacyGenericError
     * recognises it by text. Every SPECIFIC error — moderation, quota,
     * "no longer offered" — had nothing to rescue it.
     */
    const wasFailed = m?.metadata?.custom?.failed === true;
    const failed = Boolean(err) || wasFailed;

    // Empty failed turns have the message on status only — promote it.
    let text = textFromParts.trim() ? textFromParts : err || textFromParts;
    /**
     * ⚠️ A FAILED TURN IS NEVER STORED WITHOUT WORDS. If one reaches here
     * with nothing to say — no text parts and no readable error on the
     * status — the row would persist as a content-less assistant message
     * and come back as a bare header with empty space under it, which
     * reads as a broken app rather than as a generation that did not
     * happen. A sentence we own is better than a blank turn.
     *
     * It can only ADD text where there is none, so it can never overwrite
     * a real answer.
     */
    if (!text.trim() && failed && m.role === "assistant") {
      text = GENERIC_REPLY_ERROR;
    }
    /**
     * ⚠️ AN ANSWER THAT FAILED HALFWAY CARRIES BOTH, AND FOLDING THEM
     * INTO ONE FIELD THREW ONE AWAY.
     *
     * When a turn streams some text and THEN fails — a malformed
     * citation annotation does exactly this — `text` wins and the error
     * had nowhere left to go. The row then looked identical to a
     * complete answer, so on reload the reader saw a reply that stops
     * mid-thought with nothing saying it broke. Measured: live showed
     * the text AND the failure, the stored row kept only the text.
     *
     * Kept ONLY when the text is real. A turn whose sole content is the
     * failure still folds the message into `text` — that is the
     * behaviour the error display was built around, and duplicating it
     * into both fields would render it twice.
     */
    const keepError = err && textFromParts.trim() ? err : null;
    return {
      role: m.role,
      text,
      /*
       * ⚠️ THE ONLY THING THAT CAN ORDER A TURN AGAINST A GENERATION.
       * Media jobs run outside the runtime, so a reply and a picture
       * requested in one order could be written in another; without a
       * time on the row there is nothing left at read time to put them
       * back.
       */
      at: stampFor(m?.id),
      ...metadataOf(m),
      // See toUIMessages: the flag that keeps this turn from a normal model.
      ...(isE2eeMessage(m) ? { e2ee: true } : {}),
      ...(sources.length ? { sources } : {}),
      ...(keepError ? { error: keepError } : {}),
      /**
       * ⚠️ THAT THIS TURN FAILED IS STATE, NOT PROSE — and storing only
       * the prose is what let a failure keep the full action row.
       *
       * A failed turn's message is written as ordinary `text`, so a
       * reloaded conversation cannot tell it from an answer: `errored`
       * reads false, and the row offers Image and Video, which then
       * propose generating a picture FROM the error sentence. Measured:
       * live showed Regenerate alone, the same turn after a reload
       * showed Copy, Regenerate, Image and Video.
       *
       * A boolean rather than a second copy of the message: for a turn
       * with no text the error IS the text, and storing it twice would
       * have to be de-duplicated on the way back out.
       */
      ...(failed ? { failed: true } : {}),
      /* The prompt rating the Share gate reads; without it a reloaded
         image from a filterless model would lose Share (fails closed). */
      ...(typeof m?.metadata?.custom?.contentPolicy === "string"
        ? { contentPolicy: m.metadata.custom.contentPolicy }
        : {}),
      /**
       * ⚠️ CARRIED BACK OUT, FOR EXACTLY THE REASON `failed` IS ABOVE.
       * A re-save after a reload reads these out of metadata — the only
       * place they still exist — so omitting them would wipe the code
       * on the FIRST save after any reload and the blocked card would
       * degrade to the generic notice on the second load. That is the
       * same one-reload-delayed loss the `wasFailed` note above was
       * written about; this is its sibling.
       */
      ...(failed && typeof m?.metadata?.custom?.errorCode === "string"
        ? { errorCode: m.metadata.custom.errorCode }
        : {}),
      ...(failed && m?.metadata?.custom?.options
        ? { options: m.metadata.custom.options }
        : {}),
      ...(failed && typeof m?.metadata?.custom?.prompt === "string"
        ? { prompt: m.metadata.custom.prompt }
        : {}),
      ...(typeof m?.metadata?.custom?.jobId === "string" ? { jobId: m.metadata.custom.jobId } : {}),
      ...(media.length ? { media } : {}),
    };
  });
}

/**
 * ThreadMessage[] -> {role, text, media?}[] for SHARING.
 *
 * The counterpart to toStored: same turns, media kept as playable URLs
 * rather than store refs. Built on demand at share time, persisted
 * nowhere. Videos contribute their DURABLE id (or an ephemeral marker
 * handleShare resolves), never the hour-limited playback URL.
 */
export function toShareable(messages) {
  return (messages || []).map((m) => {
    const media = mediaPartsOf(m);
    /**
     * ⚠️ THE ERROR IS NOT SHARED AS THE ANSWER. Persistence folds a
     * failed turn's message into `text` so the reader sees it on reload
     * — but sharing PUBLISHES, and posting "I couldn't complete that
     * reply" to the community feed states it as the assistant's reply to
     * anyone who opens it. A turn that produced nothing shares as
     * nothing, exactly as it did before failures were folded in.
     */
    const textFromParts = markdownOfParts(m);
    const out = {
      role: m.role,
      text: textFromParts,
      ...metadataOf(m),
    };
    if (media.length) out.media = media;
    return out;
  });
}

/**
 * Texts of the last few user turns, newest last, for memory retrieval.
 * E2EE turns are left out: their plaintext must not reach our servers.
 */
function recentUserTexts(messages, limit = 3) {
  return (messages || [])
    .filter((m) => m?.role === "user" && !isE2eeMessage(m))
    .map((m) =>
      (m.parts || [])
        .filter((p) => p?.type === "text")
        .map((p) => p.text || "")
        .join("")
        .trim(),
    )
    .filter(Boolean)
    .slice(-limit);
}

/**
 * The reader's clock, for answers about "today" or "tonight".
 * `localTime` is ISO 8601 with the local offset; toISOString() would
 * give UTC and lose it.
 */
export function clientContext(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const offset = -now.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const localTime =
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  let timeZone;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* unknown zone: the offset in localTime still places the reader */
  }
  const locale = typeof navigator !== "undefined" ? navigator.language : undefined;
  return {
    ...(timeZone ? { timeZone } : {}),
    ...(locale ? { locale } : {}),
    localTime,
  };
}

/**
 * Request fields every classic chat send carries besides the messages:
 * the reader's clock, and the memory retrieval's document chunks and
 * running recap of this conversation (facts and other conversations'
 * recaps go out as `memories` / `conversationSummaries`).
 */
export function requestContextFields(memoryResult, now = new Date()) {
  const summary = memoryResult?.threadSummary;
  const fileChunks = Array.isArray(memoryResult?.fileChunks) ? memoryResult.fileChunks : [];
  return {
    clientContext: clientContext(now),
    fileChunks: fileChunks.length ? fileChunks : undefined,
    threadSummary: typeof summary === "string" && summary.trim() ? summary : undefined,
  };
}

/** First user message as plain text — becomes the conversation title. */
function firstUserText(messages) {
  const message = messages?.find((m) => m?.role === "user");
  if (!message) return "";
  return (message.parts || [])
    .filter((p) => p?.type === "text")
    .map((p) => p.text || "")
    .join("")
    .trim();
}

/**
 * A failed request, as a sentence rather than as a JSON body.
 *
 * ⚠️ THE SDK SURFACES THE BODY VERBATIM. Our routes refuse with
 * `{ "error": "…" }`, and that whole string — braces, quotes and
 * backslash escapes — was what landed in the thread's error notice:
 * `{"error":"Unknown model \"gpt-3.5-turbo\"."}`. The notice is built
 * to carry a sentence (components/chat/error-notice.jsx), so the body is
 * unwrapped to one here, at the single place every route's failure
 * passes through.
 *
 * Falls back to the raw text whenever the body is not our shape: a
 * gateway or proxy error is still better shown than swallowed.
 *
 * @param {Response} response - a non-ok response, body unread
 * @returns {Promise<Response>} the same status, carrying plain text
 */
/**
 * Is this 429 the guest cap, and what did it say?
 *
 * Returns null for any other 429 — a provider rate limit is a different
 * thing and keeps its ordinary failure path.
 */
async function readGuestLimitRefusal(response) {
  try {
    const body = await response.clone().json();
    if (body?.code !== "guest_limit") return null;
    /* The guest-credits refusal (2026-12-15): the store takes the balance,
       not a daily count, and the card composes its own sentence. */
    /* Some credits left, fewer than this request needs (2026-12-15). */
    if (body.reason === "insufficient") {
      const left = Number(body.credits?.remaining);
      const allowance = Number(body.credits?.allowance);
      return {
        credits: true,
        insufficient: true,
        message: "",
        remaining: Number.isFinite(left) ? left : null,
        allowance: Number.isFinite(allowance) ? allowance : null,
        failed: false,
      };
    }
    if (typeof body.reason === "string" && body.reason.startsWith("credits")) {
      const left = Number(body.credits?.remaining);
      const allowance = Number(body.credits?.allowance);
      return {
        credits: true,
        message: "",
        remaining: Number.isFinite(left) ? left : null,
        allowance: Number.isFinite(allowance) ? allowance : null,
        failed: body.reason !== "credits",
      };
    }
    const remaining = Number(body.remainingMessages);
    const perDay = Number(body.messagesPerDay);
    return {
      message: typeof body.error === "string" ? body.error : "",
      remaining: Number.isFinite(remaining) ? remaining : 0,
      perDay: Number.isFinite(perDay) ? perDay : null,
    };
  } catch {
    return null;
  }
}

/**
 * ⚠️ A FAILURE THE THREAD DELIBERATELY DOES NOT DRAW. The turn still
 * fails — the runtime must not think an answer arrived — but the
 * composer is already showing the reason, and repeating it inside the
 * conversation is the exact thing this change set removed. The marker
 * is what RenderText keys off; see GUEST_LIMIT_MARKER.
 */
function guestLimitFailure(message) {
  return new Response(`${GUEST_LIMIT_MARKER}${message}`, {
    status: 429,
    statusText: "Too Many Requests",
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * The conversation is too big to send, as a failed turn.
 *
 * ⚠️ NO MARKER, UNLIKE THE GUEST CAP DIRECTLY ABOVE, AND THE
 * DIFFERENCE IS REAL. That one suppresses its turn because no message
 * was ever sent — the composer refused it. This message WAS sent and
 * did fail, so the turn is a true record of something that happened,
 * and the brief asks for our sentence in place of the proxy's HTML
 * rather than for silence.
 *
 * ⚠️ AND THE PROXY'S OWN BODY IS DROPPED ENTIRELY. It is an HTML error
 * page; `readableFailure` finds no JSON in it and hands the whole
 * document to the runtime as the assistant's text, which is exactly
 * what the reader was shown.
 */
function contextLimitFailure() {
  return new Response(CONTEXT_LIMIT_MESSAGE, {
    status: 413,
    statusText: "Payload Too Large",
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

/**
 * Pull `chatQuota` out of the UI stream without touching the bytes the
 * runtime reads. Each capped chat writes `{ limit, remaining }` after
 * the gateway counts the send.
 */
function watchChatQuota(response, signal, slowKey) {
  if (!response.body) {
    endSlowResponse(slowKey);
    return response;
  }
  const [forSdk, forQuota] = response.body.tee();
  readChatQuotaStream(forQuota, signal, slowKey);
  return new Response(forSdk, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

/**
 * The quota a capped chat reports, out of its own SSE frames.
 *
 * ⚠️ PARSED, NOT PATTERN-MATCHED. This used to scan the raw bytes for
 *
 *   /"chatQuota"\s*:\s*\{\s*"limit"\s*:\s*(\d+)\s*,\s*"remaining"\s*:\s*(\d+)/
 *
 * which silently required the backend to emit `limit` BEFORE
 * `remaining`, with that exact punctuation. Reorder the two keys,
 * pretty-print the payload or rename either field and the match simply
 * never fires: no error, no fallback, the counter just stops updating
 * and nothing says so. Reading the frame as JSON and looking the field
 * up by name is indifferent to all of that.
 *
 * ⚠️ IT SEARCHES THE WHOLE FRAME, because `chatQuota` is metadata and
 * the producer is free to nest it (top level, `data`, `messageMetadata`
 * …). Bounded depth so a deep payload cannot make this expensive.
 *
 * ⚠️ AND IT STOPS WHEN THE SEND DOES. Without the signal this kept
 * draining its branch of the tee long after the screen was gone — the
 * run registry does that deliberately because it still needs the
 * answer; a counter nobody is looking at does not.
 */
function findChatQuota(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 6) return null;
  const direct = value.chatQuota;
  if (direct && typeof direct === "object") {
    const limit = Number(direct.limit);
    const remaining = Number(direct.remaining);
    if (Number.isFinite(limit) && Number.isFinite(remaining)) {
      return { limit, remaining };
    }
  }
  for (const nested of Object.values(value)) {
    const found = findChatQuota(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

function readChatQuotaStream(body, signal, slowKey) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  /* A guest's balance moves with every answer, so it is re-read when the
     answer ends — however it ends. No-op for a signed-in reader. */
  const stop = () => {
    endSlowResponse(slowKey);
    refreshGuestCredits();
    return reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
  }
  const pump = () => {
    reader.read().then(({ done, value }) => {
      if (done) {
        endSlowResponse(slowKey);
        refreshGuestCredits();
        return;
      }
      /* ⚠️ EVERY CHUNK, ON THE TEE — the cheapest honest signal there
         is. This half of the stream exists already (for quota) and the
         SDK reads the other half, so watching here cannot slow, buffer
         or consume the bytes the thread renders. Any chunk at all is a
         sign of life, including ones this parser does not understand. */
      touchSlowResponse(slowKey);
      buf += decoder.decode(value, { stream: true });
      /* SSE frames are newline-delimited and a chunk can split one, so
         the tail is kept until its newline arrives. */
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const frame = JSON.parse(payload);
          /* The gateway refused this guest (its own cap): the server marks
             that error, and the card replaces it — no count involved. */
          if (frame?.type === "error" && isGuestLimitText(frame.errorText)) {
            setGuestBlocked();
            continue;
          }
          /* ⚠️ A GUEST GETS NO DAILY COUNT (2026-12-15). The gateway still
             sends x-chat-quota-* for guest keys; applying it put the old
             "N of 5" back on screen. Guests see credits only. */
          const found = findChatQuota(frame);
          if (found && !isGuestCreditsMode()) setChatQuota(found);
        } catch {
          /* not a frame we understand — the next one may be */
        }
      }
      pump();
    }).catch(() => {
      /* The tee broke (cancelled, or the connection dropped). Whatever
         happened, this request is no longer producing, so the watch
         must not outlive it and strand the message on screen. */
      endSlowResponse(slowKey);
      refreshGuestCredits();
    });
  };
  pump();
}

async function readableFailure(response, modelId = null) {
  const text = await response.text();
  let message = text;
  let code = null;
  try {
    const body = JSON.parse(text);
    const unwrapped = body?.error || body?.detail || body?.message;
    if (typeof unwrapped === "string" && unwrapped) message = unwrapped;
    code = body?.code ?? null;
  } catch {
    /* not JSON — the body already IS the message */
  }
  if (response.status === 403 && code) {
    const model = modelStore.getCatalog().find((m) => m.id === modelId) || (modelId ? { id: modelId } : null);
    askAfterMatureRefusal(code, model);
  }
  return new Response(message, {
    status: response.status,
    statusText: response.statusText,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

export function ChatRuntimeProvider({
  threadId,
  isDraft,
  repo,
  initialStored,
  autoSendText,
  draftText,
  onPersist,
  onShareableChange,
  onRunningChange,
  onConversationCreated,
  isVisible = true,
  children,
}) {
  /**
   * Conversation identity for THIS mount. A draft has no id until the
   * first send — creating one per "New Chat" click would leave a trail
   * of empty conversations (locally and, worse, server-side).
   * `creating` de-duplicates concurrent sends racing to create it.
   */
  const conversation = useRef({ id: isDraft ? null : threadId, creating: null });

  // Read inside the transport, which lives outside React's render cycle.
  const repoRef = useRef(repo);
  const createdRef = useRef(onConversationCreated);
  useEffect(() => {
    repoRef.current = repo;
  }, [repo]);
  useEffect(() => {
    createdRef.current = onConversationCreated;
  }, [onConversationCreated]);

  /** Resolve (creating if needed) the conversation id for a send. */
  const ensureConversation = useCallback(async (messages) => {
    const current = conversation.current;
    if (current.id) return current.id;
    if (current.creating) return current.creating;

    const backend = repoRef.current;
    if (!backend) return null;

    const promise = (async () => {
      try {
        const created = await backend.create({
          title: firstUserText(messages),
          model: modelStore.get(),
          // Optional, and only present in an agent conversation — the
          // same value the send below carries as `agentId`.
          agentId: agentStore.get(),
        });
        conversation.current = { id: created.id, creating: null };
        createdRef.current?.(created.id);
        return created.id;
      } catch (err) {
        // Never block the user's message on a history failure — send it
        // untagged and let this turn go unrecorded.
        console.error("[chat] Failed to create conversation:", err);
        conversation.current = { id: null, creating: null };
        return null;
      }
    })();

    conversation.current = { ...current, creating: promise };
    return promise;
  }, []);

  // The transport is built once and calls back into ensureConversation
  // when a request is actually sent. The linter sees that callback reach
  // refs and attributes it to this useMemo, but nothing here reads a ref
  // during render — the reads happen per-send, outside the render cycle.
  /* eslint-disable react-hooks/refs */
  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: "/api/chat",
        /**
         * Only wraps the E2EE model's response — every other request's
         * body carries a plain `model` string, checked here before
         * deciding whether decryption is even relevant. Decryption
         * itself happens in lib/e2ee/response-transform.js; this is
         * just the one hook the AI SDK exposes for touching a response
         * before its own SSE parser consumes it.
         */
        fetch: async (input, init) => {
          /**
           * ⚠️ THE BODY IS NOT ALWAYS ON `init`. Depending on how the
           * transport calls through, the request can arrive as a
           * Request object carrying its own body with `init` empty —
           * in which case `init?.body` is undefined and everything
           * keyed off it silently does nothing. That is how the first
           * version of the run recording came to be a no-op: no
           * conversationId, so nothing was ever recorded, and the only
           * symptom was an answer that still vanished.
           *
           * Reading both shapes costs one clone and removes the guess.
           * Note the model check below has always had this same
           * fragility.
           */
          let sent = null;
          try {
            if (init?.body) sent = JSON.parse(init.body);
            else if (typeof input?.clone === "function") {
              sent = JSON.parse(await input.clone().text());
            }
          } catch {
            /* malformed body - not our concern, fall through untouched */
          }
          const requestedModel = sent?.model ?? null;
          const conversationId = sent?.conversationId ?? null;

          /**
           * ⚠️ THE REQUEST IS DETACHED FROM THE RUNTIME'S LIFETIME, AND
           * THIS IS THE ROOT-CAUSE FIX FOR CLASSIC CHAT.
           *
           * The AI SDK passes an AbortSignal on `init`, and it fires
           * when the runtime is DISPOSED as well as when the reader
           * presses ■. Measured: navigating away rejects the in-flight
           * request with "AbortError: signal is aborted without
           * reason", which is why an answer never survived leaving the
           * page. (An earlier reading of @assistant-ui's source
           * suggested nothing aborted; that was wrong — the signal
           * comes from the `ai` transport layer, not from assistant-ui.)
           *
           * So the fetch runs on OUR controller, and the SDK's signal
           * only reaches it when the chat is still on screen — i.e.
           * when the abort is the reader's doing. See markMounted.
           */
          const own = new AbortController();
          registerRunAbort(conversationId, own);
          const lifecycle = init?.signal;
          if (lifecycle) {
            const relay = () => {
              if (isChatMounted(conversationId)) own.abort(lifecycle.reason);
            };
            if (lifecycle.aborted) relay();
            else lifecycle.addEventListener("abort", relay, { once: true });
          }

          /**
           * ⚠️ ORDER MATTERS HERE, AND GETTING IT WRONG IS SILENT IN
           * SOURCE AND LOUD IN PRODUCTION. The request has to be issued
           * AFTER the controller exists: an earlier arrangement left the
           * fetch above its own `const own`, which the bundler minified
           * into "Cannot access 'i' before initialization" — rendered
           * to the reader as the assistant's reply.
           */
          /**
           * Start the long-wait watch BEFORE the request goes out, so
           * the clock covers the part with no stream to listen to — a
           * backend that takes four minutes to send its first byte is
           * exactly the case this is for. Every exit below ends it;
           * see endSlowResponse in readChatQuotaStream for the normal
           * one. Nothing here can cancel the request.
           */
          const slowKey = `chat:${conversationId ?? "draft"}`;
          touchSlowResponse(slowKey);

          let response;
          try {
            response = await fetch(input, { ...init, signal: own.signal });
          } catch (err) {
            endSlowResponse(slowKey);
            throw err;
          } finally {
            /* The wait for the first byte is over; a streaming answer is
               reported by attachRun below from here on. */
            endRunRequest(conversationId, own);
          }

          /**
           * The guest's daily allowance ran out mid-flight.
           *
           * ⚠️ THE BACKSTOP, NOT THE MAIN PATH. The composer refuses a
           * send once the cap is known (see thread.jsx), so this is
           * reached only when the cap was spent somewhere this tab could
           * not see — a second tab, or the very request that crossed the
           * line. Recording it here means the notice appears beside the
           * input either way.
           *
           * ⚠️ MATCHED ON `code`, NOT ON THE PROSE. The sentence is the
           * backend's and we print it verbatim, so it is exactly the
           * thing that must not be load-bearing.
           */
          if (response.status === 429) {
            const limit = await readGuestLimitRefusal(response);
            if (limit?.insufficient) {
              endSlowResponse(slowKey);
              setGuestInsufficient({ remaining: limit.remaining ?? undefined, allowance: limit.allowance });
              return guestLimitFailure("");
            }
            if (limit?.credits) {
              endSlowResponse(slowKey);
              setGuestCredits({
                remaining: limit.remaining ?? undefined,
                allowance: limit.allowance,
                /* A 429 always blocks, with or without a count. */
                failed: limit.failed || limit.remaining === null,
              });
              return guestLimitFailure("");
            }
            if (limit) {
              endSlowResponse(slowKey);
              setGuestLimit(limit.message, {
                remaining: limit.remaining,
                perDay: limit.perDay,
              });
              return guestLimitFailure(limit.message);
            }
          }

          /**
           * The conversation has grown past what can be sent at all.
           *
           * ⚠️ THIS 413 DID NOT COME FROM OUR SERVER, WHICH IS WHY IT
           * HAS TO BE HANDLED HERE. The proxy in front of this
           * application refuses the request body before Next runs, so
           * nothing server-side saw it and nothing server-side can
           * reword it — app/api/chat/route.js's own classifier never
           * ran. The body is that proxy's HTML error page, and
           * readableFailure below would hand the whole document to the
           * runtime as the assistant's reply. Measured: that is exactly
           * what the reader was shown.
           *
           * ⚠️ AND NOT EVERY 413 IS THIS ONE. Our route refuses an
           * oversized attachment with a 413 of its own, which the
           * reader can fix by sending a smaller file — locking the
           * conversation for that would be wrong. The two are told
           * apart by a code the route stamps; see payload-limit.js.
           */
          if (response.status === 413) {
            /* Read ONCE: a body cannot be consumed twice, so the text
               is carried to whichever branch wants it. */
            const body = await response.text().catch(() => "");
            endSlowResponse(slowKey);
            if (isContextLimitRefusal(413, body)) {
              markContextLimit(conversationId);
              return contextLimitFailure();
            }
            return readableFailure(
              new Response(body, {
                status: response.status,
                statusText: response.statusText,
              }),
            );
          }

          /**
           * A refusal has no stream to decrypt and no SSE to parse, so it
           * is unwrapped before either — see readableFailure.
           */
          if (!response.ok) {
            endSlowResponse(slowKey);
            refreshGuestCredits();
            return readableFailure(response, requestedModel);
          }

          /* `lifecycle` is the SDK's own signal — it fires both when the
             reader presses ■ and when the route unmounts, which is
             exactly when this counter stops being worth reading. */
          const watched = watchChatQuota(response, lifecycle, slowKey);

          if (isE2eeModel(requestedModel)) {
            /**
             * ⚠️ E2EE IS DELIBERATELY NOT RECORDED. The whole point of
             * that mode is that this process never holds the plaintext;
             * teeing the stream to keep a copy of the answer would put
             * it in a module store for the lifetime of the tab, which
             * is precisely what it exists to prevent. An E2EE answer is
             * therefore still lost on navigation, and that is the
             * correct trade.
             */
            return decryptResponseStream(watched, requestedModel);
          }
          /**
           * Everything else is recorded so the answer survives leaving
           * the page — see lib/chat/chat-run-registry.js. assistant-ui
           * gets an untouched stream either way.
           */
          return attachRun(conversationId, watched);
        },
        // Resolved per-request so model + user apiKey + mode options stay current.
        body: () => {
          const userApiKey = getStore().getState().auth.userApiKey;
          const model = modelStore.get();
          /*
           * A request is about to go out with this model, which is what
           * "recently used" means — not that it was clicked in the
           * picker.
           *
           * ⚠️ AUTO IS DELIBERATELY NOT RECORDED. Auto resolves to some
           * model server-side, and listing that resolution would put
           * models in the reader's history that they never chose. Auto
           * is already pinned to the top of the picker anyway.
           */
          if (!isAutoModel(model)) recentModelsStore.record(model);
          return {
            model,
            apiKey: userApiKey?.apiKey || undefined,
            options: modelStore.getOptions(),
            agentId: agentStore.get(),
            /**
             * Only Auto reads this. Plan gating is otherwise a CLIENT
             * concern — the picker greys locked models out — so the
             * route never needed the plan. Auto picks the model itself,
             * with no picker in the way, and would happily land on one
             * the gateway then refuses.
             */
            planId: planStore.get(),
          };
        },
        /**
         * Adds the conversation id, which needs the outgoing messages
         * (for the title) and so cannot come from `body` above.
         *
         * AssistantChatTransport uses our returned body VERBATIM, so the
         * fields it would otherwise add — id / messages / trigger /
         * messageId / metadata — must be carried over explicitly.
         */
        prepareSendMessagesRequest: async (request) => {
          const isE2ee = isE2eeModel(modelStore.get());

          /**
           * ⚠️ E2EE SKIPS MEMORY ENTIRELY, NOT JUST INJECTION.
           * memoriesForSend sends message text to our own embedding API
           * — calling it at all would leak the plaintext this mode
           * exists to protect, even though nothing downstream would
           * have used the result. Same reasoning as auto-model's
           * memory-disabled path, just for a different reason (privacy,
           * not capability).
           */
          /**
           * THE GATEWAY CREDENTIAL, RESOLVED HERE AND NOT IN `body`.
           *
           * ⚠️ `body` ABOVE IS SYNCHRONOUS, AND THAT WAS THE BUG. A
           * guest's key is minted by an effect on mount
           * (components/providers/user-info-fetcher.jsx); arriving at
           * /chat?q= from the landing hero auto-sends in that SAME
           * mount, so a synchronous read of Redux found `null` and the
           * message went out with no credential — answered 401 "Guest
           * session not ready" by app/api/chat/route.js. Measured
           * against a ZERO-LATENCY local backend it still failed, so
           * this was never a timing fluke: a network round trip cannot
           * beat a mount effect.
           *
           * ⚠️ THIS HOOK, BECAUSE IT IS THE ONLY ASYNC CHOKEPOINT EVERY
           * SEND PATH GOES THROUGH — the landing auto-send, the Send
           * button, Enter and regenerate alike. Gating the auto-send
           * effect instead would have fixed one caller and left the
           * same hole open for a guest who pastes and hits Enter before
           * the mint lands; the composer has two send paths and they do
           * not share a guard (see components/chat/voice-chat-button.jsx).
           *
           * ⚠️ THE MESSAGE IS ALREADY ON SCREEN WHILE THIS WAITS.
           * `thread.append` runs before the transport is asked for a
           * request, so the user sees their turn immediately and only
           * the network call is held — which is why nothing needs to be
           * disabled in the composer.
           *
           * ⚠️ READ FROM THE STORE, NOT FROM `request.body`. A
           * signed-in reader's key must survive this untouched, and
           * reading it back out of the body would make that depend on
           * assistant-ui still merging `body` the way it does today.
           * An empty key is correct for a signed-in reader whose
           * /proxyllm/keys/fetch has not answered — the route falls
           * back to GATEWAY_API_KEY for them, and only guests 401.
           */
          const auth = getStore().getState().auth;
          const ownApiKey = auth.userApiKey?.apiKey || "";
          const needsGuestKey = !auth.authToken && !ownApiKey;

          const [conversationId, memoryResult, e2ee, guestApiKey] = await Promise.all([
            ensureConversation(request.messages),
            isE2ee
              ? Promise.resolve(null)
              : memoriesForSend({
                  messages: request.messages,
                  recentUserTexts: recentUserTexts(request.messages),
                  conversationId: conversation.current.id,
                  model:
                    modelStore
                      .getCatalog()
                      .find((m) => m.id === modelStore.get()) || null,
                }),
            isE2ee
              ? encryptLastUserMessage(modelStore.get(), request.messages)
              : Promise.resolve(undefined),
            /* In parallel with the three above, not after them: the
               mint is usually already in flight from mount, so this
               adds nothing to a send that was going to work anyway. */
            needsGuestKey ? awaitGuestApiKey() : Promise.resolve(""),
          ]);

          /* ⚠️ Memory never reads this conversation again once an E2EE
             message went out in it (lib/memory/e2ee-guard.js). */
          if (isE2ee && conversationId) markE2eeConversation(conversationId);
          /* The turn going out now is E2EE: flag it, so it is stored as
             such and never resent in the clear after a model switch. */
          if (isE2ee) {
            const outgoing = request.messages.findLast((m) => m.role === "user");
            if (outgoing) markE2eeMessage(outgoing.id);
          }

          const memories = memoryResult?.facts || [];
          const conversationSummaries = memoryResult?.summaries || [];

          /**
           * ⚠️ REDACTED, NOT JUST THE LATEST TURN. `request.messages` is
           * the full thread so far — resending it verbatim would leak
           * every earlier E2EE turn's plaintext to our own server too,
           * not just protect the current one. The real content already
           * left the browser once, encrypted, via `e2ee` above; nothing
           * here needs to carry it a second time in the clear.
           */
          let messages = isE2ee
            ? request.messages.map((m) =>
                m.role === "user" || m.role === "assistant"
                  ? { ...m, parts: [{ type: "text", text: "[E2EE]" }] }
                  : m,
              )
            : request.messages;

          /**
           * ⚠️ THE OTHER DIRECTION: E2EE THEN A NORMAL MODEL. The same
           * full-thread resend would post every earlier E2EE prompt and
           * its decrypted answer to /api/chat in plain text. Those turns
           * go as a placeholder instead, flagged so the route strips them
           * again if one ever slips through (lib/e2ee/redact-history.js).
           */
          if (!isE2ee) {
            const conversationIsE2ee = isE2eeConversation({ conversationId, messages: request.messages });
            const out = redactE2eeHistory(request.messages, { isE2eeMessage, conversationIsE2ee });
            if (out.redacted) {
              messages = out.messages;
              noteE2eeRedaction(conversationId);
            }
          }

          return {
            body: {
              ...request.body, // assistant-ui context + the body above
              // After the spread on purpose: this is the RESOLVED value,
              // not the one `body` read synchronously before the guest
              // mint had landed.
              apiKey: ownApiKey || guestApiKey || undefined,
              id: request.id,
              messages,
              trigger: request.trigger,
              messageId: request.messageId,
              metadata: request.requestMetadata,
              /**
               * The client-minted conversation id. The gateway records
               * it verbatim as the spend-log `session_id` — an
               * unvalidated grouping label, nothing keys off it (cost is
               * attributed by API key). Lets support still see a user's
               * turns grouped into conversations.
               */
              conversationId: conversationId || undefined,
              // Client-side memory (Venice model): retrieved here, folded
              // into `system` by /api/chat, never shown in the transcript.
              memories: memories.length ? memories : undefined,
              conversationSummaries: conversationSummaries.length
                ? conversationSummaries
                : undefined,
              ...requestContextFields(memoryResult),
              /**
               * Which vendor should serve this turn, or undefined for
               * the gateway's default routing.
               *
               * ⚠️ READ FROM THE STORE AT SEND TIME, like the model
               * above it — this callback lives outside React, so a
               * value captured in a closure would be whatever was
               * selected when the transport was built, not when the
               * message was sent.
               *
               * `undefined` when unset, so the body is byte-identical
               * to what it was before modes existed.
               */
              mode: modeStore.get() || undefined,
              // See lib/e2ee/session.js — already-encrypted, to the
              // model's public key. app/api/chat/route.js's
              // handleE2eeCompletion never decrypts this, only relays it.
              e2ee,
            },
          };
        },
      }),
    [ensureConversation],
  );
  /* eslint-enable react-hooks/refs */

  // Attachments (image + audio + text) and voice dictation. Dictation
  // is only added in browsers that support the Web Speech API.
  //
  // ⚠️ THE AUDIO ADAPTER GATES ITSELF, which is why adding it here
  // costs the other models nothing. Its `accept` is a getter that
  // returns a type matching no file unless the selected model takes
  // audio — so the file dialog, paste and drag all behave exactly as
  // they did on every chat, image and video model. See
  // lib/chat/audio-attachment-adapter.js.
  const adapters = useMemo(() => {
    const a = {
      attachments: registerAttachmentAdapter(new LiveAcceptCompositeAdapter([
        new ResizedImageAttachmentAdapter(),
        new AudioAttachmentAdapter(),
        /* Video-to-video source clips. Its `accept` is a live getter
           like the audio one, so it offers nothing unless a
           video-to-video model is selected. */
        new VideoAttachmentAdapter(),
        new GatedTextAttachmentAdapter(),
      ])),
    };
    if (
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition)
    ) {
      // Desktop: assistant-ui's own adapter, plus speech activity for the wave meter.
      // Phones and tablets: one dictation that survives the browser ending its own
      // speech sessions (lib/chat/continuous-recognition.js).
      a.dictation = avoidsSecondCapture()
        ? createContinuousDictationAdapter()
        : withSpeechActivity(new WebSpeechDictationAdapter());
      // The words fill the box live; typing meanwhile would race them, so it is read-only until Stop.
      a.dictation.disableInputDuringDictation = true;
    }
    return a;
  }, []);

  /**
   * Hand the conversation creator to the media-job dispatcher, which has
   * no other way to reach it — see lib/chat/active-conversation.js.
   */
  useEffect(() => {
    /**
     * ⚠️ ONLY THE VISIBLE CONVERSATION. A conversation answering in the
     * background stays mounted with no screen; if it published its
     * creator too, whichever mounted last won, and a picture asked for
     * on screen could be filed under the hidden chat.
     */
    if (!isVisible) return undefined;
    setConversationEnsurer(ensureConversation);
    return () => releaseConversationEnsurer(ensureConversation);
  }, [ensureConversation, isVisible]);

  /**
   * One-time catch-up pass so conversations that already existed before
   * conversation summaries shipped become recallable too. This provider
   * remounts per conversation, so this fires on every chat open — cheap
   * no-op after the first success (see
   * settings.conversationBackfillDone in lib/memory/constants.js).
   * Fire-and-forget, never blocks render.
   */
  useEffect(() => {
    backfillConversationSummariesForActiveScope();
  }, []);

  /**
   * ⚠️ THE STORED ORDER KEYS COME BACK WITH THE CONVERSATION, and
   * they come back HERE because this provider is remounted per
   * conversation (chat-screen.jsx keys it on the thread). One effect,
   * on mount, replaces the previous conversation's stamps with this
   * one's — so the next save reproduces the rows exactly and the store
   * skips the write, which is what keeps a chat in its place in Recent
   * Chats when it is only being read.
   *
   * In an effect, never during render: the module's whole contract is
   * that stamps are a side effect (see lib/chat/turn-stamps.js), and
   * seeding during render is what made the first attempt at this race
   * the clear that used to live in ThreadSideEffects.
   */
  useEffect(() => {
    resetStampsTo(initialStored);
  }, [initialStored]);

  /**
   * An answer that finished while this conversation had no screen.
   *
   * ⚠️ READ ONCE, AT MOUNT, AND REMOVED AS IT IS READ. The runtime below
   * is created with these messages and then owns them; the existing
   * persistence effect saves them like any other turn, so no new
   * storage path is involved. Leaving the copy in the registry would
   * append the same answer again on the next mount.
   *
   * ⚠️ useState, NOT useMemo. A memo may be re-evaluated, and taking
   * the answer twice would lose it — the second read returns null and
   * the first result has already been thrown away.
   */
  /**
   * ⚠️ `threadId`, NOT `conversation.id`. `conversation` is a REF
   * (useRef above), so `conversation.id` is undefined — reading it here
   * made this whole restore a silent no-op, which the refs lint rule
   * caught before any test did. A draft has no stored id and so cannot
   * have a run waiting for it.
   */
  const runKey = isDraft ? null : threadId;
  const [pendingAnswer] = useState(() => peekCompletedRun(runKey));
  /**
   * ⚠️ WHAT MAKES ■ STILL WORK. The transport only honours the SDK's
   * abort signal while this is registered; once the screen is gone, an
   * abort is the route changing and the answer is allowed to finish.
   */
  useEffect(() => {
    markChatMounted(runKey);
    return () => markChatUnmounted(runKey);
  }, [runKey]);
  /* Released only once the runtime below owns it — see clearCompleted. */
  useEffect(() => {
    if (pendingAnswer) clearCompletedRun(runKey);
  }, [pendingAnswer, runKey]);

  const seededMessages = useMemo(() => {
    const base = toUIMessages(initialStored);
    if (!pendingAnswer?.text) return base;
    /**
     * ⚠️ THE ANSWER MAY ALREADY BE IN THE CONVERSATION, and appending it
     * anyway is how it came to be shown twice.
     *
     * The registry writes a backgrounded answer straight to storage
     * (persistAnswer) as well as keeping this in-memory copy, so by the
     * time a runtime mounts the restored messages usually ALREADY end
     * with it. Appending then produced two adjacent assistant turns,
     * which coalesce into one whose text is the answer twice — and the
     * persistence effect wrote that back, so it survived a reload.
     *
     * The registry now drops its copy as soon as the answer is stored,
     * which is the real fix; this is the invariant guard, so a future
     * path that writes to storage without clearing cannot bring the
     * duplicate back.
     */
    const rows = Array.isArray(initialStored) ? initialStored : [];
    const last = rows[rows.length - 1];
    const alreadyStored =
      last?.role === "assistant" &&
      String(last.text || "").trim() === pendingAnswer.text.trim();
    if (alreadyStored) return base;
    return [
      ...base,
      {
        id: `restored-${runKey}-${base.length}`,
        role: "assistant",
        parts: [{ type: "text", text: pendingAnswer.text }],
      },
    ];
  }, [initialStored, pendingAnswer, runKey]);

  const runtime = useChatRuntime({
    transport,
    messages: seededMessages,
    adapters,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadSideEffects
        conversation={conversation}
        repo={repo}
        autoSendText={autoSendText}
        draftText={draftText}
        onPersist={onPersist}
        onShareableChange={onShareableChange}
        onRunningChange={onRunningChange}
        isVisible={isVisible}
      />
      {children}
    </AssistantRuntimeProvider>
  );
}

/** Invisible helper that lives inside the runtime so it can use hooks. */
function ThreadSideEffects({
  conversation,
  repo,
  autoSendText,
  draftText,
  onPersist,
  onShareableChange,
  onRunningChange,
  isVisible,
}) {
  const aui = useAui();
  const thread = aui.thread;
  const composer = aui.composer;

  /**
   * Held in refs so the subscription below does not depend on them: the
   * screen builds one of these per mounted conversation, so a fresh
   * function identity each render would tear down and re-establish the
   * thread subscription on every render.
   */
  const shareableRef = useRef(onShareableChange);
  const runningRef = useRef(onRunningChange);
  useEffect(() => {
    shareableRef.current = onShareableChange;
    runningRef.current = onRunningChange;
  }, [onShareableChange, onRunningChange]);
  const gate = useSendGate();
  const sentRef = useRef(false);

  // Seed the first message when we arrived from the landing hero.
  useEffect(() => {
    if (!autoSendText || sentRef.current) return;
    sentRef.current = true;

    // Signed out, this would post straight to the API without ever
    // touching the composer. Park the text in the input instead and ask
    // for a wallet — the composer sends it once the user signs in.
    if (gate.blockIfSignedOut(autoSendText)) {
      composer.setText(autoSendText);
      return;
    }

    try {
      thread.append(autoSendText);
    } catch {
      /* if append changes shape, the user can just retype — non-fatal */
    }
  }, [thread, composer, gate, autoSendText]);

  // A ?q= that was NOT armed by our hero: a draft, never a send.
  const draftedRef = useRef(false);
  useEffect(() => {
    if (!draftText || draftedRef.current) return;
    draftedRef.current = true;
    try {
      composer.setText(draftText);
    } catch {
      /* non-fatal: the reader can retype */
    }
  }, [composer, draftText]);

  /**
   * Persist the conversation to the on-device store (IndexedDB), for
   * everyone. Debounced so streaming doesn't write on every token.
   *
   * toStored carries text, media (images inline, extracted to blob rows
   * on write), citations and failed-turn errors as reply text —
   * everything a restored thread needs.
   */
  /**
   * The composer needs the conversation id to tag a media job, and sits
   * far below whoever owns it. Published rather than threaded through
   * every layer in between — see lib/chat/active-conversation.js.
   */
  /**
   * ⚠️ ONLY THE VISIBLE PROVIDER PUBLISHES — see
   * usePublishActiveConversation for why a background chat must not.
   */
  usePublishActiveConversation(conversation, isVisible);

  /**
   * Opening a conversation retires its FINISHED generations: the thread
   * rebuilds them from storage, so keeping them here as well showed each
   * one twice. Anything still running is left alone — it should survive
   * a look at another chat and be waiting on return.
   */
  const lastOpenedRef = useRef(null);
  useEffect(() => {
    /**
     * ⚠️ ONLY ON A CHANGE. `conversation` is a ref, so there is no
     * dependency that fires when it moves — this runs every render and
     * compares. Dropping on every render instead would retire a
     * generation the instant it finished, before the thread has any
     * copy of it, and the result would vanish off screen.
     */
    const id = conversation.current?.id || null;
    if (id === lastOpenedRef.current) return;
    lastOpenedRef.current = id;
    if (id) dropFinishedJobsFor(id);
    /* The stamps are adopted by ChatRuntimeProvider on mount
       (resetStampsTo) — clearing them here as well is what used to
       discard the stored ordering keys moments after they were read. */
  });

  useEffect(() => {
    /**
     * ⚠️ SUBSCRIBE ON THE CLIENT, NOT ON THE THREAD SCOPE — and the
     * guard beside it is what made the mistake silent.
     *
     * @assistant-ui/store declares subscribe() on AssistantClient
     * (types/client.d.ts) and lists "subscribe" among its RESERVED
     * SCOPE NAMES, so a scope such as `thread` can never carry one.
     * After the Oct 13 useThreadRuntime -> useAui migration these call
     * sites still reached for it on the scope, where it is undefined;
     * each defensive `typeof !== "function"` check then returned early
     * instead of throwing. Nothing errored and nothing ran: no Chat
     * message persisted from that day on, which surfaced as "Chat not
     * found" on refresh and an empty sidebar history.
     */
    if (!repo?.persistsLocally || typeof aui.subscribe !== "function") return;
    /* The thread as of the last tick, so a flush during unmount does not
       depend on a runtime that may already be torn down. */
    let latest = null;
    const persist = () => {
      // Read the id at write time: a draft is promoted mid-conversation.
      const id = conversation.current?.id;
      if (!id) return;
      try {
        const state = latest ? { messages: latest } : thread.getState();
        /**
         * ⚠️ CONCURRENT MEDIA GENERATIONS ARE APPENDED HERE, NOT FOUND IN
         * THE THREAD. They run outside the runtime (lib/chat/media-jobs.js)
         * so `thread.messages` has never heard of them — and without this
         * the very next save would write the row back without them,
         * discarding finished work the user can see on screen.
         */
        const jobRows = storedMessagesFromJobs(id);
        /* A generation's rows come from its job while it is in memory;
           the thread's restored copy of the same rows would be a second. */
        const jobIds = new Set(jobRows.map((r) => r.jobId).filter(Boolean));
        const threadRows = toStored(state.messages || []).filter(
          (r) => !r.jobId || !jobIds.has(r.jobId),
        );
        /**
         * ⚠️ MERGED BY TIME, NOT CONCATENATED — this is the ordering fix.
         *
         * A generation runs outside the runtime, so appending its rows
         * after the thread's put it last no matter when it was asked
         * for: start a picture, send a prompt while it draws, and the
         * reply — asked for second — was stored first and came back
         * above it for good.
         *
         * ⚠️ A CONVERSATION WRITTEN BEFORE THIS EXISTED IS NOT
         * SCRAMBLED BY IT. Its rows carry no time, so on reopen every
         * message is stamped at the same instant — and the tiebreak
         * below is the row's existing index, which means they keep the
         * order they already had. The `every` check is belt and braces
         * for a row that somehow still arrives without one.
         */
        const merged = [...threadRows, ...jobRows];
        const ordered = merged.every((r) => Number.isFinite(r?.at))
          ? merged
              .map((row, i) => ({ row, i }))
              .sort((a, b) => a.row.at - b.row.at || a.i - b.i)
              .map(({ row }) => row)
          : merged;
        const stored = ordered;
        if (stored.length) {
          repo.saveMessages(id, stored);
          onPersist?.();
        }
      } catch {
        /* best-effort persistence */
      }
    };
    const saver = createDebouncedSave(persist, 400);
    /**
     * ⚠️ STAMPED NOW, SAVED LATER — AND THE SPLIT MATTERS.
     *
     * Persistence is debounced by 400ms, which is right for writing to
     * IndexedDB and wrong for assigning order: the thread renders
     * immediately, so a message would sit unstamped for those 400ms and
     * the live view would have nothing to place a generation against.
     * It would fall back to the trailing slot and then jump once the
     * stamps landed. Stamping on the tick itself costs a Map lookup per
     * message and removes that window entirely.
     *
     * Reading getState() here is also what makes the stamps follow the
     * order messages actually arrived in, which is the whole key.
     */
    const schedule = () => {
      try {
        const messages = thread.getState()?.messages;
        stampAll(messages);
        if (Array.isArray(messages)) latest = messages;
      } catch {
        /* a thread that cannot be read yet simply has nothing to stamp */
      }
      saver.schedule();
    };
    /**
     * ⚠️ A PENDING SAVE IS WRITTEN, NEVER DROPPED. A finished background
     * chat is unmounted as soon as it stops running, and a tab can close,
     * both inside the 400ms window; cancelling the timer there lost the
     * final turn.
     */
    const flush = () => saver.flush();
    const flushIfHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushIfHidden);
    /**
     * ⚠️ STAMP WHAT IS ALREADY HERE, TOO. A restored conversation is
     * handed to the runtime complete, and may not tick again before the
     * reader sends something — so without this first pass its messages
     * would be unstamped and a generation could not be placed among
     * them.
     */
    schedule();
    const unsubscribe = aui.subscribe(schedule);
    // A finished generation changes nothing in the thread, so without
    // this it would never be written.
    const unsubscribeJobs = subscribeMediaJobs(schedule);
    const unsubscribeVideoJobs = subscribeVideoJobsFinished(schedule);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushIfHidden);
      if (typeof unsubscribe === "function") unsubscribe();
      unsubscribeJobs();
      unsubscribeVideoJobs();
      /**
       * ⚠️ FLUSHED, NOT DROPPED. Clearing the timer here threw away the
       * last change made within 400ms of leaving — the final tokens of
       * an answer, or the message just sent. The write runs now, from
       * the last tick's messages.
       */
      saver.flush();
    };
  }, [aui, thread, repo, conversation, onPersist]);

  /**
   * Hand the live conversation up, media included, so Share sends what
   * is on screen. Its own subscription so it also runs while a stream is
   * in flight (the persistence effect debounces).
   */
  useEffect(() => {
    if (typeof aui.subscribe !== "function") return undefined;
    const publish = () => {
      let state;
      try {
        state = thread.getState();
      } catch {
        return; // torn down mid-subscription
      }
      const messages = toShareable(state.messages || []);
      shareableRef.current?.(messages);
      /**
       * Whether it is still generating. The screen keeps a running
       * conversation MOUNTED after the user navigates away — unmounting
       * is what aborted the stream — and needs to know when it may let
       * go.
       */
      runningRef.current?.(Boolean(state.isRunning));
    };
    publish();
    const unsubscribe = aui.subscribe(publish);
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [aui, thread, conversation]);

  /**
   * A finished run has just cost money, so the sidebar's remaining
   * budget is now wrong. On the FALLING edge only: while `isRunning` is
   * true every token would otherwise trigger it.
   *
   * The gateway batch-writes spend every ~15 s, so a read right after the
   * stream closes still has the pre-run balance: noteSpendUsd schedules
   * forced re-reads past that window. The reply's cost is not known here.
   */
  useEffect(() => {
    if (typeof aui.subscribe !== "function") return;
    let wasRunning = false;
    const check = () => {
      let running = false;
      try {
        running = Boolean(thread.getState().isRunning);
      } catch {
        return; // runtime torn down mid-subscription
      }
      if (wasRunning && !running) {
        noteSpendUsd(null);
        // A reply just landed — feed the thread to the memory extractor.
        // Fire-and-forget; it runs only every Nth reply and self-gates
        // on the user's toggles.
        /* THIS thread's conversation and the model that answered in it,
           never the globals: a chat finishing in the background is not
           the one on screen. */
        try {
          const messages = thread.getState().messages || [];
          extractAfterRun({
            messages,
            // THIS provider's conversation, not the active one: a reply
            // finishing in the background belongs to its own chat.
            conversationId: conversation.current?.id || null,
            // An E2EE run is never sent to extraction or a summary.
            modelId: lastAnswerModelId(messages) || modelStore.get(),
          });
        } catch {
          /* non-fatal */
        }
      }
      wasRunning = running;
    };
    const unsubscribe = aui.subscribe(check);
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [aui, thread, conversation]);

  return null;
}

/** The model that wrote the thread's latest answer, as the route reported it. */
function lastAnswerModelId(messages) {
  return messages.findLast((m) => m?.role === "assistant")?.metadata?.custom?.model?.id || null;
}
