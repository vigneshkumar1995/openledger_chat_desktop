/** The right-hand pane: models and an outline for chats, facts and neighbours for a tool. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { Check, Lock } from "lucide-react";
import { ModelIcon } from "@/components/chat/model-icon";
import { isModelHidden, isModelLocked, requiredPlanFor } from "@/lib/ai/model-access";
import { MODEL_TABS, tabHasModel, tabLabelMsg } from "@/lib/ai/model-tabs";
import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import { isModeBlocked } from "@/lib/ai/modes";
import { isPrivacyBlocked } from "@/lib/ai/privacy";
import { clearCreditBlock } from "@/lib/billing/credit-block-store";
import { isMatureOn, requestMatureConsent } from "@/lib/chat/mature-store";
import { buildModelLockAlert } from "@/lib/chat/model-lock-message";
import { clearModelLockAlert, setModelLockAlert } from "@/lib/chat/model-lock-store";
import { modelStore, useCatalogMode, useCatalogPrivacy, useModelCatalog, useSelectedModel } from "@/lib/chat/model-store";
import { useUserPlan } from "@/lib/chat/plan-store";
import { tm } from "@/lib/i18n/msg";
import { INSPECTOR_TAB_EVENT, takeInspectorTab } from "./command-runner";
import { SearchBox } from "./controls";
import { focusFirstItem, moveFocus } from "./list-keys";
import { slotRef } from "./screen-controls";
import { useOutline } from "./use-outline";

const slot = slotRef("inspector");
const TABS = { chat: [["model", "Model"], ["outline", "Outline"]], agentic: [["outline", "Outline"]] };

export function Inspector({ kind }) {
  const [tab, setTab] = useState("model");
  const root = useRef(null);
  useEffect(() => {
    const onTab = () => {
      const wanted = takeInspectorTab();
      if (!wanted) return;
      setTab(wanted);
      requestAnimationFrame(() => root.current?.querySelector("[data-pane-filter]")?.focus());
    };
    onTab(); // asked for while this pane was still closed
    window.addEventListener(INSPECTOR_TAB_EVENT, onTab);
    return () => window.removeEventListener(INSPECTOR_TAB_EVENT, onTab);
  }, []);
  /* The screen fills these itself. */
  if (kind === "tool") return <div ref={slot} className="wb-scroll h-full" data-testid="tool-inspector" />;
  if (kind === "page") return <div ref={slot} className="h-full" data-testid="page-details" />;
  const tabs = TABS[kind];
  const shown = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];
  return (
    <div ref={root} className="flex h-full min-h-0 flex-col" data-testid="inspector">
      {tabs.length === 1 ? <h2 className="px-4 pb-2 pt-3 text-xs font-medium text-muted">{tabs[0][1]}</h2> : <div className="px-2 pb-2 pt-2">
        <div className="wb-segments" role="tablist" aria-label="Details">
          {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={shown === id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
      </div>}
      {shown === "model" ? <ModelList /> : <Outline />}
    </div>
  );
}

function ModelList() {
  const { t } = useTranslation("chat");
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const { displayPlan: plan, status } = useUserPlan();
  const catalog = useModelCatalog();
  const [selected] = useSelectedModel();
  const mode = useCatalogMode();
  const privacy = useCatalogPrivacy();
  const [text, setText] = useState("");
  const list = useRef(null);
  const groups = useMemo(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const open = catalog.filter((m) => !isModelHidden(m, plan, { signedIn, planKnown: status === "ready" }) && words.every((w) => `${m.label} ${m.id} ${m.provider ?? ""}`.toLowerCase().includes(w)));
    const seen = new Set();
    return MODEL_TABS.map((tab) => ({ tab, models: open.filter((m) => !seen.has(m.id) && tabHasModel(tab, m) && seen.add(m.id)) })).filter((g) => g.models.length);
  }, [catalog, text, plan, signedIn, status]);
  const first = groups[0]?.models[0]?.id;
  const hasSelected = groups.some((g) => g.models.some((m) => m.id === selected));

  /* The same order of checks as the shared picker (model-selector.jsx, choose). */
  const choose = (model) => {
    if (model.available === false || isModeBlocked(model, mode) || isPrivacyBlocked(model, privacy)) return;
    if (isModelLocked(model, plan, { signedIn })) return setModelLockAlert(buildModelLockAlert({ model, signedIn, catalog }));
    const use = () => {
      clearModelLockAlert();
      clearCreditBlock();
      modelStore.set(model.id);
    };
    if (isUnfilteredModel(model) && !isMatureOn()) requestMatureConsent({ model, onAllowed: use });
    else use();
  };
  return (
    <>
      <div className="px-2 pb-2"><SearchBox value={text} onChange={setText} placeholder="Filter models" onDown={() => focusFirstItem(list.current)} /></div>
      <div ref={list} role="listbox" aria-label="Models" className="wb-scroll flex-1 px-1.5 pb-3" onKeyDown={moveFocus}>
        {groups.map(({ tab, models }) => (
          <div key={tab.id} role="group" aria-label={tm(t, tabLabelMsg(tab))}>
            <h3 className="px-2 pb-1 pt-2 text-xs text-muted">{tm(t, tabLabelMsg(tab))}</h3>
            {models.map((model) => {
              const locked = isModelLocked(model, plan, { signedIn });
              const blocked = model.available === false || isModeBlocked(model, mode) || isPrivacyBlocked(model, privacy);
              const on = model.id === selected;
              return (
                <div
                  key={model.id}
                  role="option"
                  data-item
                  aria-selected={on}
                  aria-disabled={blocked || undefined}
                  tabIndex={on || (!hasSelected && model.id === first) ? 0 : -1}
                  title={model.available === false ? "Not available right now" : blocked ? "Not available with your current speed or privacy setting" : model.id}
                  className="wb-row aria-disabled:opacity-45"
                  onClick={() => choose(model)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    choose(model);
                  }}
                >
                  <span className="grid size-4 shrink-0 place-items-center"><ModelIcon model={model} /></span>
                  <span className="min-w-0 flex-1 truncate">{model.label}</span>
                  {locked ? <span className="flex items-center gap-1 text-xs text-muted"><Lock className="!size-3" aria-hidden />{signedIn ? requiredPlanFor(model)?.name : "Sign in"}</span> : null}
                  {on ? <Check aria-hidden className="!text-ink" /> : null}
                </div>
              );
            })}
          </div>
        ))}
        {groups.length ? null : <p className="px-2 py-3 text-xs text-muted">{catalog.length ? "No models match." : "Models haven’t loaded yet."}</p>}
      </div>
    </>
  );
}

function Outline() {
  const { items, active, show } = useOutline();
  if (!items.length) return <p className="px-4 py-3 text-xs text-muted">Your messages in this chat will be listed here, so you can jump between them.</p>;
  return (
    <div role="listbox" aria-label="Messages in this chat" className="wb-scroll flex-1 px-1.5 pb-3" onKeyDown={moveFocus}>
      {items.map((item, i) => (
        <div
          key={item.id}
          role="option"
          data-item
          aria-selected={item.id === active}
          tabIndex={item.id === active || (!active && i === 0) ? 0 : -1}
          className="wb-row !h-auto !items-start py-1.5"
          onClick={() => show(item.id)}
          onKeyDown={(e) => e.key === "Enter" && show(item.id)}
        >
          <span className="w-4 shrink-0 text-right text-xs tabular-nums text-muted">{i + 1}</span>
          <span className="line-clamp-2 min-w-0 flex-1">{item.text}</span>
        </div>
      ))}
    </div>
  );
}
