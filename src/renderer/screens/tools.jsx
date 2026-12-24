/**
 * AI Tools. The hub is one page to search and browse; a tool is its workspace:
 * form and result side by side with a divider the user can move. Facts about
 * the tool go to the details panel.
 */
import "@/components/tools-hub/shell/tools-hub.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ToolGlyph } from "@/components/tools-hub/shell/tool-glyph";
import { UpgradeFlash } from "@/components/tools-hub/shell/upgrade-flash";
import { familyById, familyStyle } from "@/components/tools-hub/shell/family-style";
import { ToolWorkspace } from "@/components/tools-hub/workspaces";
import { toolPath } from "@/lib/tools-hub/contract";
import { familyName } from "@/lib/tools-hub/family-text";
import { navigate } from "../next/location-store";
import { ScreenNotFound } from "../app/screen-states";
import { aliasOf, allTools, familiesWith, findTool, useToolText } from "../app/tools-catalog";
import { recentTools, rememberTool } from "../app/recent-tools";
import { PageFrame, PageState } from "../kit/page";
import { go } from "../workbench/history/history-provider";
import { LIMITS, layoutStore, useLayout } from "../workbench/layout";
import { SearchBox, Tabs } from "../workbench/controls";
import { focusFirstItem, moveFocus } from "../workbench/list-keys";
import { useSlot } from "../workbench/screen-controls";
import { Splitter } from "../workbench/splitter";

const open = (slug, newWindow) => (newWindow ? void window.heyopen.openWindow(toolPath(slug)) : go(toolPath(slug)));

function ToolButton({ tool }) {
  return (
    <button
      type="button"
      data-item
      className="wb-tool-item"
      onClick={(e) => open(tool.slug, e.metaKey || e.ctrlKey)}
      onAuxClick={(e) => e.button === 1 && open(tool.slug, true)}
      onContextMenu={async (e) => {
        e.preventDefault();
        const choice = await window.heyopen.menu([{ id: "open", label: "Open" }, { id: "window", label: "Open in new window" }]);
        if (choice) open(tool.slug, choice === "window");
      }}
    >
      <ToolGlyph icon={tool.icon} family={tool.family} size="md" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{tool.name}</span><span className="block truncate text-xs text-muted">{tool.summary}</span></span>
    </button>
  );
}

const ToolGroup = ({ title, tools }) => (
  <section aria-label={title} className="mt-7">
    <h2 className="mb-1 text-[13px] font-semibold text-ink">{title}</h2>
    <div className="wb-tool-grid">{tools.map((tool) => <ToolButton key={tool.slug} tool={tool} />)}</div>
  </section>
);

export function ToolsHubScreen() {
  const { t } = useTranslation("tools");
  const localize = useToolText();
  const [text, setText] = useState("");
  const [family, setFamily] = useState("all");
  const page = useRef(null);
  const tools = useMemo(() => allTools().map(localize), [localize]);
  const families = useMemo(() => familiesWith(tools), [tools]);
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  /* Searching looks through every family, whichever tab is showing. */
  const found = words.length ? tools.filter((tool) => words.every((w) => `${tool.name} ${tool.summary} ${tool.keywords ?? ""}`.toLowerCase().includes(w))) : null;
  const recent = family === "all" ? recentTools().map((slug) => tools.find((tool) => tool.slug === slug)).filter(Boolean).slice(0, 4) : [];
  return (
        <PageFrame
          title="AI Tools"
          data-testid="tools-page"
          tools={<SearchBox page className="kit-search" value={text} onChange={setText} placeholder="Search tools" onDown={() => focusFirstItem(page.current)} />}
          scope={found ? null : <Tabs label="Kind of tool" value={family} onChange={setFamily} tabs={[["all", "All"], ...families.map((f) => [f.id, familyName(t, f)])]} />}
        >
          <div ref={page} className="tools-hub kit-pad" onKeyDown={(e) => e.target.closest("[data-item]") && moveFocus(e)}>
          {found ? (
            found.length ? <ToolGroup title={found.length === 1 ? "1 tool" : `${found.length} tools`} tools={found} /> : <PageState icon={Search} title={`No tools match “${text.trim()}”.`} />
          ) : (
            <>
              {recent.length ? <ToolGroup title="Recently used" tools={recent} /> : null}
              {families.filter((f) => family === "all" || f.id === family).map((f) => <ToolGroup key={f.id} title={familyName(t, f)} tools={f.tools} />)}
            </>
          )}
          </div>
        </PageFrame>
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
      <div className="-mx-2">{related.map((r) => <ToolButton key={r.slug} tool={r} />)}</div>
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
