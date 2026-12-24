"use client";

/**
 * The v2 composer: the classic composer shell, dictation, image and file
 * attach, `@` image tags, the chat-mode toggle (synced / on this device /
 * temporary) and the "Deep" toggle (planner engine).
 *
 * Templates and the Deep toggle are switched off for now
 * (lib/agentic-v2/chat-features.js): with the toggle off every message asks for
 * the normal engine and the agent service decides when to plan.
 * ------------------------------------------------------------------
 * Image attach: in a synced chat the file goes to Studio first (presign →
 * PUT → complete) and only its asset id travels with the message; in an
 * on-device or temporary chat nothing may reach Studio, so the image is
 * read into a data URL and sent inline (size-capped).
 *
 * Image tags (F1, plan §3.1): every image in the thread has a label
 * (img1…, thread order). Typing `@` opens a picker of the thread's images
 * and the user's library; picking inserts `@imgN` and a chip. New images
 * in this message (uploads, library picks) take the next labels, in
 * order. Tagged images go out as `attachments:[{asset_id,label}]`.
 *
 * Prompts (F21): `/` as the first thing in the draft opens the prompt
 * library; "Improve prompt" rewrites the draft through the BFF and keeps
 * the original one click away (Undo) until the draft changes or is sent.
 *
 * Templates (G5): the Templates button opens the gallery; picking one
 * fills the draft (its first [placeholder] selected), shows a template chip
 * and sends `template_id` with the message. A template that needs a photo
 * opens the `@` picker when the thread has images, else the file picker,
 * and the message waits until a photo is attached or tagged.
 *
 * Files (F10–F13): documents, spreadsheets and audio, synced chats only
 * (a device/temporary chat never uploads anything). Uploaded through
 * Studio `/files/uploads` → PUT → `/complete`; the thread controller owns
 * them from then on and sends their ids with every run. A device or
 * temporary chat (a guest's included) can still attach TEXT files (TXT,
 * Markdown, CSV, JSON, HTML): read here and sent with the message itself as
 * `documents` (lib/agentic-v2/text-documents.js); nothing is uploaded.
 *
 * `sendPending` (the screen's /config and plan checks are still out): the
 * draft is typeable, but anything that reaches a server waits. Send queues
 * the message ("Checking your plan…") and it goes out once the checks
 * pass; a plan below Pro replaces the chat with the Pro gate, so a queued
 * message from a Free user is never sent.
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, AtSign, ChevronDown, LayoutTemplate, Sparkles, Undo2, FileAudio, FileSpreadsheet, FileText, FileVideo, Loader2, Mic, Paperclip, Square, Telescope, TriangleAlert, X } from "lucide-react";
import { ComposerExpandButton, ComposerShell } from "@/components/chat/composer-shell";
import { enterInsertsNewline } from "@/lib/ui/enter-sends";
import { appendSpoken, useDictation } from "@/lib/chat/use-dictation";
import { DictationTracker } from "@/components/chat/dictation-tracker";
import { useFollowBottom } from "@/lib/ui/use-follow-bottom";
import { attachmentsFor, labelAt, mentionedLabels } from "@/lib/agentic-v2/labels";
import { assetSrc } from "@/lib/agentic-v2/library";
import { FILE_ACCEPT, MAX_FILES_PER_MESSAGE, MAX_IMAGE_BYTES, checkFile, classifyFile, fileKey, fileStatusText, fileWarningText, imageType, isImageFile, uploadErrorText } from "@/lib/agentic-v2/files";
import { formatBytes } from "@/lib/agentic-v2/documents";
import { firstPlaceholder, searchPrompts, slashQuery } from "@/lib/agentic-v2/prompts";
import { ImagePicker, pickerMatches } from "./image-picker";
import { PromptLibrary } from "./prompt-library";
import { TemplateGallery } from "./template-gallery";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { transcribeClip } from "@/lib/agentic-v2/voice-session";
import { INLINE_IMAGE_BYTES, prepareImage } from "@/lib/agentic-v2/image-prepare";
import { hasCopiedImage, matchCopiedImage } from "@/lib/agentic-v2/copied-image";
import { TEXT_DOCUMENT_ACCEPT, TEXT_DOCUMENT_LIMITS, fitsTextDocuments, readTextDocument, textDocumentMime } from "@/lib/agentic-v2/text-documents";
import { useTranslation } from "react-i18next";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { useAgentsCatalog } from "@/lib/agentic-v2/catalog-text";
import { DEEP_TOGGLE_ENABLED, TEMPLATES_ENABLED, messageEngine } from "@/lib/agentic-v2/chat-features";

export { MAX_IMAGE_BYTES };
const MAX_IMAGES = 4;
/** The BFF's cap on one message (runs route MAX_QUERY_CHARS); checked here so the draft is never lost. */
export const MAX_MESSAGE_CHARS = 20_000;
/** The "Improve prompt" route's cap. */
export const MAX_OPTIMIZE_CHARS = 4000;
/** Notices shown at once; the rest are counted. */
const MAX_NOTICES = 3;
/**
 * T1 hand-off: how long the run waits for its file to be uploaded AND
 * read (a PDF's text, a recording's transcript) before giving up. The
 * agent can't use a file that is still being read, so the run starts only
 * once every new file is ready.
 */
export const HANDOFF_FILE_WAIT_MS = 3 * 60_000;
export const FILE_WAIT_TEXT = "Getting your file ready…";
export const FILE_WAIT_SLOW_TEXT = "Your file is taking longer than usual to get ready, so nothing was sent yet. Press Send once it shows as ready, or remove it and add it again.";
export const FILE_WAIT_FAILED_TEXT = "Your file couldn't be read, so nothing was sent. Remove it and add it again, or try a different file.";

const FILE_ICON = { document: FileText, spreadsheet: FileSpreadsheet, audio: FileAudio, video: FileVideo };

/**
 * A thread picture `@` can tag: a stored one (asset id) anywhere; in a chat
 * that isn't synced, also one held here as a data URL, which the thread
 * controller sends inline with its label.
 */
export function canTagImage(img, synced) {
  if (img?.asset_id) return true;
  if (synced || !img?.label) return false;
  return [img.data_url, img.src].some((src) => typeof src === "string" && src.startsWith("data:image/"));
}

/** The inline box's max-height (max-h-60). */
export const INLINE_MAX_PX = 240;
/** Expanded: more than half the window, and never shorter than the inline box at its tallest. */
export function expandedMinHeight(viewportHeight = typeof window === "undefined" ? 0 : window.innerHeight) {
  return Math.max(INLINE_MAX_PX + 48, Math.round(viewportHeight * 0.55));
}

let nextLocalId = 0;
/** A chip id, unique in this page (never derived from the time or randomness during render). */
const localId = (prefix, name) => `${prefix}:${++nextLocalId}:${String(name || "").slice(0, 64)}`;

