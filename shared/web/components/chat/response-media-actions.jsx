/**
 * "Generate an image / a video from this answer" — two buttons on the
 * assistant action bar.
 * ------------------------------------------------------------------
 * ⚠️ HOW GENERATION IS ACTUALLY TRIGGERED, because there is no
 * "generate media" call to make.
 *
 * Media is produced by the ordinary send path: /api/chat branches on the
 * KIND of the selected model, and its image and video branches read the
 * LAST USER MESSAGE as the prompt (lastUserPrompt in
 * app/api/chat/route.js). The transport reads the model from the store
 * at send time and takes no per-request override, so a button here can
 * only do two things:
 *
 *   1. point the model store at a model of the wanted kind, and
 *   2. append the answer's text as a new user turn.
 *
 * Which is exactly what the home "Generate" quick action does by way of
 * ?kind=image → modelStore.selectKind.
 *
 * Two consequences fall out of that and are not bugs:
 *
 *   - The prompt is VISIBLE as a user bubble. The route reads only the
 *     last user message, so the answer's text has to be inside it.
 *   - The picker STAYS on the media model afterwards. Restoring it here
 *     would race the send — the transport reads the store
 *     asynchronously, after append() has returned — and the existing
 *     quick action leaves it switched too.
 */

"use client";

import { useState } from "react";
import { Image as ImageIcon, Video as VideoIcon } from "lucide-react";
import { useAuiState } from "@assistant-ui/react";
import { useSendGate } from "@/lib/chat/send-gate";
import { modelStore, useModelCatalog } from "@/lib/chat/model-store";
import { modeStore } from "@/lib/chat/mode-store";
import { planStore } from "@/lib/chat/plan-store";
import { startMediaJob } from "@/lib/chat/media-jobs";
import { getActiveConversationId } from "@/lib/chat/active-conversation";
import { answerWasEncrypted, LEAVE_ENCRYPTION_COPY } from "@/lib/chat/e2ee-plaintext-guard";
import { ConfirmDialog } from "./confirm-dialog";
import { useTranslation } from "react-i18next";

/**
 * How much of an answer becomes the prompt.
 *
 * Image providers cap prompt length, and a 2,000-word essay fed to one
 * produces noise rather than a picture of what it says. Truncating is
 * the honest cheap option; summarising the answer first would be truer
 * to "based on this response" but costs an extra model call.
 */
/**
 * ⚠️ THIS BOUNDS THE STORED MESSAGE, NOT THE PROVIDER'S PROMPT.
 *
 * The two are no longer the same thing. The message keeps the answer's
 * structure so the request bubble can re-render it; the ~900 characters
 * an image provider actually wants are cut from it in the API, after the
 * fenced widgets have been removed there (see mediaPrompt in
 * app/api/chat/route.js). Bounding the message at 900 as well starved
 * the display: one table's JSON is most of that budget.
 */
const MAX_PROMPT_CHARS = 4000;

const LEAD = {
  image: "Create an image based on this:",
  video: "Create a video based on this image:",
};

/**
 * The answer, kept whole, for use both as a prompt and as the request
 * the reader sees.
 *
 * ⚠️ DO NOT STRIP FENCED BLOCKS HERE. A previous revision did, reasoning
 * that a chart's JSON "describes nothing picturable". That is true of a
 * chart and false of everything else in the same syntax: this app's
 * tables, code, previews and charts are ALL fenced blocks (the model is
 * told to emit them — see the widget section of the system prompt), so
 * the rule quietly deleted every structured thing an answer contained.
 * An answer that was mostly a table arrived as its closing paragraph.
 *
 * The structure has to survive to here because the bubble renders it
 * with the same MarkdownText and widget registry the answer uses — that
 * is what makes a request look like the response it came from, for every
 * widget type at once rather than one special case at a time.
 *
 * What an image model should not see is removed where the prompt is
 * actually consumed, in the API. Data is not destroyed at the source to
 * suit one of its two consumers.
 */
