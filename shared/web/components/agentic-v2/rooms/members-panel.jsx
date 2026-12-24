"use client";

/**
 * Members (plan §3.7, R2): the room's agents with their model and reply
 * mode, remove (Octo stays), and add from the person's assistants or a
 * role template. Up to 8 agents besides Octo.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { MAX_AGENTS } from "@/lib/agentic-v2/rooms/shapes";
import { Avatar } from "./avatar";
import { SidePanel } from "./side-panel";

export const REPLY_MODE_LABELS = {
  mentions: msg("agents:rooms.members.replyMode.mentions", "When mentioned"),
  all: msg("agents:rooms.members.replyMode.all", "Every message"),
  owner: msg("agents:rooms.members.replyMode.owner", "Only my messages"),
};

const SELECT = "h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-ink outline-none focus:border-accent";

export function MembersPanel({ roomId, members, api, onChanged, onClose, focusHandle = null, assistantsApi = null }) {
  const { t } = useTranslation("agents");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [models, setModels] = useState(null);
  const [adding, setAdding] = useState(false);
  const [assistants, setAssistants] = useState(null);
  const [templates, setTemplates] = useState(null);
  const listRef = useRef(null);

  const agents = useMemo(() => members.filter((m) => m.kind !== "user"), [members]);
  const extra = agents.filter((m) => !m.is_octo).length;
  const full = extra >= MAX_AGENTS;

  useEffect(() => {
    let live = true;
    api
      .models()
      .then((list) => live && setModels(list))
      .catch(() => live && setModels([]));
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => {
    if (!adding) return undefined;
    let live = true;
    const people = assistantsApi || agenticApi();
    Promise.all([people.listAssistants().catch(() => []), api.templates().catch(() => [])]).then(([a, tpls]) => {
      if (!live) return;
      setAssistants(Array.isArray(a) ? a : []);
      setTemplates(Array.isArray(tpls) ? tpls : []);
    });
    return () => {
      live = false;
    };
  }, [adding, api, assistantsApi]);

  useEffect(() => {
    if (!focusHandle) return;
    const row = listRef.current?.querySelector(`[data-handle="${CSS.escape(focusHandle)}"]`);
    row?.scrollIntoView?.({ block: "nearest" });
    row?.focus?.();
  }, [focusHandle, members]);

  async function act(key, fn) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      onChanged?.();
    } catch (err) {
      setError(err?.message || t("rooms.members.errors.generic", "That didn't work. Try again."));
    } finally {
      setBusy(null);
    }
  }

  const memberAssistantIds = useMemo(() => new Set(agents.map((m) => m.assistant_id).filter(Boolean)), [agents]);
  const memberTemplateNames = useMemo(() => new Set(agents.map((m) => String(m.name || "").toLowerCase())), [agents]);

  return (
    <SidePanel title={t("rooms.members.title", "Members")} onClose={onClose} testId="members-panel">
      <div className="flex flex-col gap-1 p-3" ref={listRef}>
        {error ? (
          <p role="alert" className="rounded-lg border border-danger/40 px-3 py-2 text-xs text-danger">
            {error}
          </p>
        ) : null}
        <ul className="flex flex-col gap-1">
          {agents.map((m) => (
            <li
              key={m.id}
              tabIndex={-1}
              data-handle={m.handle || ""}
              className={`rounded-xl border px-3 py-2.5 outline-none ${focusHandle && m.handle === focusHandle ? "border-accent" : "border-line"}`}
              data-testid="member-row"
            >
              <div className="flex items-center gap-2.5">
                <Avatar author={{ kind: "agent", is_octo: m.is_octo }} member={m} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {m.name} {m.is_octo ? <span className="ml-1 rounded-full bg-selected px-1.5 py-px text-[10px] font-medium text-muted">{t("rooms.members.lead", "Lead")}</span> : null}
                  </p>
                  <p className="truncate text-xs text-faint">@{m.handle}</p>
                </div>
                {!m.is_octo ? (
                  <button
                    type="button"
                    aria-label={t("rooms.members.remove", "Remove {{name}}", { name: m.name })}
                    title={t("rooms.members.remove", "Remove {{name}}", { name: m.name })}
                    disabled={busy !== null}
                    onClick={() => act(`rm:${m.id}`, () => api.removeMember(roomId, m.id))}
                    className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-selected hover:text-danger disabled:opacity-40"
                  >
                    {busy === `rm:${m.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                ) : null}
              </div>
              {m.description ? <p className="mt-1.5 text-xs text-muted">{m.description}</p> : null}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  {t("rooms.members.replies", "Replies")}
                  <select
                    className={SELECT}
                    value={m.reply_mode || "mentions"}
                    disabled={busy !== null || m.is_octo}
                    onChange={(e) => act(`rm-mode:${m.id}`, () => api.updateMember(roomId, m.id, { reply_mode: e.target.value }))}
                    aria-label={t("rooms.members.repliesLabel", "When {{name}} replies", { name: m.name })}
                  >
                    {Object.entries(REPLY_MODE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {tm(t, v)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-faint">
                  {t("rooms.members.model", "Model")}
                  <select
                    className={SELECT}
                    value={m.model_id || ""}
                    disabled={busy !== null || m.is_octo || !m.assistant_id || models === null}
                    onChange={(e) => act(`model:${m.id}`, () => api.updateMember(roomId, m.id, { model_id: e.target.value || null, assistant_id: m.assistant_id }))}
                    aria-label={t("rooms.members.modelLabel", "{{name}}'s model", { name: m.name })}
                  >
                    <option value="">{t("rooms.members.automatic", "Automatic")}</option>
                    {(models || []).map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                    {m.model_id && models && !models.some((x) => x.id === m.model_id) ? <option value={m.model_id}>{t("rooms.members.currentModel", "Current model")}</option> : null}
                  </select>
                </label>
              </div>
            </li>
          ))}
        </ul>

        {adding ? (
          <div className="mt-2 rounded-xl border border-line p-3" data-testid="add-member">
            <p className="mb-2 text-xs font-medium text-faint">{t("rooms.roles", "Roles")}</p>
            {templates === null ? <p className="text-xs text-faint">{t("rooms.loading", "Loading…")}</p> : null}
            <ul className="flex flex-col gap-1">
              {(templates || []).map((tpl) => {
                const already = memberTemplateNames.has(String(tpl.name || "").toLowerCase());
                return (
                  <li key={tpl.id}>
                    <button
                      type="button"
                      disabled={full || already || busy !== null}
                      onClick={() => act(`add:t:${tpl.id}`, async () => (await api.addMember(roomId, { template_id: tpl.id }), setAdding(false)))}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-selected disabled:opacity-40"
                    >
                      <Avatar size="sm" author={{ kind: "agent" }} member={tpl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-ink">{tpl.name}</span>
                        {tpl.description ? <span className="block truncate text-xs text-faint">{tpl.description}</span> : null}
                      </span>
                      {busy === `add:t:${tpl.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : already ? <span className="text-[11px] text-faint">{t("rooms.members.added", "Added")}</span> : <Plus className="h-3.5 w-3.5 text-muted" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mb-2 mt-3 text-xs font-medium text-faint">{t("rooms.yourAssistants", "Your assistants")}</p>
            {assistants === null ? <p className="text-xs text-faint">{t("rooms.loading", "Loading…")}</p> : null}
            {assistants?.length === 0 ? <p className="text-xs text-faint">{t("rooms.members.noAssistants", "You haven't made any assistants yet.")}</p> : null}
            <ul className="flex flex-col gap-1">
              {(assistants || []).map((a) => {
                const already = memberAssistantIds.has(a.id);
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      disabled={full || already || busy !== null}
                      onClick={() => act(`add:a:${a.id}`, async () => (await api.addMember(roomId, { assistant_id: a.id }), setAdding(false)))}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-selected disabled:opacity-40"
                    >
                      <Avatar size="sm" author={{ kind: "agent" }} member={a} />
                      <span className="min-w-0 flex-1 truncate text-ink">{a.name}</span>
                      {busy === `add:a:${a.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : already ? <span className="text-[11px] text-faint">{t("rooms.members.added", "Added")}</span> : <Plus className="h-3.5 w-3.5 text-muted" />}
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" onClick={() => setAdding(false)} className="mt-3 text-xs text-muted hover:text-ink">
              {t("common:actions.done", "Done")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={full}
            className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-3 py-2 text-sm text-muted hover:bg-selected hover:text-ink disabled:opacity-50"
            data-testid="add-member-button"
          >
            <Plus className="h-4 w-4" aria-hidden /> {full ? t("rooms.members.full", "Up to {{max}} agents besides HeyOpen", { max: MAX_AGENTS }) : t("rooms.members.add", "Add an agent")}
          </button>
        )}
      </div>
    </SidePanel>
  );
}
