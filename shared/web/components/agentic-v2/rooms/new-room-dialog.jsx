"use client";

/**
 * "New team chat" (plan §3.7, R1): a title and the agents to start with —
 * role templates and the person's own assistants. Octo, the lead, is in
 * every room and isn't a choice. Default: Researcher and Copywriter.
 */

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { MAX_AGENTS, MAX_TITLE } from "@/lib/agentic-v2/rooms/shapes";
import { Modal, btn, btnPrimary, input } from "../modal";
import { Avatar } from "./avatar";
import { OctoMark } from "./octo";

const DEFAULT_TEMPLATES = ["researcher", "copywriter"];
const isDefault = (tpl) => DEFAULT_TEMPLATES.includes(String(tpl.id).toLowerCase()) || DEFAULT_TEMPLATES.includes(String(tpl.name).toLowerCase());

export function NewRoomDialog({ api, onClose, onCreated, assistantsApi = null }) {
  const { t } = useTranslation("agents");
  const [title, setTitle] = useState("");
  const [templates, setTemplates] = useState(null);
  const [assistants, setAssistants] = useState(null);
  const [picked, setPicked] = useState(() => new Set()); // "t:<id>" | "a:<id>"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    api
      .templates()
      .then((list) => {
        if (!live) return;
        setTemplates(list);
        setPicked((cur) => (cur.size ? cur : new Set(list.filter(isDefault).map((tpl) => `t:${tpl.id}`))));
      })
      .catch(() => live && setTemplates([]));
    (assistantsApi || agenticApi())
      .listAssistants()
      .then((list) => live && setAssistants(Array.isArray(list) ? list : []))
      .catch(() => live && setAssistants([]));
    return () => {
      live = false;
    };
  }, [api, assistantsApi]);

  const toggle = (key) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else if (next.size < MAX_AGENTS) next.add(key);
      return next;
    });

  async function create(e) {
    e.preventDefault();
    const name = title.trim();
    if (!name) {
      setError(t("rooms.newRoomDialog.errors.noTitle", "Give the team chat a title."));
      return;
    }
    setBusy(true);
    setError(null);
    const keys = [...picked];
    try {
      const room = await api.createRoom({
        title: name,
        templates: keys.filter((k) => k.startsWith("t:")).map((k) => k.slice(2)),
        agents: keys.filter((k) => k.startsWith("a:")).map((k) => k.slice(2)),
      });
      if (room) onCreated(room);
    } catch (err) {
      setError(err?.message || t("rooms.newRoomDialog.errors.create", "Could not create the team chat."));
      setBusy(false);
    }
  }

  return (
    <Modal title={t("rooms.newRoom", "New team chat")} onClose={onClose} testId="new-room-dialog" wide>
      <form onSubmit={create} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-xs text-muted">
          {t("rooms.newRoomDialog.titleLabel", "Title")}
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={MAX_TITLE} placeholder={t("rooms.newRoomDialog.titlePlaceholder", "Coffee brand launch")} className={input} data-testid="new-room-title" />
        </label>

        <div className="flex items-center gap-2.5 rounded-xl border border-line bg-canvas px-3 py-2">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-[#ff5500]/10" aria-hidden>
            <OctoMark size={16} />
          </span>
          <Trans t={t} i18nKey="rooms.newRoomDialog.lead" defaults="<name>HeyOpen</name><note>leads every team chat: plans bigger jobs and shares them out</note>" components={{ name: <span className="text-sm text-ink" />, note: <span className="text-xs text-faint" /> }} />
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-faint">{t("rooms.roles", "Roles")}</p>
          {templates === null ? <p className="text-xs text-faint">{t("rooms.loading", "Loading…")}</p> : null}
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {(templates || []).map((tpl) => (
              <Choice key={tpl.id} k={`t:${tpl.id}`} name={tpl.name} description={tpl.description} member={tpl} on={picked.has(`t:${tpl.id}`)} onToggle={toggle} />
            ))}
          </ul>
        </div>

        {assistants?.length ? (
          <div>
            <p className="mb-1.5 text-xs font-medium text-faint">{t("rooms.yourAssistants", "Your assistants")}</p>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {assistants.map((a) => (
                <Choice key={a.id} k={`a:${a.id}`} name={a.name} description={a.description} member={a} on={picked.has(`a:${a.id}`)} onToggle={toggle} />
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-xs text-faint">
          {t("rooms.newRoomDialog.picked", "{{picked}} of {{max}} agents picked. You can add or remove agents later.", { picked: picked.size, max: MAX_AGENTS })}
        </p>
        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn} onClick={onClose}>
            {t("common:actions.cancel", "Cancel")}
          </button>
          <button type="submit" className={btnPrimary} disabled={busy} data-testid="new-room-create">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {t("rooms.newRoomDialog.create", "Create")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Choice({ k, name, description, member, on, onToggle }) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        onClick={() => onToggle(k)}
        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${on ? "border-accent bg-accent/5" : "border-line hover:bg-selected"}`}
      >
        <Avatar size="sm" author={{ kind: "agent" }} member={member} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{name}</span>
          {description ? <span className="block truncate text-xs text-faint">{description}</span> : null}
        </span>
        <span className={`grid h-5 w-5 place-items-center rounded-md border ${on ? "border-accent bg-accent text-on-accent" : "border-line"}`} aria-hidden>
          {on ? <Check className="h-3.5 w-3.5" /> : null}
        </span>
      </button>
    </li>
  );
}
