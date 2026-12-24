/**
 * AI Tools. The list lives in the sidebar, so the hub is only a starting
 * point, and a tool is its workspace: form and result side by side with a
 * divider the user can move. Facts about the tool go to the inspector.
 */
import "@/components/tools-hub/shell/tools-hub.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/components/layout/app-shell";
import { ToolGlyph } from "@/components/tools-hub/shell/tool-glyph";
import { UpgradeFlash } from "@/components/tools-hub/shell/upgrade-flash";
import { familyById, familyStyle } from "@/components/tools-hub/shell/family-style";
import { ToolWorkspace } from "@/components/tools-hub/workspaces";
import { toolPath } from "@/lib/tools-hub/contract";
import { familyName } from "@/lib/tools-hub/family-text";
import { navigate } from "../next/location-store";
import { ScreenNotFound } from "../app/screen-states";
import { aliasOf, findTool, useToolText } from "../app/tools-catalog";
import { recentTools, rememberTool } from "../app/recent-tools";
import { go } from "../workbench/history/history-provider";
import { LIMITS, layoutStore, useLayout } from "../workbench/layout";
import { useSlot } from "../workbench/screen-controls";
import { Splitter } from "../workbench/splitter";

const STARTERS = ["ai-humanizer", "ai-image-generator", "background-remover", "ai-writer"];

function ToolButton({ tool, onOpen }) {
  return (
    <button type="button" className="wb-row !h-auto w-full py-2 text-left" onClick={() => onOpen(tool.slug)}>
      <ToolGlyph icon={tool.icon} family={tool.family} size="md" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{tool.name}</span><span className="block truncate text-xs text-muted">{tool.summary}</span></span>
    </button>
  );
}
const open = (slug) => go(toolPath(slug));

export function ToolsHubScreen() {
  const localize = useToolText();
  const recent = recentTools().map(findTool).filter(Boolean);
  const shown = recent.length ? recent : STARTERS.map(findTool).filter(Boolean);
  return (
    <AppShell>
      <div className="wb-scroll tools-hub h-full px-6 py-6" data-testid="tools-start">
        <div className="mx-auto max-w-xl">
          <h2 className="text-sm font-semibold text-ink">{recent.length ? "Recently used" : "Good places to start"}</h2>
          <div className="mt-2">{shown.map((tool) => <ToolButton key={tool.slug} tool={localize(tool)} onOpen={open} />)}</div>
          <p className="mt-4 text-xs text-muted">Pick any tool from the sidebar, or press the search shortcut and type its name.</p>
        </div>
      </div>
    </AppShell>
  );
}

export function ToolScreen({ slug }) {
  const target = aliasOf(slug);
  useEffect(() => {
    if (target) navigate(toolPath(target), { replace: true });
  }, [target]);
  if (target) return null;
  const tool = findTool(slug);
  return tool ? <Tool key={slug} tool={tool} /> : <ScreenNotFound />;
}

function Tool({ tool: english }) {
  const localize = useToolText();
  const tool = useMemo(() => localize(english), [localize, english]);
  const inspector = useSlot("inspector");
  useEffect(() => rememberTool(english.slug), [english.slug]);
  return (
    <AppShell headerActions={<UpgradeFlash />}>
      <div className="wb-scroll tools-hub wb-tool th-fam h-full" style={familyStyle(familyById(tool.family))} data-testid="tool-page" data-slug={tool.slug}>
        <ResizableColumns><ToolWorkspace tool={tool} /></ResizableColumns>
      </div>
      {inspector ? createPortal(<ToolFacts tool={tool} english={english} localize={localize} />, inspector) : null}
    </AppShell>
  );
}

function ToolFacts({ tool, english, localize }) {
  const { t } = useTranslation("tools");
  const related = english.related.map(findTool).filter(Boolean).slice(0, 8).map(localize);
  return (
    <div className="tools-hub px-3 py-3">
      <h2 className="text-sm font-semibold text-ink">{tool.name}</h2>
      <p className="mt-0.5 text-xs text-muted">{familyName(t, familyById(tool.family))}</p>
      <p className="mt-3 text-[13px] leading-relaxed text-ink">{tool.sub}</p>
      {related.length ? <h3 className="mb-1 mt-5 text-xs font-medium text-muted">{t("tools:page.pairs", "Pairs well with")}</h3> : null}
      <div className="-mx-2">{related.map((r) => <ToolButton key={r.slug} tool={r} onOpen={open} />)}</div>
    </div>
  );
}

/**
 * Puts a divider in the gap between a tool's form and its result. The shared
 * workspace draws the two columns (.ws-cols); wide tools and narrow windows
 * stack them, and then there is nothing to divide.
 */
function ResizableColumns({ children }) {
  const { toolForm } = useLayout();
  const root = useRef(null);
  const [gap, setGap] = useState(null);
  useEffect(() => {
    const el = root.current;
    const measure = () => {
      const cols = el.querySelector(".ws-cols:not(.ws-cols-wide)");
      const [left, right] = cols ? cols.children : [];
      const a = left?.getBoundingClientRect();
      const b = right?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const next = a && b && b.left >= a.right ? { x: (a.right + b.left) / 2 - box.left, y: a.top - box.top, height: Math.max(a.height, b.height), width: cols.clientWidth } : null;
      setGap((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    const sizes = new ResizeObserver(measure);
    const watch = () => {
      sizes.disconnect();
      sizes.observe(el);
      el.querySelectorAll(".ws-cols, .ws-cols > *").forEach((n) => sizes.observe(n));
      measure();
    };
    const tree = new MutationObserver(watch);
    tree.observe(el, { childList: true, subtree: true });
    watch();
    return () => {
      sizes.disconnect();
      tree.disconnect();
    };
  }, [toolForm]);
  return (
    <div ref={root} className="relative" style={{ "--tool-form": `${toolForm}fr`, "--tool-result": `${100 - toolForm}fr` }}>
      {children}
      {gap ? <Splitter label="Resize form and result" unit="percent" value={toolForm} limit={LIMITS.toolForm} scale={100 / gap.width} onChange={(v) => layoutStore.set({ toolForm: v })} className="wb-splitter-float" style={{ left: gap.x, top: gap.y, height: gap.height }} /> : null}
    </div>
  );
}
