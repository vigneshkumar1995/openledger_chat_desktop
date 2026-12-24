"use client";

/**
 * The team room composer (plan §3.7, R3, R4, R9).
 * ------------------------------------------------------------------
 *   - `@` opens the room's agents and `@all` (keyboard: ↑ ↓ to move,
 *     Enter or Tab to pick, Esc to close); the text box is an ARIA
 *     combobox over that list;
 *   - "Anyone": the message is a shared request — every eligible agent
 *     wakes and exactly one takes it;
 *   - attachments as in a chat: images and files go to Studio first
 *     (presign → PUT → complete) and only their ids travel;
 *   - Stop (while turns run) cancels every running and queued turn in
 *     the room. Sending stays open while agents work: the person can add
 *     to the brief.
 * Enter sends, Shift+Enter is a new line. The text box clears at once;
 * a send that fails stays in the list with Retry.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUp, Loader2, Paperclip, Square, Users, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";
import { ComposerShell } from "@/components/chat/composer-shell";
import { FILE_ACCEPT, isImageFile, shortName } from "@/lib/agentic-v2/files";
import { insertMention, mentionAt, suggestMentions } from "@/lib/agentic-v2/rooms/mentions";
import { MAX_TEXT } from "@/lib/agentic-v2/rooms/shapes";
import { Avatar } from "./avatar";

const MAX_ATTACHMENTS = 5;
let localSeq = 0;

/**
 * @param {object} props
 * @param {object[]} props.members
 * @param {(text:string, opts:{shared_request:boolean, attachments:object[]}) => any} props.onSend
 * @param {() => Promise<any>} [props.onStop]
 * @param {boolean} [props.running]   turns are queued or running
 * @param {boolean} [props.stopping]
 * @param {(file:File) => Promise<{asset_id?:string, file_id?:string}>} [props.upload]
 * @param {string} [props.placeholder]
 * @param {boolean} [props.compact]   the thread panel's composer
 * @param {boolean} [props.disabled]
 */
