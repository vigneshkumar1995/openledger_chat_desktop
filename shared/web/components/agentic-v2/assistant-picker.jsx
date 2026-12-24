"use client";

/**
 * The composer's assistant picker (M7, plan §3.7): "No assistant", the
 * user's own assistants, and the built-in starters. Picking a starter
 * copies it into the user's list first (plan: "Use" = create from
 * template); if that copy can't be made, the chat still runs with the
 * starter itself (the BFF resolves `builtin_*` ids from the catalog).
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Bot, Check, ChevronDown, Loader2 } from "lucide-react";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { galleryList } from "@/lib/agentic-v2/assistants";
import { useAgentsCatalog } from "@/lib/agentic-v2/catalog-text";

export function AssistantPicker({ api, value, onChange, disabled }) {
  const { t } = useTranslation("agents");
  const catalog = useAgentsCatalog();
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(null);
  const [place, setPlace] = useState(null);
  const button = useRef(null);
  const list = useRef(null);

  useEffect(() => {
    if (!open || mine !== null) return;
    api
      .listAssistants()
      .then((l) => setMine(Array.isArray(l) ? l : []))
      .catch(() => setMine([]));
  }, [open, mine, api]);

  // The composer's tool row scrolls sideways (overflow-x-auto), which clips anything
  // absolutely placed inside it, so the list lives in <body> at the button's position.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = (e) => {
      if (e?.target instanceof Node && list.current?.contains(e.target)) return;
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const next = listPlacement(r, window.innerWidth, window.innerHeight);
      // Every scroll anywhere on the page lands here: re-render only when the list must move.
      setPlace((cur) => (cur && PLACE_KEYS.every((k) => cur[k] === next[k]) ? cur : next));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const inside = (t) => button.current?.contains(t) || list.current?.contains(t);
    const onDown = (e) => !inside(e.target) && setOpen(false);
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function choose(a, { starter = false } = {}) {
    if (!a) {
      onChange(null);
      setOpen(false);
      return;
    }
    if (!starter) {
      onChange(a);
      setOpen(false);
      return;
    }
    setBusy(a.id);
    let picked = a;
    try {
      const copy = await api.copyStarter(a);
      if (copy?.id) {
        picked = copy;
        setMine((cur) => [...(cur || []), copy]);
      }
    } catch {
      /* use the starter as is */
    } finally {
      setBusy(null);
    }
    onChange(picked);
    setOpen(false);
  }

  const lists = galleryList(mine || [], catalog.builtins);
  const menu =
    open && place ? (
      <div
        ref={list}
        role="listbox"
        aria-label={t("assistantPicker.list.aria", "Assistants")}
        style={{ position: "fixed", left: place.left, width: place.width, maxHeight: place.maxHeight, ...(place.up ? { bottom: place.bottom } : { top: place.top }) }}
        className="z-[60] overflow-y-auto rounded-xl border border-line bg-raised p-1 text-sm shadow-lg"
        data-testid="assistant-list"
      >
        <Option selected={!value} onClick={() => choose(null)} emoji="—" name={t("assistantPicker.none", "No assistant")} />
        {mine === null ? (
          <p className="px-2 py-1.5 text-xs text-faint">
            <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> {t("assistantPicker.loading", "Loading…")}
          </p>
        ) : null}
        {lists.mine.length ? <p className="px-2 pb-0.5 pt-1.5 text-xs font-medium text-faint">{t("assistantPicker.yours", "Yours")}</p> : null}
        {lists.mine.map((a) => (
          <Option key={a.id} selected={value?.id === a.id} onClick={() => choose(a)} emoji={a.emoji} name={a.name} hint={a.description} />
        ))}
        {mine !== null && lists.starters.length ? <p className="px-2 pb-0.5 pt-1.5 text-xs font-medium text-faint">{t("assistantPicker.starters", "Starters")}</p> : null}
        {mine !== null
          ? lists.starters.map((a) => <Option key={a.id} selected={value?.id === a.id} busy={busy === a.id} onClick={() => choose(a, { starter: true })} emoji={a.emoji} name={a.name} hint={a.description} />)
          : null}
        <a href={`${AGENTIC_CHAT_PATH}/assistants`} className="mt-1 block border-t border-line px-2 py-1.5 text-xs text-muted hover:text-ink">
          {t("assistantPicker.manage", "Manage assistants…")}
        </a>
      </div>
    ) : null;
  return (
    <div className="shrink-0">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t("assistantPicker.button.title", "Pick an assistant")}
        className={`inline-flex h-8 max-w-[10rem] items-center gap-1 rounded-lg px-2 text-xs font-medium transition ${value ? "bg-accent/15 text-accent" : "text-muted hover:bg-selected hover:text-ink"}`}
        data-testid="assistant-picker"
      >
        {value ? <span aria-hidden>{value.emoji || "🤖"}</span> : <Bot className="h-4 w-4" />}
        <span className="truncate">{value ? value.name : t("assistantPicker.button.label", "Assistant")}</span>
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
      </button>
      {menu ? createPortal(menu, document.body) : null}
    </div>
  );
}

const LIST_WIDTH = 256;
const PLACE_KEYS = ["left", "width", "maxHeight", "up", "bottom", "top"];
const LIST_MAX_HEIGHT = 320;
const EDGE = 8;
const GAP = 4;

/** Where the list goes for a button at `r`: above it when there is more room there (the composer sits low), kept inside the viewport. */
export function listPlacement(r, vw, vh) {
  const width = Math.min(LIST_WIDTH, vw - EDGE * 2);
  const left = Math.max(EDGE, Math.min(r.left, vw - width - EDGE));
  const above = r.top - GAP - EDGE;
  const below = vh - r.bottom - GAP - EDGE;
  const up = above >= below;
  const maxHeight = Math.max(120, Math.min(LIST_MAX_HEIGHT, up ? above : below));
  return { left, width, maxHeight, up, bottom: vh - r.top + GAP, top: r.bottom + GAP };
}

function Option({ selected, onClick, emoji, name, hint, busy }) {
  return (
    <button type="button" role="option" aria-selected={selected} onClick={onClick} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-selected" data-testid="assistant-option">
      <span aria-hidden className="w-5 shrink-0 text-center">
        {emoji || "🤖"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ink">{name}</span>
        {hint ? <span className="line-clamp-1 block text-xs text-faint">{hint}</span> : null}
      </span>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" /> : selected ? <Check className="h-3.5 w-3.5 text-accent" /> : null}
    </button>
  );
}