export function toPrompt(markdown) {
  return markdown.replace(/\n{3,}/g, "\n\n").trim();
}

/** [start, end) of every fenced block, closed or not. */
function fenceRanges(text) {
  const ranges = [];
  const opener = /^[ \t]{0,3}(```|~~~)/gm;
  let m;
  while ((m = opener.exec(text)) !== null) {
    const marker = m[1];
    const closer = new RegExp(`\\n[ \\t]{0,3}${marker}[ \\t]*(?=\\n|$)`, "g");
    closer.lastIndex = opener.lastIndex;
    const hit = closer.exec(text);
    // An unclosed fence runs to the end — the same reading the markdown
    // parser takes, so the ranges agree with what will be rendered.
    const end = hit ? hit.index + hit[0].length : text.length;
    ranges.push([m.index, end]);
    opener.lastIndex = end;
  }
  return ranges;
}

/**
 * Trim to a block boundary that is OUTSIDE any fenced block.
 *
 * ⚠️ CUTTING INSIDE A FENCE IS WORSE THAN CUTTING TOO MUCH. The closing
 * ``` goes with it, and an unterminated fence swallows everything after
 * it as code — one truncated table would turn the rest of the request
 * into a grey slab. A word boundary cannot see that; neither could the
 * previous version, which only knew about blank lines.
 */
export function clip(text, max) {
  if (text.length <= max) return text;
  const fences = fenceRanges(text);
  const fenceAt = (i) => fences.find(([start, end]) => i > start && i < end);

  let cut = max;
  const straddled = fenceAt(cut);
  // Back off to the start of the block we landed in rather than break it.
  if (straddled) cut = straddled[0];
  // Unless that leaves nothing: one widget larger than the whole budget
  // is better kept whole than replaced by an ellipsis.
  if (cut <= 0) cut = fences.length ? fences[0][1] : max;

  const head = text.slice(0, cut);
  let at = head.lastIndexOf("\n\n");
  while (at > 0 && fenceAt(at)) at = head.lastIndexOf("\n\n", at - 1);
  const body = at > max * 0.4 ? head.slice(0, at) : head;
  return `${body.trimEnd()}…`;
}

export function ResponseMediaActions({ className, disabled }) {
  const { t } = useTranslation("chat");
  const message = useAuiState((s) => s.message);
  const gate = useSendGate();

  // Subscribing to the catalog, not just reading it: models arrive
  // asynchronously, so a plain read would decide "no image models" on
  // first paint and never revisit it.
  const catalog = useModelCatalog();
  /** The kind waiting on "send this encrypted answer in plain text?". */
  const [confirmKind, setConfirmKind] = useState(null);

  const answer = toPrompt(
    (message?.content || [])
      .filter((part) => part?.type === "text")
      .map((part) => part.text)
      .join(""),
  );

  // Nothing to base a generation on: an errored turn, or one that only
  // produced media.
  if (!answer) return null;

  /**
   * ⚠️ AN E2EE ANSWER LEAVES ENCRYPTION HERE. It was decrypted in this
   * browser only; the generation posts it as a plain prompt. Asked
   * first, never done silently (lib/chat/e2ee-plaintext-guard.js).
   */
  const encrypted = answerWasEncrypted(message);
  const request = (kind) => {
    if (encrypted) setConfirmKind(kind);
    else run(kind);
  };

  const run = (kind) => {
    // The lead sits on its own line: the bubble renders pre-wrap, so the
    // instruction reads as an instruction rather than running into the
    // answer it quotes.
    const prompt = `${LEAD[kind]}\n\n${clip(answer, MAX_PROMPT_CHARS)}`;

    // Signed out, this would post straight to the API. Ask for a wallet
    // instead, exactly as the composer does — the text is parked and
    // sent once they sign in.
    if (gate.blockIfSignedOut(prompt)) return;

    /**
     * Which model serves THIS request — resolved without selecting it.
     *
     * ⚠️ THIS USED TO CHANGE THE COMPOSER'S MODEL, AND THAT WAS THE BUG.
     * The route dispatches on the model's kind, so the old code called
     * modelStore.selectKind(kind) to make the send generate media — which
     * also moved the reader's picker. Asking for a picture of an answer
     * left every later message pointed at an image model, and nothing on
     * screen explained why.
     *
     * Still prefers the CURRENT model when it is already of this kind, so
     * a reader who picked a particular image model keeps it rather than
     * being reset to the first in the list.
     */
    const current = catalog.find((m) => m.id === modelStore.get());
    const target = current?.kind === kind ? current : modelStore.pickKind(kind);
    if (!target) return;

    try {
      /**
       * ⚠️ `n: 1` IS A PER-REQUEST OVERRIDE, NOT A STORE CHANGE.
       *
       * The transport sends `options: modelStore.getOptions()`, so this
       * button would otherwise inherit the composer's image-count
       * dropdown — ask for a picture of an answer while that says "2
       * images" and two arrive, which is not what "generate an image
       * from this" asks for.
       *
       * Setting the option instead would silently move the reader's
       * dropdown and keep it moved for the session, and putting it back
       * afterwards would race the send. `runConfig` rides with THIS
       * request only — assistant-ui forwards it as `metadata` on the
       * body (AssistantChatTransport), which app/api/chat/route.js
       * prefers over `options.n`.
       *
       * Video has no count of its own, so it sends no count.
       *
       * `model` rides the same channel for the same reason: it belongs to
       * this request, not to the composer.
       */
      /**
       * ⚠️ A JOB, NOT thread.append(). This used to hand the generation
       * to the chat runtime, which is SINGLE-RUN — so a picture started
       * from an answer set `thread.isRunning` and blocked the composer
       * entirely, no matter how many of the three job slots were free.
       * Measured: generate from an answer, then type a second prompt and
       * press Enter — no request was made at all.
       *
       * The composer's sends already go this way (lib/chat/media-jobs.js);
       * this makes the action row agree, so every media generation is
       * concurrent and none of them touch the runtime.
       *
       * `n: 1` stays a per-request value for the reason it always was:
       * asking for a picture OF an answer must not inherit the
       * composer's "2 images" dropdown, and setting the store instead
       * would silently move the reader's own selection.
       */
      startMediaJob({
        prompt,
        model: target,
        options: {
          ...modelStore.getOptions(),
          ...(kind === "image" ? { n: 1 } : {}),
        },
        conversationId: getActiveConversationId(),
        // Read at send time: the user may change mode between generations.
        body: { planId: planStore.get(), mode: modeStore.get() || undefined },
      });
    } catch (err) {
      console.error(`[chat] Could not start ${kind} generation:`, err);
    }
  };

  return (
    <>
      {[
        ["image", ImageIcon, t("thread.generateImage", "Generate image")],
        ["video", VideoIcon, t("thread.generateVideo", "Generate video")],
      ].map(([kind, Icon, label]) =>
        // Hidden rather than disabled when the plan has no model of this
        // kind: a button that can never work is worse than no button.
        modelStore.hasKind(kind) ? (
          <button
            key={kind}
            type="button"
            onClick={() => request(kind)}
            disabled={disabled}
            className={className}
            aria-label={label}
            title={label}
          >
            <Icon className="h-4 w-4" />
          </button>
        ) : null,
      )}
      <ConfirmDialog
        open={Boolean(confirmKind)}
        tone="accent"
        title={LEAVE_ENCRYPTION_COPY.media.title}
        message={LEAVE_ENCRYPTION_COPY.media.message}
        confirmLabel={LEAVE_ENCRYPTION_COPY.media.confirmLabel}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          const kind = confirmKind;
          setConfirmKind(null);
          if (kind) run(kind);
        }}
      />
    </>
  );
}