export function RoomComposer({ members, onSend, onStop, running = false, stopping = false, upload, placeholder, compact = false, disabled = false }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const [text, setText] = useState("");
  const [anyone, setAnyone] = useState(false);
  const [mention, setMention] = useState(null); // {query, start}
  const [active, setActive] = useState(0);
  const [files, setFiles] = useState([]); // {key, name, status:"uploading"|"ready"|"failed", asset_id?, file_id?, preview?}
  const [notice, setNotice] = useState(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const listId = useId();
  const optionId = (i) => `${listId}-opt-${i}`;

  const options = useMemo(() => (mention ? suggestMentions(members, mention.query) : []), [members, mention]);
  const open = options.length > 0;

  // Previews are object URLs: release them when a chip goes or the composer unmounts.
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);
  useEffect(
    () => () => {
      for (const f of filesRef.current) if (f.preview) URL.revokeObjectURL(f.preview);
    },
    [],
  );

  const grow = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, []);
  useEffect(grow, [text, grow]);

  function onChange(e) {
    const value = e.target.value;
    setText(value);
    setNotice(null);
    const m = mentionAt(value, e.target.selectionStart ?? value.length);
    setMention(m);
    setActive(0);
  }

  function pick(option) {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const { text: next, caret: at } = insertMention(text, mention.start, caret, option.handle);
    setText(next);
    setMention(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange?.(at, at);
    });
  }

  const uploading = files.some((f) => f.status === "uploading");
  const ready = files.filter((f) => f.status === "ready");
  const canSend = !disabled && !uploading && (text.trim().length > 0 || ready.length > 0) && text.length <= MAX_TEXT;

  function send() {
    if (!canSend) {
      if (text.length > MAX_TEXT) setNotice(t("rooms.composer.tooLong", "Keep a message under {{max}} characters.", { max: MAX_TEXT.toLocaleString(locale) }));
      return;
    }
    onSend(text.trim(), { shared_request: anyone, attachments: ready.map((f) => (f.asset_id ? { asset_id: f.asset_id } : { file_id: f.file_id, name: f.name })) });
    setText("");
    setAnyone(false);
    // The sent message shows uploaded images from the server; the local previews can go.
    for (const f of files) if (f.preview) URL.revokeObjectURL(f.preview);
    setFiles([]);
    setMention(null);
  }

  function onKeyDown(e) {
    if (open) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => (i + 1) % options.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => (i - 1 + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[Math.min(active, options.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
      e.preventDefault();
      send();
    }
  }

  async function addFiles(list) {
    const incoming = [...(list || [])].slice(0, Math.max(0, MAX_ATTACHMENTS - files.length));
    if (!incoming.length) {
      if (list?.length) setNotice(t("rooms.composer.tooManyFiles", "Attach up to {{max}} at a time.", { max: MAX_ATTACHMENTS }));
      return;
    }
    if (!upload) return;
    for (const file of incoming) {
      const key = `f${++localSeq}`;
      const image = isImageFile(file);
      const preview = image ? URL.createObjectURL(file) : null;
      setFiles((cur) => [...cur, { key, name: shortName(file.name, 40), status: "uploading", preview }]);
      try {
        const out = await upload(file);
        setFiles((cur) => cur.map((f) => (f.key === key ? { ...f, status: "ready", asset_id: out?.asset_id, file_id: out?.file_id || out?.id } : f)));
      } catch (err) {
        setFiles((cur) => cur.map((f) => (f.key === key ? { ...f, status: "failed" } : f)));
        setNotice(err?.message || t("rooms.composer.attachFailed", "{{name}} couldn't be attached.", { name: shortName(file.name, 40) }));
      }
    }
  }

  function removeFile(key) {
    setFiles((cur) => {
      const gone = cur.find((f) => f.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return cur.filter((f) => f.key !== key);
    });
  }

  return (
    <div className={compact ? "w-full px-3 pb-3" : "mx-auto w-full max-w-3xl px-4 pb-6"} data-testid="room-composer">
      <ComposerShell expanded={false} onExpandedChange={() => {}}>
        <div
          className="relative flex w-full flex-col"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer?.files);
          }}
        >
          {open ? (
            <ul id={listId} role="listbox" aria-label={t("rooms.composer.mentionList", "Mention someone")} className="absolute bottom-full left-0 z-30 mb-2 max-h-64 w-72 overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-lg" data-testid="mention-list">
              {options.map((o, i) => (
                <li
                  key={o.handle}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => {
                    e.preventDefault(); // keep the caret in the text box
                    pick(o);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === active ? "bg-selected text-ink" : "text-muted"}`}
                  data-handle={o.handle}
                >
                  {o.kind === "all" ? (
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-selected text-muted" aria-hidden>
                      <Users className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <Avatar size="sm" author={{ kind: "agent", is_octo: o.is_octo }} member={o} />
                  )}
                  <span className="min-w-0 flex-1 truncate text-ink">{o.name}</span>
                  <span className="text-xs text-faint">@{o.handle}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {files.length ? (
            <div className="flex flex-wrap gap-2 px-3 pt-3" data-testid="room-attachments">
              {files.map((f) => (
                <span key={f.key} className={`inline-flex h-9 max-w-[12rem] items-center gap-1.5 rounded-lg border ${f.status === "failed" ? "border-danger/50" : "border-line"} bg-raised px-2 text-xs text-ink`}>
                  {f.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local preview
                    <img src={f.preview} alt="" className="h-6 w-6 rounded object-cover" />
                  ) : null}
                  {f.status === "uploading" ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted" aria-hidden /> : null}
                  <span className="truncate">{f.name}</span>
                  <button type="button" aria-label={t("rooms.composer.removeFile", "Remove {{name}}", { name: f.name })} onClick={() => removeFile(f.key)} className="text-muted hover:text-ink">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <textarea
            ref={inputRef}
            value={text}
            rows={1}
            onChange={onChange}
            onKeyDown={onKeyDown}
            onBlur={() => setMention(null)}
            onSelect={(e) => {
              // Moving the caret out of an @word closes the list.
              if (mention) setMention(mentionAt(e.target.value, e.target.selectionStart ?? e.target.value.length));
            }}
            placeholder={placeholder ?? t("rooms.composer.placeholder", "Message the team — type @ to mention an agent")}
            aria-label={t("rooms.composer.inputLabel", "Message")}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-activedescendant={open ? optionId(Math.min(active, options.length - 1)) : undefined}
            disabled={disabled}
            className="max-h-60 min-h-[44px] w-full resize-none bg-transparent px-4 pt-3 text-[15px] text-ink outline-none placeholder:text-faint"
            data-testid="room-input"
          />

          <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-1">
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {upload ? (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={`image/*,${FILE_ACCEPT}`}
                    multiple
                    hidden
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button type="button" aria-label={t("rooms.composer.attach", "Attach images or files")} title={t("rooms.composer.attach", "Attach images or files")} onClick={() => fileRef.current?.click()} disabled={disabled} className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-selected hover:text-ink disabled:opacity-40">
                    <Paperclip className="h-4 w-4" />
                  </button>
                </>
              ) : null}
              <button
                type="button"
                role="switch"
                aria-checked={anyone}
                onClick={() => setAnyone((v) => !v)}
                title={t("rooms.composer.anyoneHint", "Ask the whole team: the first agent to take it answers, the others stay quiet")}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition ${anyone ? "bg-accent/15 text-accent" : "text-muted hover:bg-selected hover:text-ink"}`}
                data-testid="anyone-switch"
              >
                <Users className="h-4 w-4" aria-hidden /> {t("rooms.anyone", "Anyone")}
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {running && onStop ? (
                <button
                  type="button"
                  onClick={() => onStop()}
                  disabled={stopping}
                  aria-label={stopping ? t("rooms.composer.stopping", "Stopping the team") : t("rooms.composer.stop", "Stop the team")}
                  title={t("rooms.composer.stopHint", "Stop every agent working on this")}
                  className="grid h-8 w-8 place-items-center rounded-full bg-ink text-canvas transition hover:opacity-90 disabled:opacity-50"
                  data-testid="room-stop"
                >
                  {stopping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" fill="currentColor" />}
                </button>
              ) : null}
              <button type="button" onClick={send} disabled={!canSend} aria-label={t("rooms.composer.send", "Send")} className="grid h-8 w-8 place-items-center rounded-full bg-accent text-on-accent transition hover:bg-accent-hover disabled:opacity-40" data-testid="room-send">
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </ComposerShell>
      {notice ? (
        <p className="mt-2 px-1 text-xs text-danger" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