function revokePreview(url) {
  try {
    if (typeof url === "string" && url.startsWith("blob:")) URL.revokeObjectURL(url);
  } catch {
    /* already gone */
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** `@` (at the start or after a space) right before the caret → the typed query. */
export function mentionQuery(text, caret) {
  const m = /(^|\s)@([\w-]{0,24})$/.exec(String(text || "").slice(0, caret ?? String(text || "").length));
  return m ? { query: m[2], start: caret - m[2].length - 1 } : null;
}

/** Replace `@old` labels per `map` ({old: new}), word-bounded, in one pass. */
export function relabel(text, map) {
  const keys = Object.keys(map);
  if (!keys.length) return text;
  return String(text).replace(/(^|[^\w@])@(img\d{1,4})\b/g, (all, pre, label) => (map[label] ? `${pre}@${map[label]}` : all));
}

/**
 * @param {object} props
 * @param {(msg:{text:string, attachments:object[], engine:string}) => Promise<any>} props.onSend
 * @param {() => void} props.onStop
 * @param {boolean} props.running
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.sendPending] typeable, but Send queues until it turns false
 * @param {string} [props.placeholder]
 * @param {"synced"|"device"|"temporary"} props.mode
 * (Where the chat is kept is picked in the top bar now: chat-mode-select.jsx.)
 * @param {(file:File) => Promise<{asset_id:string}>} [props.uploadImage] synced mode only
 * @param {Array<{label:string, asset_id:string|null, src:string}>} [props.threadImages] labelled thread images
 * @param {() => Promise<{assets:object[]}>} [props.listLibrary] synced only
 * @param {(file:File, info:{kind:string, mime:string}) => Promise<object>} [props.uploadFile] synced only
 * @param {object[]} [props.files] the thread's files (controller state)
 * @param {(file:object) => void} [props.onFileAdded]
 * @param {(id:string) => void} [props.onFileRemove]
 * @param {import("react").ReactNode} [props.extraChips] chips the screen owns (the extension's page chip, Phase 5)
 * @param {import("react").ReactNode} [props.extraActions] e.g. the voice-mode button
 * @param {(text:string) => Promise<string>} [props.onOptimize] "Improve prompt" (F21)
 * @param {import("react").ReactNode} [props.leftActions] after Deep, e.g. the assistant picker (M7)
 * @param {boolean} [props.deepDefault] an assistant's default Deep (M7): Deep follows it whenever it changes, until the user toggles
 * @param {import("react").ReactNode} [props.footnote] one quiet line under the box
 * @param {import("react").ReactNode} [props.belowBox] shown right under the box, above the notices (the empty chat's starter pills)
 */
export const Composer = forwardRef(function Composer(
  { onSend, onStop, running, disabled, sendPending = false, placeholder, mode, uploadImage, threadImages = [], listLibrary, uploadFile, files = [], onFileAdded, onFileRemove, extraActions, onOptimize, leftActions, deepDefault, extraChips, footnote, belowBox, fileWaitMs = HANDOFF_FILE_WAIT_MS, soulChat = false },
  ref,
) {
  const { t } = useTranslation("agents");
  const catalog = useAgentsCatalog();
  const locale = useIntlLocale();
  const [text, setText] = useState("");
  // Dictation (live text): the words still being spoken, shown after the draft but not part of it until final.
  const [interim, setInterim] = useState("");
  const shown = interim ? appendSpoken(text, interim) : text;
  const [queued, setQueued] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [deep, setDeep] = useState(Boolean(deepDefault));
  // Deep follows the assistant's default whenever that changes (adjusting state on a prop change).
  const [seenDeepDefault, setSeenDeepDefault] = useState(deepDefault);
  if (deepDefault !== seenDeepDefault) {
    setSeenDeepDefault(deepDefault);
    if (typeof deepDefault === "boolean") setDeep(deepDefault);
  }
  // New images in this message, in label order: uploads and library picks.
  // {id, name, preview, status:"ready"|"uploading"|"error", asset_id?, data_url?, source:"upload"|"library"}
  const [images, setImages] = useState([]);
  const [chips, setChips] = useState([]); // thread images tagged, one per label: {asset_id|null, label, src}
  const [pendingFiles, setPendingFiles] = useState([]); // {id, name, kind, status:"uploading"}
  // Text files of a chat that uploads nothing, read here: {id, key, kind:"file", name, mime, text}
  const [textDocs, setTextDocs] = useState([]);
  const textDocsRef = useRef(textDocs);
  useEffect(() => {
    textDocsRef.current = textDocs;
  }, [textDocs]);
  // One or more plain sentences (several files can each have a problem).
  const [notices, setNotices] = useState([]);
  const setNotice = useCallback((msg) => setNotices(msg ? [msg] : []), []);
  const addNotice = useCallback((msg) => msg && setNotices((cur) => (cur.includes(msg) ? cur : [...cur, msg])), []);
  const notice = notices.length ? notices : null;
  const [mention, setMention] = useState(null); // {query, start}
  const [pickIndex, setPickIndex] = useState(0);
  const [slash, setSlash] = useState(null); // the text after a leading `/`, or null
  const [optimizing, setOptimizing] = useState(false);
  const [undo, setUndo] = useState(null); // {before, after} after "Improve prompt"
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [template, setTemplate] = useState(null); // the picked template (G5), sent as template_id
  // T1: the tool page this draft came from (sent once as `preset`), and a
  // hand-off waiting to be sent as soon as its file is uploaded and read.
  const [preset, setPreset] = useState(null);
  const [autoSend, setAutoSend] = useState(null); // {needsFile:boolean} until sent or given up
  const autoSent = useRef(null); // the autoSend request already handled (sent, or given up)
  const [failures, setFailures] = useState(0); // uploads that failed since the hand-off started
  // (declared before the imperative handle, which uses them)
  const addFilesRef = useRef(null);
  const sendRef = useRef(null);
  const noticeRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const galleryToggleRef = useRef(null);
  const popupsRef = useRef(null);
  const synced = mode === "synced";
  const inlineDocs = !synced && !soulChat;
  const taggable = useCallback((img) => canTagImage(img, synced), [synced]);
  // Object URLs still owned by the composer (sent previews belong to the thread from then on).
  const previews = useRef(new Set());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const owned = previews.current;
    return () => {
      alive.current = false;
      for (const url of owned) revokePreview(url);
      owned.clear();
    };
  }, []);
  const dropPreview = (url) => {
    if (url && previews.current.delete(url)) revokePreview(url);
  };

  const base = threadImages.length;
  const labelled = useMemo(() => images.map((im, i) => ({ ...im, label: labelAt(base + i + 1) })), [images, base]);
  // A picture the running answer adds takes the next label, so this message's new pictures
  // move down one and the @tags already typed for them follow.
  const [labelBase, setLabelBase] = useState(base);
  if (base !== labelBase) {
    setLabelBase(base);
    if (images.length) setText((cur) => relabel(cur, Object.fromEntries(images.map((_, i) => [labelAt(labelBase + i + 1), labelAt(base + i + 1)]))));
  }

  // The box grows with its text (typed, pasted or filled in) up to its max-height, then scrolls.
  // Expanded, it starts taller than the inline box can ever grow and keeps growing with the text.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${expanded ? Math.max(el.scrollHeight, expandedMinHeight()) : el.scrollHeight}px`;
  }, [shown, expanded]);

  // Words land in the box as they are spoken; Stop only stops, and the text stays for the user to edit and send.
  // BUG-100: the recogniser fails quietly (a blocked mic, no speech), so say why.
  // BUG-001: a browser whose speech service can't be used (Brave) records instead, so no error says "switch browsers".
  const onDictationError = useCallback(
    (code, err) => {
      if (code === "not-allowed") return setNotice(t("composer.dictation.error.notAllowed", "The microphone is blocked. Allow it in your browser's site settings to dictate."));
      if (code === "audio-capture") return setNotice(t("composer.dictation.error.noMic", "No microphone was found."));
      if (code === "no-speech") return setNotice(t("composer.dictation.error.noSpeech", "No speech was heard. Try again and speak after you press the mic."));
      if (code === "network") return setNotice(t("lib.friendlyError.offline", "You seem to be offline. Check your connection and try again."));
      if (code === "transcribe-failed") return setNotice(friendlyError(err, t("lib.voice.transcribeFailed", "Could not transcribe that. Try again.")));
      if (code === "unsupported" || code === "service-not-allowed" || code === "language-not-supported") return setNotice(t("composer.dictation.error.unsupported", "Dictation isn't supported in this browser."));
      return setNotice(t("composer.dictation.error.generic", "Dictation stopped. Try again."));
    },
    [setNotice, t],
  );
  const dictation = useDictation(
    useCallback((heard) => setText((cur) => appendSpoken(cur, heard)), []),
    { onInterim: setInterim, onError: onDictationError, transcribe: transcribeClip },
  );
  // A full box does not follow words written into it: keep the newest in view while dictating, unless the user scrolls up.
  useFollowBottom(inputRef, { running: dictation.recording, text: shown });

  // The box is read-only while dictating (and transcribing a recording): when that ends, hand it back with the caret after the last word.
  const dictating = dictation.recording || dictation.transcribing;
  const wasRecording = useRef(false);
  useEffect(() => {
    if (wasRecording.current && !dictating) {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange?.(el.value.length, el.value.length);
    }
    wasRecording.current = dictating;
  }, [dictating]);

  /** Insert `@label ` at the caret (or replace the `@query` being typed). */
  const insertTag = useCallback((label, { replace } = {}) => {
    const el = inputRef.current;
    setText((cur) => {
      const caret = el?.selectionStart ?? cur.length;
      const from = replace ? replace.start : caret;
      const to = replace ? replace.start + 1 + replace.query.length : caret;
      const before = cur.slice(0, from);
      const pad = before && !/\s$/.test(before) ? " " : "";
      const next = `${before}${pad}@${label} ${cur.slice(to).replace(/^\s+/, "")}`;
      const pos = (before + pad + label).length + 2;
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange?.(pos, pos);
      });
      return next;
    });
  }, []);

  const addChip = useCallback((img) => {
    setChips((cur) => (cur.some((c) => c.label === img.label) ? cur : [...cur, img]));
  }, []);

  /** A picked image: a thread image keeps its label; a library image is new here. */
  function pick(img, replace) {
    setMention(null);
    const inThread = img.asset_id ? threadImages.find((ti) => ti.asset_id === img.asset_id) : null;
    if (inThread || img.label) {
      const label = inThread?.label || img.label;
      addChip({ asset_id: img.asset_id, label, src: img.src });
      insertTag(label, { replace });
      return;
    }
    const already = labelled.find((im) => im.asset_id === img.asset_id);
    if (already) return insertTag(already.label, { replace });
    if (images.length >= MAX_IMAGES) return setNotice(t("composer.notice.maxImages", "Up to {{max}} new images per message.", { max: MAX_IMAGES }));
    const label = labelAt(base + images.length + 1);
    setImages((cur) => [...cur, { id: `lib:${img.asset_id}`, name: t("composer.libraryImage", "Library image"), preview: img.src, status: "ready", asset_id: img.asset_id, source: "library" }]);
    insertTag(label, { replace });
  }

  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  // This render's send, set before the queued send below runs (sendRef is declared above).
  useEffect(() => {
    sendRef.current = send;
  });
  useEffect(() => {
    if (queued && !sendPending) sendRef.current?.();
  }, [queued, sendPending]);

  useImperativeHandle(
    ref,
    () => ({
      /** From an image card: Use tags it; Edit also prefills "Edit @imgN: ". */
      tagImage(img, { edit = false } = {}) {
        if (!img?.asset_id || !img.label) return;
        addChip({ asset_id: img.asset_id, label: img.label, src: img.src });
        if (edit) {
          setText((cur) => {
            const prefix = `Edit @${img.label}: `;
            const next = cur.trim() ? `${prefix}${cur.replace(new RegExp(`^Edit @${img.label}:\\s*`), "")}` : prefix;
            requestAnimationFrame(() => {
              inputRef.current?.focus();
              inputRef.current?.setSelectionRange?.(next.length, next.length);
            });
            return next;
          });
        } else if (!mentionedLabels(text).includes(img.label)) {
          insertTag(img.label);
        } else {
          inputRef.current?.focus();
        }
      },
      /** "Use in chat" from the Library (M6): the picture joins this message as a new @imgN. */
      pickImage: (img) => img?.asset_id && pickRef.current({ asset_id: img.asset_id, src: img.src }),
      focus: () => inputRef.current?.focus(),
      setText: (t) => setText(t),
      /**
       * A tool from the home screen or All tools: fills the draft (its first
       * [placeholder] selected), turns Deep on when asked, and opens the file
       * picker when the tool needs a photo or file. Never sends.
       */
      fillDraft({ text: next = "", deep: wantDeep = false, attach = null, preset: fromPage = null } = {}) {
        setGalleryOpen(false);
        setText(next);
        if (wantDeep) setDeep(true);
        if (fromPage) setPreset(fromPage);
        const ph = firstPlaceholder(next);
        requestAnimationFrame(() => {
          const el = inputRef.current;
          el?.focus();
          if (ph) el?.setSelectionRange?.(ph.start, ph.end);
          else el?.setSelectionRange?.(next.length, next.length);
          if (attach) fileRef.current?.click();
        });
      },
      /**
       * T1 hand-off from a tool page: the person already pressed Generate
       * there, so the text (and the file they picked, uploaded exactly as
       * if picked here) is sent once the file is uploaded AND read ("Getting
       * your file ready…" meanwhile; Send waits too). If the file can't be
       * added or read, or isn't ready within fileWaitMs, nothing is sent:
       * the draft and the reason stay on screen.
       * `send: false` (a hand-off left signed out or by another session)
       * only fills the box and the file; the person presses Send.
       */
      startPreset({ text: next = "", file = null, assetId = null, assetIds = null, preset: fromPage = null, send = true } = {}) {
        setPreset(fromPage);
        setFailures(0);
        const ids = assetIds?.length > 1 ? assetIds : assetId ? [assetId] : [];
        if (ids.length) {
          const startIdx = images.length;
          const room = Math.min(ids.length, MAX_IMAGES - startIdx);
          const sliced = ids.slice(0, room);
          setImages((cur) => [
            ...cur,
            ...sliced.map((id) => ({ id: `lib:${id}`, name: t("composer.libraryImage", "Library image"), preview: assetSrc(id), status: "ready", asset_id: id, source: "library" })),
          ]);
          const tags = sliced.map((_, i) => `@${labelAt(base + startIdx + i + 1)}`).join(" ");
          setText(tags ? `${tags} ${next}`.trimEnd() : next);
        } else {
          setText(next);
          if (file) addFilesRef.current?.([file]);
        }
        if (send) setAutoSend({ needsFile: !ids.length && Boolean(file) });
        else requestAnimationFrame(() => inputRef.current?.focus());
      },
    }),
    [addChip, insertTag, text, images.length, base, t],
  );

  async function addImage(original) {
    const id = localId("img", original.name);
    // The chip goes in at once (so the per-message count holds), then the picture is
    // checked and, when it is over the limit, shrunk here ("Preparing…") rather than refused.
    setImages((cur) => [...cur, { id, key: fileKey(original), name: original.name, preview: null, status: "uploading", source: "upload" }]);
    const fail = (msg) => {
      setImages((cur) => cur.filter((im) => im.id !== id));
      setFailures((n) => n + 1);
      addNotice(msg);
    };
    const toStudio = synced && Boolean(uploadImage);
    let file;
    try {
      ({ file } = await prepareImage(original, {
        synced: toStudio,
        // An inline picture must fit the run route's data-URL cap once base64-encoded.
        maxBytes: toStudio ? MAX_IMAGE_BYTES : INLINE_IMAGE_BYTES,
        onPreparing: () => alive.current && setImages((cur) => cur.map((im) => (im.id === id ? { ...im, status: "preparing" } : im))),
      }));
    } catch (err) {
      if (!alive.current) return;
      return fail(err?.userMessage || uploadErrorText(err, { name: original.name, kind: "image", maxBytes: MAX_IMAGE_BYTES }));
    }
    if (!alive.current) return;
    let preview = null;
    try {
      preview = URL.createObjectURL(file);
      previews.current.add(preview);
    } catch {
      /* no preview: the chip still shows */
    }
    setImages((cur) => cur.map((im) => (im.id === id ? { ...im, name: file.name, preview, status: "uploading" } : im)));
    try {
      const r = toStudio ? await uploadImage(file, { mime: imageType(file) }) : { data_url: await readAsDataUrl(file) };
      if (!alive.current) return;
      if (toStudio && !r?.asset_id) throw new Error("no asset");
      setImages((cur) => cur.map((im) => (im.id === id ? { ...im, ...r, status: "ready" } : im)));
    } catch (err) {
      if (!alive.current) return;
      // A picture that didn't upload is removed rather than left as a dead chip.
      dropPreview(preview);
      fail(uploadErrorText(err, { name: original.name, kind: "image", maxBytes: MAX_IMAGE_BYTES }));
    }
  }

  async function addDocument(file) {
    if (!synced || !uploadFile) return addNotice(t("composer.notice.syncedOnly", "Files can be added in synced chats only. Nothing in this chat is uploaded."));
    const id = localId("up", file.name);
    const info = classifyFile(file);
    // A chip at once while the first bytes are checked and the file uploads; it ends
    // either handed to the thread or in a failed state with the reason (never a spinner).
    const key = fileKey(file);
    // Picking a file again after it failed replaces its failed chip.
    setPendingFiles((cur) => [...cur.filter((f) => !(f.status === "failed" && f.key === key)), { id, key, name: file.name, kind: info?.kind || "document", status: "uploading", bytes: file.size }]);
    const failChip = (error) => {
      setPendingFiles((cur) => cur.map((f) => (f.id === id ? { ...f, status: "failed", local: true, error } : f)));
      setFailures((n) => n + 1);
    };
    try {
      const problem = await checkFile(file, { named: false });
      if (!alive.current) return;
      if (problem) return failChip(problem);
      const stored = await uploadFile(file, info);
      if (!alive.current) return;
      setPendingFiles((cur) => cur.filter((f) => f.id !== id));
      onFileAdded?.({ ...stored, name: stored?.name || file.name, kind: stored?.kind || info.kind });
    } catch (err) {
      if (alive.current) failChip(uploadErrorText(err, { name: file.name, kind: info?.kind, named: false }));
    }
  }

  /** Text files read into the message (not uploaded); the rest is left out with why. */
  async function addTextDocuments(list) {
    const read = await Promise.all(list.map(async (file) => ({ file, key: fileKey(file), ...(await readTextDocument(file)) })));
    if (!alive.current) return;
    const kept = [...textDocsRef.current];
    let overLimit = 0;
    for (const r of read) {
      if (r.problem === "too_long") addNotice(t("composer.notice.textTooLong", "{{name}} is too long to attach. Keep a file under {{max}} characters.", { name: r.file.name, max: TEXT_DOCUMENT_LIMITS.chars.toLocaleString(locale) }));
      else if (r.problem === "empty") addNotice(t("composer.notice.textEmpty", "{{name}} is empty.", { name: r.file.name }));
      else if (r.problem) addNotice(t("composer.notice.textUnreadable", "{{name}} couldn't be read.", { name: r.file.name }));
      if (r.problem || kept.some((d) => d.key === r.key)) continue;
      if (!fitsTextDocuments(kept, r.doc.text.length)) {
        overLimit += 1;
        continue;
      }
      kept.push({ id: localId("doc", r.doc.name), key: r.key, ...r.doc });
    }
    if (overLimit)
      addNotice(
        t("composer.notice.textLimit", "Up to {{files}} text files per message, {{chars}} characters in all. Some were left out.", {
          files: TEXT_DOCUMENT_LIMITS.files,
          chars: TEXT_DOCUMENT_LIMITS.totalChars.toLocaleString(locale),
        }),
      );
    textDocsRef.current = kept;
    setTextDocs(kept);
  }

  function addFiles(list) {
    if (locked) return;
    setNotice(null);
    setAutoSend(null); // a file picked here: the person sends it (startPreset sets the hand-off's after this)
    const all = Array.from(list || []);
    // The same file picked twice (or already attached) is attached once.
    const seen = new Set([...images.map((i) => i.key), ...pendingFiles.filter((f) => f.status === "uploading").map((f) => f.key)].filter(Boolean));
    const fresh = [];
    let dupes = 0;
    for (const f of all) {
      const k = fileKey(f);
      if (seen.has(k)) dupes += 1;
      else {
        seen.add(k);
        fresh.push(f);
      }
    }
    if (dupes) addNotice(t("composer.notice.duplicates", { count: dupes, defaultValue_one: "That file is already attached.", defaultValue_other: "{{count}} of those files are already attached." }));
    const imgs = fresh.filter(isImageFile);
    const docs = fresh.filter((f) => !isImageFile(f));
    const imageRoom = Math.max(0, MAX_IMAGES - images.length);
    for (const f of imgs.slice(0, imageRoom)) addImage(f);
    if (imgs.length > imageRoom)
      addNotice(
        t("composer.notice.imagesLeftOut", {
          count: imgs.length - imageRoom,
          max: MAX_IMAGES,
          defaultValue_one: "Up to {{max}} new images per message. One was left out.",
          defaultValue_other: "Up to {{max}} new images per message. {{count}} were left out.",
        }),
      );
    if (!docs.length) return;
    if (!synced || !uploadFile) {
      const readable = inlineDocs ? docs.filter((f) => textDocumentMime(f)) : [];
      if (readable.length) addTextDocuments(readable);
      if (readable.length === docs.length) return;
      setFailures((n) => n + 1);
      return addNotice(t("composer.notice.syncedOnly", "Files can be added in synced chats only. Nothing in this chat is uploaded."));
    }
    const unsent = files.filter((f) => !f.sent).length + pendingFiles.filter((f) => f.status === "uploading").length;
    const fileRoom = Math.max(0, MAX_FILES_PER_MESSAGE - unsent);
    for (const f of docs.slice(0, fileRoom)) addDocument(f);
    if (docs.length > fileRoom)
      addNotice(
        t("composer.notice.filesLeftOut", {
          count: docs.length - fileRoom,
          max: MAX_FILES_PER_MESSAGE,
          defaultValue_one: "Up to {{max}} files per message. One was left out.",
          defaultValue_other: "Up to {{max}} files per message. {{count}} were left out.",
        }),
      );
  }

  /** Remove a new image; later new images move up a label, and the text follows. */
  function removeImage(id) {
    setAutoSend(null); // the person is changing the message: they send it themselves
    const idx = labelled.findIndex((im) => im.id === id);
    if (idx < 0) return;
    const map = {};
    for (let i = idx + 1; i < labelled.length; i += 1) map[labelled[i].label] = labelAt(base + i);
    const removed = labelled[idx].label;
    setText((cur) => relabel(cur.replace(new RegExp(`(^|\\s)@${removed}\\b ?`, "g"), "$1"), map));
    dropPreview(labelled[idx].source === "upload" ? labelled[idx].preview : null);
    setImages((cur) => cur.filter((x) => x.id !== id));
  }

  /** A template fills the draft; one that needs a photo asks for (or opens the tag picker for) one. */
  function pickTemplate(tpl) {
    setGalleryOpen(false);
    setSlash(null);
    setNotice(null);
    setTemplate(tpl);
    const hasPhoto = images.length > 0 || chips.length > 0;
    const tagFirst = tpl.needs_image && !hasPhoto && threadImages.some(taggable);
    const next = tagFirst ? `@ ${tpl.prompt}` : tpl.prompt;
    setText(next);
    if (tagFirst) {
      setMention({ query: "", start: 0 });
      setPickIndex(0);
    } else if (tpl.needs_image && !hasPhoto) {
      setNotice(t("composer.notice.templateNeedsPhoto", "This template needs a photo. Attach one to continue."));
      fileRef.current?.click();
    }
    const ph = firstPlaceholder(next);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      if (tagFirst) el?.setSelectionRange?.(1, 1);
      else if (ph) el?.setSelectionRange?.(ph.start, ph.end);
    });
  }

  const uploading = images.some((i) => i.status === "uploading" || i.status === "preparing") || pendingFiles.some((f) => f.status === "uploading");
  // T1 hand-off: where its auto-send stands; while its file is uploaded and read, Send waits too.
  const handoffWait = autoSend ? handoffFileState({ needsFile: autoSend.needsFile, uploading, images, files, failedUploads: failures }) : null;
  const waitingForFile = Boolean(autoSend?.needsFile) && handoffWait === "wait";
  // A document still being read (a PDF's text, a recording's transcript) can't be used by the agent yet.
  const readingFile = files.some((f) => !f.sent && (f.status === "uploading" || f.status === "processing"));
  const canSend = !disabled && !running && !uploading && !waitingForFile && !readingFile && text.trim().length > 0;
  const locked = disabled || sendPending;
  const waiting = queued && sendPending;

  useEffect(() => {
    addFilesRef.current = addFiles;
  });

  async function send() {
    if (sendPending) {
      if (canSend) setQueued(true);
      return;
    }
    setQueued(false);
    if (!canSend) return;
    if (text.length > MAX_MESSAGE_CHARS) {
      return setNotice(
        t("composer.notice.tooLong", "This message is too long to send. Keep it under {{max}} characters (it has {{length}}).", {
          max: MAX_MESSAGE_CHARS.toLocaleString(locale),
          length: text.length.toLocaleString(locale),
        }),
      );
    }
    const ready = labelled.filter((i) => i.status === "ready");
    if (template?.needs_image && !ready.length && !chips.length && !mentionedLabels(text).length) {
      return setNotice(t("composer.notice.templateNeedsPhotoOrTag", "This template needs a photo. Attach one, or tag one with @."));
    }
    // Sent previews are shown in the thread from now on: the thread releases them.
    for (const im of ready) previews.current.delete(im.preview);
    const wire = attachmentsFor({ text, chips, uploads: ready });
    const display = new Map([...ready.map((i) => [i.asset_id || i.data_url, i]), ...chips.map((c) => [c.asset_id, { preview: c.src, name: `@${c.label}`, label: c.label }])]);
    const attachments = wire.map((a) => {
      const d = display.get(a.asset_id || a.data_url) || {};
      return { ...a, preview: d.preview, name: d.name };
    });
    const body = {
      text,
      attachments,
      ...(inlineDocs && textDocs.length ? { documents: textDocs.map(({ kind, name, mime, text: content }) => ({ kind, name, mime, text: content })) } : {}),
      engine: messageEngine({ soulChat, deep }),
      ...(soulChat || !TEMPLATES_ENABLED || !template ? {} : { templateId: template.id }),
      ...(soulChat || !preset ? {} : { preset }),
    };
    // Kept to give back if the send is refused (RW2-5): the pictures, @-tags and template too, not only the words.
    const given = { images: images.filter((i) => i.status === "ready"), chips, template, textDocs };
    setAutoSend(null);
    setUndo(null);
    setTemplate(null);
    setPreset(null);
    setNotice(null);
    setSlash(null);
    setText("");
    setImages([]);
    setChips([]);
    textDocsRef.current = [];
    setTextDocs([]);
    setPendingFiles((cur) => cur.filter((f) => f.status === "uploading"));
    setMention(null);
    const sent = await onSend(body);
    // Refused before a run started (daily limit, Pro-only page, an error): give the
    // words back so the person doesn't lose them, unless they've typed something new.
    if (!sent && alive.current) {
      setText((cur) => (cur ? cur : body.text));
      if (body.preset) setPreset((cur) => cur ?? body.preset);
      // Anything added since stays; what was sent comes back in front of it (same order, same labels).
      if (given.images.length) {
        // Their previews are the composer's again (released when removed or on unmount).
        for (const im of given.images) if (typeof im.preview === "string" && im.preview.startsWith("blob:")) previews.current.add(im.preview);
        setImages((cur) => [...given.images.filter((im) => !cur.some((c) => c.id === im.id)), ...cur]);
      }
      if (given.chips.length) setChips((cur) => [...given.chips.filter((c) => !cur.some((x) => x.label === c.label)), ...cur]);
      if (given.template) setTemplate((cur) => cur ?? given.template);
      if (given.textDocs.length) setTextDocs((cur) => [...given.textDocs.filter((d) => !cur.some((c) => c.key === d.key)), ...cur]);
    }
  }

  useEffect(() => {
    sendRef.current = send;
    noticeRef.current = addNotice;
  });
  // T1: send the tool page's hand-off once its file is uploaded AND read (or
  // right away without one): a run started while the file is still being read
  // gets an agent that can't open it. Declared AFTER the effect above so it
  // calls this render's send (with the new text).
  useEffect(() => {
    if (!autoSend || autoSent.current === autoSend || handoffWait === "wait" || disabled || running) return;
    autoSent.current = autoSend;
    if (handoffWait === "send") {
      sendRef.current?.();
      return;
    }
    // An upload that failed already says why on its chip or notice; a file Studio couldn't read says so here.
    if (files.some((f) => !f.sent && (f.status === "failed" || f.status === "deleted"))) noticeRef.current?.(FILE_WAIT_FAILED_TEXT);
  }, [autoSend, handoffWait, disabled, running, files]);
  // ...but not forever: after fileWaitMs the draft and file stay, and the person sends it.
  useEffect(() => {
    if (!waitingForFile) return undefined;
    const t = setTimeout(() => {
      setAutoSend(null);
      addNotice(FILE_WAIT_SLOW_TEXT);
    }, fileWaitMs);
    return () => clearTimeout(t);
  }, [waitingForFile, fileWaitMs, addNotice]);

  const matches = mention ? pickerMatches(threadImages, mention.query) : [];
  const promptMatches = slash !== null ? searchPrompts(slash, { prompts: catalog.prompts }) : [];

  /** A library prompt fills the draft; its first [placeholder] is selected for typing. */
  function pickPrompt(p) {
    setSlash(null);
    setText(p.prompt);
    const ph = firstPlaceholder(p.prompt);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      if (ph) el?.setSelectionRange?.(ph.start, ph.end);
    });
  }

  async function improve() {
    if (!onOptimize || optimizing || !text.trim()) return;
    setNotice(null);
    if (text.trim().length > MAX_OPTIMIZE_CHARS) {
      return setNotice(t("composer.notice.improveTooLong", "This prompt is too long to improve. Keep it under {{max}} characters.", { max: MAX_OPTIMIZE_CHARS.toLocaleString(locale) }));
    }
    setOptimizing(true);
    const before = text;
    try {
      const after = String((await onOptimize(before)) || "").trim();
      if (after && after !== before.trim()) {
        setText(after);
        setUndo({ before, after });
      } else setNotice(t("composer.notice.alreadyGood", "Your prompt already reads well."));
    } catch (err) {
      setNotice(friendlyError(err, t("composer.notice.improveFailed", "Could not improve this prompt.")));
    } finally {
      setOptimizing(false);
    }
  }

  function onKeyDown(e) {
    if (slash !== null) {
      if (e.key === "Escape") {
        e.preventDefault();
        return setSlash(null);
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && promptMatches.length) {
        e.preventDefault();
        return setPickIndex((i) => (i + (e.key === "ArrowDown" ? 1 : promptMatches.length - 1)) % promptMatches.length);
      }
      if ((e.key === "Enter" || e.key === "Tab") && promptMatches[pickIndex]) {
        e.preventDefault();
        return pickPrompt(promptMatches[pickIndex]);
      }
    }
    if (mention) {
      if (e.key === "Escape") {
        e.preventDefault();
        return setMention(null);
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && matches.length) {
        e.preventDefault();
        return setPickIndex((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
      }
      if ((e.key === "Enter" || e.key === "Tab") && matches[pickIndex] && taggable(matches[pickIndex])) {
        e.preventDefault();
        return pick(matches[pickIndex], mention);
      }
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    // Mobile: Enter is a new line; the Send button sends (lib/ui/enter-sends.js).
    if (!expanded && enterInsertsNewline()) return;
    if (expanded ? e.metaKey || e.ctrlKey : !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function onChange(e) {
    const value = e.target.value;
    setText(value);
    const m = mentionQuery(value, e.target.selectionStart ?? value.length);
    const nextMention = m && (threadImages.length || listLibrary) ? m : null;
    const nextSlash = soulChat ? null : slashQuery(value);
    setMention(nextMention);
    setSlash(nextSlash);
    if (nextMention || nextSlash !== null) setGalleryOpen(false);
    setPickIndex(0);
    if (undo && value !== undo.after) setUndo(null);
    // A chip whose @label was deleted from the text goes with it.
    const still = new Set(mentionedLabels(value));
    setChips((cur) => (cur.every((c) => still.has(c.label)) ? cur : cur.filter((c) => still.has(c.label))));
  }

  const unsentFiles = files.filter((f) => !f.sent);
  const sentFiles = files.filter((f) => f.sent);
  const canTag = threadImages.some(taggable) || Boolean(listLibrary);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-6" data-testid="composer">
      {sentFiles.length ? <ThreadFiles files={sentFiles} onRemove={onFileRemove} /> : null}
      {/* Notices sit ABOVE the box (2026-12-15). Below it they landed after
          the empty chat's starter pills and footnote, far from the input. */}
      {notice ? (
        <div className="mb-2 flex flex-col gap-0.5 px-1 text-xs text-danger" role="status" data-testid="composer-notice">
          {notices.slice(0, MAX_NOTICES).map((n) => (
            <p key={n}>{n}</p>
          ))}
          {notices.length > MAX_NOTICES ? <p>{t("composer.notice.more", "And {{extra}} more.", { extra: notices.length - MAX_NOTICES })}</p> : null}
        </div>
      ) : null}
      <ComposerShell expanded={expanded} onExpandedChange={setExpanded}>
        <div
          className="relative flex w-full flex-col"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
        >
          {soulChat || !TEMPLATES_ENABLED || !galleryOpen ? null : <TemplateGallery onPick={pickTemplate} onClose={() => setGalleryOpen(false)} toggleRef={galleryToggleRef} />}
          <div ref={popupsRef} className="contents">
            {soulChat || slash === null || mention ? null : <PromptLibrary query={slash} active={pickIndex} onPick={pickPrompt} onClose={() => setSlash(null)} />}
            {mention ? (
              <ImagePicker images={threadImages} query={mention.query} active={pickIndex} listLibrary={listLibrary} canPick={taggable} onPick={(img) => pick(img, mention)} onClose={() => setMention(null)} />
            ) : null}
          </div>

          <div className={`absolute z-10 ${expanded ? "right-3 top-3" : "right-2.5 top-2.5"}`}>
            <ComposerExpandButton expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
          </div>

          {extraChips || template || labelled.length || chips.length || unsentFiles.length || pendingFiles.length || textDocs.length ? (
            <div className="flex flex-wrap items-center gap-2 px-3 pr-12 pt-3" data-testid="composer-attachments">
              {extraChips || null}
              {template ? (
                <span data-testid="template-chip" data-template-id={template.id} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs text-ink">
                  <span aria-hidden>{template.thumbnail}</span>
                  {template.title}
                  <button type="button" aria-label={t("composer.removeTemplate.aria", "Remove template {{title}}", { title: template.title })} className="text-muted hover:text-ink" onClick={() => setTemplate(null)}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ) : null}
              {labelled.map((im) => (
                <div key={im.id} className="relative" data-testid="image-chip" data-label={im.label}>
                  {im.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- object URL preview
                    <img src={im.preview} alt={im.name} width={56} height={56} decoding="async" className={`h-14 w-14 rounded-lg border border-line object-cover ${im.status === "uploading" ? "opacity-50" : ""}`} />
                  ) : (
                    <span className="grid h-14 w-14 place-items-center rounded-lg border border-line bg-raised" aria-label={im.name}>
                      <Loader2 className="h-4 w-4 animate-spin text-muted" aria-hidden />
                    </span>
                  )}
                  {im.status === "preparing" ? (
                    <span className="absolute inset-x-0 top-0.5 text-center text-[9px] font-medium text-ink" data-testid="image-preparing">
                      {t("composer.preparing", "Preparing…")}
                    </span>
                  ) : null}
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] font-medium text-white">@{im.label}</span>
                  <RemoveButton label={t("composer.remove.aria", "Remove {{name}}", { name: im.name })} onClick={() => removeImage(im.id)} />
                </div>
              ))}
              {chips.map((c) => (
                <span key={c.label} data-testid="tag-chip" data-label={c.label} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-raised py-0.5 pl-0.5 pr-1.5 text-xs text-ink">
                  {/* eslint-disable-next-line @next/next/no-img-element -- proxied asset */}
                  <img src={c.src} alt="" width={28} height={28} decoding="async" className="h-7 w-7 rounded-md object-cover" />@{c.label}
                  <button
                    type="button"
                    aria-label={t("composer.untag.aria", "Untag @{{label}}", { label: c.label })}
                    className="text-muted hover:text-ink"
                    onClick={() => {
                      setChips((cur) => cur.filter((x) => x.label !== c.label));
                      setText((cur) => cur.replace(new RegExp(`(^|\\s)@${c.label}\\b ?`, "g"), "$1"));
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {pendingFiles.map((f) => (
                <FileChip key={f.id} file={f} onRemove={f.status === "failed" ? () => setPendingFiles((cur) => cur.filter((x) => x.id !== f.id)) : undefined} />
              ))}
              {textDocs.map((d) => (
                <FileChip key={d.id} file={{ id: d.id, name: d.name, kind: "document", status: "ready" }} onRemove={() => setTextDocs((cur) => cur.filter((x) => x.id !== d.id))} />
              ))}
              {unsentFiles.map((f) => (
                <FileChip
                  key={f.id}
                  file={f}
                  onRemove={
                    onFileRemove
                      ? () => {
                          setAutoSend(null);
                          onFileRemove(f.id);
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          ) : null}

          <div className={expanded ? "px-4 pt-3.5" : "px-3 pt-3"}>
            <textarea
              ref={inputRef}
              // While dictating: the draft plus the words being spoken, read-only so typing can't race them.
              readOnly={dictating}
              value={shown}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onBlur={() =>
                setTimeout(() => {
                  const now = document.activeElement;
                  // Focus came back (the @ button refocuses the box) or went into a picker: it stays open.
                  if (now === inputRef.current || popupsRef.current?.contains(now)) return;
                  setMention(null);
                  setSlash(null);
                }, 150)
              }
              onPaste={(e) => {
                const pasted = Array.from(e.clipboardData?.files || []);
                if (!pasted.length) return;
                /* A picture copied from one of this account's image cards (lib/agentic-v2/copied-image.js):
                   tag the stored original — its own @imgN when it is in this chat, the next label
                   (reusing the stored picture) when it is from another — instead of uploading a copy. */
                if (synced && !locked && pasted.length === 1 && isImageFile(pasted[0]) && hasCopiedImage()) {
                  matchCopiedImage(pasted[0]).then(
                    (hit) => {
                      if (!alive.current) return;
                      if (hit) pickRef.current?.({ asset_id: hit.asset_id, src: hit.src });
                      else addFilesRef.current?.(pasted);
                    },
                    () => alive.current && addFilesRef.current?.(pasted),
                  );
                  return;
                }
                addFiles(pasted);
              }}
              rows={1}
              disabled={disabled}
              aria-label={t("composer.message.aria", "Message")}
              placeholder={placeholder || (soulChat ? t("composer.placeholder.soul", "Say something…") : canTag ? t("composer.placeholder.withTags", "Ask anything… (/ for prompts, @ to tag an image)") : t("composer.placeholder.default", "Ask anything… (/ for prompts)"))}
              className={`${expanded ? "max-h-[max(70vh,20rem)]" : "max-h-60 min-h-[24px]"} w-full resize-none bg-transparent py-1 pl-1 pr-10 text-[15px] text-ink outline-none placeholder:text-faint`}
            />
          </div>

          {/* Quick Chat's divider between the text and the controls (components/chat/thread.jsx). */}
          <div className="mt-2 border-t border-line" />

          {/* While dictating, the frosted recording overlay covers this whole row (shared with Quick Chat and Compare). */}
          <div className="relative">
          <div inert={dictation.recording} className={`flex flex-wrap items-center gap-1 py-2 ${expanded ? "px-4" : "px-3"}`}>
            {/* One wrapping row: on a phone the tools that don't fit move to a second line (a sideways scroll hid the chat mode) and Send stays at the end. */}
            <div className="contents">
              <input
                ref={fileRef}
                type="file"
                accept={synced && uploadFile ? `image/*,${FILE_ACCEPT}` : inlineDocs ? `image/*,${TEXT_DOCUMENT_ACCEPT}` : "image/*"}
                multiple
                hidden
                data-testid="file-input"
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <IconButton label={(synced && uploadFile) || inlineDocs ? t("composer.attach.imagesOrFiles", "Attach images or files") : t("composer.attach.image", "Attach an image")} onClick={() => fileRef.current?.click()} disabled={locked}>
                <Paperclip className="h-4 w-4" />
              </IconButton>
              {canTag ? (
                <IconButton
                  label={t("composer.tagImage", "Tag an image")}
                  onClick={() => {
                    setGalleryOpen(false);
                    const el = inputRef.current;
                    const caret = el?.selectionStart ?? text.length;
                    const before = text.slice(0, caret);
                    const pad = before && !/\s$/.test(before) ? " " : "";
                    const next = `${before}${pad}@${text.slice(caret)}`;
                    setText(next);
                    setMention({ query: "", start: caret + pad.length });
                    requestAnimationFrame(() => {
                      el?.focus();
                      el?.setSelectionRange?.(caret + pad.length + 1, caret + pad.length + 1);
                    });
                  }}
                  disabled={locked}
                >
                  <AtSign className="h-4 w-4" />
                </IconButton>
              ) : null}
              {soulChat || !TEMPLATES_ENABLED ? null : (
                <IconButton ref={galleryToggleRef} label={t("composer.templates", "Templates")} aria-expanded={galleryOpen} onClick={() => setGalleryOpen((v) => !v)} disabled={locked}>
                  <LayoutTemplate className="h-4 w-4" />
                </IconButton>
              )}
              {soulChat || !DEEP_TOGGLE_ENABLED ? null : (
                <button
                  type="button"
                  aria-pressed={deep}
                  onClick={() => setDeep((v) => !v)}
                  title={t("composer.deep.title", "Deep: plan, research in parallel, then write")}
                  aria-label={t("composer.deep.label", "Deep")}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition ${deep ? "bg-accent/15 text-accent" : "text-muted hover:bg-selected hover:text-ink"}`}
                >
                  <Telescope className="h-4 w-4" /> <span className="hidden sm:inline">{t("composer.deep.label", "Deep")}</span>
                </button>
              )}
              {leftActions}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {undo && text === undo.after ? (
                <button
                  type="button"
                  onClick={() => {
                    setText(undo.before);
                    setUndo(null);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:bg-selected hover:text-ink"
                  data-testid="undo-improve"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden /> {t("composer.undo", "Undo")}
                </button>
              ) : null}
              {soulChat || !onOptimize ? null : (
                <IconButton label={t("composer.improve", "Improve prompt")} onClick={improve} disabled={locked || optimizing || !text.trim()}>
                  {optimizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                </IconButton>
              )}
              {extraActions}
              {dictation.supported ? (
                // Stays in place under the recording overlay (the row is inert meanwhile), so nothing shifts.
                dictation.transcribing ? (
                  <IconButton label={t("voiceMode.phase.transcribing", "Transcribing…")} disabled>
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </IconButton>
                ) : (
                  <IconButton label={t("composer.dictation.start", "Dictate")} onClick={dictation.start}>
                    <Mic className="h-4 w-4" />
                  </IconButton>
                )
              ) : null}
              {running ? (
                <button type="button" onClick={onStop} aria-label={t("composer.stop", "Stop")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-canvas transition hover:opacity-90">
                  <Square className="h-3.5 w-3.5" fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={send}
                  disabled={!canSend || waiting}
                  aria-label={t("composer.send", "Send")}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition hover:bg-accent-hover disabled:opacity-40"
                >
                  {waiting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUp className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>
          {dictation.recording ? (
            <DictationTracker
              stopLabel={t("composer.dictation.stop", "Stop dictation")}
              onStop={dictation.stop}
              getStream={dictation.getMeterStream}
              activity={dictation.activity}
              className={expanded ? "rounded-b-2xl px-4" : "rounded-b-xl px-3"}
            />
          ) : null}
          </div>
        </div>
      </ComposerShell>
      {belowBox || null}
      {waitingForFile ? (
        <p className="mt-2 flex items-center gap-1.5 px-1 text-xs text-muted" role="status" data-testid="composer-file-wait">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {FILE_WAIT_TEXT}
        </p>
      ) : readingFile ? (
        <p className="mt-2 flex items-center gap-1.5 px-1 text-xs text-muted" role="status" data-testid="composer-file-reading">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {FILE_WAIT_TEXT}
        </p>
      ) : null}
      {footnote ? (
        <p className="mt-2 px-1 text-center text-[11px] leading-snug text-faint" data-testid="composer-footnote">
          {footnote}
        </p>
      ) : null}
      {waiting ? (
        <p className="mt-2 px-1 text-xs text-muted" role="status" data-testid="plan-check">
          {t("composer.checkingPlan", "Checking your plan…")}
        </p>
      ) : null}
    </div>
  );
});

/**
 * Where a hand-off's auto-send stands: "wait" while anything is uploading
 * or (with a file) a new file is still being read, "failed" when its file
 * didn't make it, "send" otherwise. Only NEW files count (ones sent before
 * are the thread's).
 * @param {{needsFile:boolean, uploading:boolean, images:object[], files:object[], failedUploads:number}} s
 * @returns {"wait"|"failed"|"send"}
 */
export function handoffFileState({ needsFile, uploading, images = [], files = [], failedUploads = 0 }) {
  if (uploading) return "wait";
  if (!needsFile) return "send";
  const fresh = files.filter((f) => !f.sent);
  if (fresh.some((f) => f.status === "uploading" || f.status === "processing")) return "wait";
  if (images.some((i) => i.status === "ready") || fresh.some((f) => f.status === "ready")) return "send";
  if (failedUploads > 0 || fresh.some((f) => f.status === "failed" || f.status === "deleted")) return "failed";
  // Nothing in yet and nothing failed: the upload is about to register (or the timeout ends it).
  return "wait";
}

/**
 * BUG-042: files already sent with this chat, as one collapsed pill above
 * the box ("2 files in this chat") that opens to the full chips, so the
 * box is not cluttered after the answer. A failed file shows a warning.
 */
function ThreadFiles({ files, onRemove }) {
  const { t } = useTranslation("agents");
  const [open, setOpen] = useState(false);
  const failed = files.some((f) => f.status === "failed");
  const warned = files.some((f) => fileWarningText(f.warnings));
  return (
    <div className="mb-2 flex flex-col items-start gap-1.5" data-testid="thread-files">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-xs text-muted hover:text-ink"
        data-testid="thread-files-toggle"
      >
        {failed || warned ? <TriangleAlert className={`h-3.5 w-3.5 shrink-0 ${failed ? "text-danger" : "text-info"}`} aria-hidden /> : <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />}
        <span className="truncate">{files.length === 1 ? files[0].name : t("composer.threadFiles.count", { count: files.length, defaultValue_one: "{{count}} file in this chat", defaultValue_other: "{{count}} files in this chat" })}</span>
        <ChevronDown className={`h-3 w-3 shrink-0 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="flex flex-wrap gap-1.5" data-testid="thread-files-list">
          {files.map((f) => (
            <FileChip key={f.id} file={f} onRemove={onRemove ? () => onRemove(f.id) : undefined} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A file chip's second line: why it failed (or its status), its size, and any read warning. */
export function fileChipDetail(file) {
  return [fileStatusText(file), formatBytes(file.bytes), fileWarningText(file.warnings)].filter(Boolean).join(" · ");
}

/** A document / sheet / audio chip with its processing status. */
export function FileChip({ file, onRemove, compact = false }) {
  const { t } = useTranslation("agents");
  const Icon = FILE_ICON[file.kind] || FileText;
  const status = file.status;
  const detail = fileChipDetail(file);
  return (
    <span
      data-testid="file-chip"
      data-file-status={status}
      title={detail ? `${file.name}\n${detail}` : file.name}
      className={`inline-flex max-w-[14rem] items-center gap-1.5 rounded-lg border ${status === "failed" ? "border-danger/50" : "border-line"} bg-raised ${compact ? "h-6 px-1.5 text-[11px]" : "h-10 px-2 text-xs"} text-ink`}
    >
      {status === "uploading" || status === "processing" ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden />
      ) : status === "failed" ? (
        <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden />
      ) : (
        <Icon className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
      )}
      <span className="min-w-0">
        <span className="block truncate">{file.name}</span>
        {!compact ? <span className={`block truncate text-[10px] ${status === "failed" ? "text-danger" : fileWarningText(file.warnings) ? "text-info" : "text-faint"}`}>{detail}</span> : null}
      </span>
      {onRemove ? (
        <button type="button" aria-label={t("composer.remove.aria", "Remove {{name}}", { name: file.name })} onClick={onRemove} className="text-muted hover:text-ink">
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </span>
  );
}

function RemoveButton({ label, onClick }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-line bg-raised text-muted">
      <X className="h-3 w-3" />
    </button>
  );
}

function IconButton({ label, children, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink disabled:opacity-40"
      {...rest}
    >
      {children}
    </button>
  );
}
