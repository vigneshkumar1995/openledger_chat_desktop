/**
 * AI Tools. The list is one page to search and browse by kind, with the pinned
 * and recently used ones first. A tool is its workspace: name and one line of
 * guidance, the form on the left with its main button always in view, the
 * result on the right, over the height of the window.
 */
import "@/components/tools-hub/shell/tools-hub.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Pin, PinOff, Search } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { ToolGlyph } from "@/components/tools-hub/shell/tool-glyph";
import { UpgradeFlash } from "@/components/tools-hub/shell/upgrade-flash";
import { familyById, familyStyle } from "@/components/tools-hub/shell/family-style";
import { ToolWorkspace } from "@/components/tools-hub/workspaces";
import { linkHref } from "@/components/tools-hub/workspaces/engines/link-workspace";
import { toolPath } from "@/lib/tools-hub/contract";
import { familyName } from "@/lib/tools-hub/family-text";
import { navigate } from "../next/location-store";
import { ScreenNotFound } from "../app/screen-states";
import { rememberTool } from "../app/recent-tools";
import { MAX_PINS, refreshShelf, togglePin, useToolShelf } from "../app/tool-shelf";
import { aliasOf, allTools, familiesWith, findTool, useToolText } from "../app/tools-catalog";
import { popupActions } from "../kit/actions";
import { nextBox } from "../kit/geometry";
import { PageFrame, PageState } from "../kit/page";
import { go } from "../workbench/history/history-provider";
import { LIMITS, layoutStore, useLayout } from "../workbench/layout";
import { IconButton, SearchBox, Tabs, mac } from "../workbench/controls";
import { focusFirstItem, moveFocus } from "../workbench/list-keys";
import { showNotice } from "../workbench/notice";
import { useSlot } from "../workbench/screen-controls";
import { Splitter } from "../workbench/splitter";

/** A tool that only opens another part of the app goes straight there; a page with one button would be in the way. */
const placeOf = (tool) => (tool.config.engine === "link" ? linkHref(tool.config.href, tool.config.prefill) : toolPath(tool.slug));
function open(tool, newWindow) {
  if (newWindow) return void window.heyopen.openWindow(placeOf(tool));
  if (tool.config.engine === "link") rememberTool(tool.slug);
  return go(placeOf(tool));
}
function pin(slug) {
  if (!togglePin(slug)) showNotice(`You can pin up to ${MAX_PINS} tools. Unpin one first.`);
}
/** Every button that opens a tool: a click, a new window with the middle button, and a menu. */
const launch = (tool, pinned) => ({
  type: "button",
  "data-item": "",
  onClick: (e) => open(tool, e.metaKey || e.ctrlKey),
  onAuxClick: (e) => e.button === 1 && open(tool, true),
  onContextMenu: (e) => {
    e.preventDefault();
    void popupActions([
      { id: "open", label: "Open", run: () => open(tool) },
      { id: "window", label: "Open in new window", run: () => open(tool, true) },
      null,
      { id: "pin", label: pinned ? "Unpin" : "Pin", run: () => pin(tool.slug) },
    ]);
  },
});

function ToolRow({ tool, pinned }) {
  const label = `${pinned ? "Unpin" : "Pin"} ${tool.name}`;
  return (
    <div className="tool-row" style={familyStyle(tool.family)}>
      <button {...launch(tool, pinned)} className="wb-tool-item" title={tool.summary}>
        <ToolGlyph icon={tool.icon} family={tool.family} size="md" />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{tool.name}</span><span className="tool-about">{tool.summary}</span></span>
      </button>
      <button type="button" className="wb-icon" aria-pressed={pinned} aria-label={label} title={label} onClick={() => pin(tool.slug)}>{pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}</button>
    </div>
  );
}

const ToolGroup = ({ title, tools, pins, count = true }) => (
  <section aria-label={title}>
    <h2>{title}{count ? <span>{tools.length}</span> : null}</h2>
    <div className="wb-tool-grid">{tools.map((tool) => <ToolRow key={tool.slug} tool={tool} pinned={pins.includes(tool.slug)} />)}</div>
  </section>
);

export function ToolsHubScreen() {
  const { t } = useTranslation("tools");
  const localize = useToolText();
  const [text, setText] = useState("");
  const [family, setFamily] = useState("all");
  const page = useRef(null);
  const shelf = useToolShelf();
  const tools = useMemo(() => allTools().map(localize), [localize]);
  const families = useMemo(() => familiesWith(tools), [tools]);
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  /* Searching looks through every family, whichever tab is showing. */
  const found = words.length ? tools.filter((tool) => words.every((w) => `${tool.name} ${tool.summary} ${tool.keywords ?? ""}`.toLowerCase().includes(w))) : null;
  const pins = shelf.pinned;
  const pick = (slugs) => (family === "all" ? slugs.map((slug) => tools.find((tool) => tool.slug === slug)).filter(Boolean) : []);
  const pinned = pick(pins);
  const recent = pick(shelf.recent.filter((slug) => !pins.includes(slug))).slice(0, 4);
  const body = useRef(null);
  const show = (id) => {
    setFamily(id);
    body.current?.scrollTo(0, 0);
  };
  /* The arrows go where they point, across the columns; the other keys as in every list. */
  const onKeyDown = (e) => {
    if (!e.target.matches("[data-item]")) return;
    if (!e.key.startsWith("Arrow")) return void moveFocus(e);
    e.preventDefault();
    const all = [...page.current.querySelectorAll("[data-item]")];
    const next = nextBox(all.map((el) => el.getBoundingClientRect()), all.indexOf(e.target), e.key);
    if (next !== null) all[next].focus();
  };
  return (
        <PageFrame
          title="AI Tools"
          data-testid="tools-page"
          bodyRef={body}
          tools={<SearchBox page className="kit-search" value={text} onChange={setText} placeholder="Search tools" onDown={() => focusFirstItem(page.current)} />}
          scope={found ? null : <Tabs label="Kind of tool" value={family} onChange={show} tabs={[["all", "All"], ...families.map((f) => [f.id, familyName(t, f)])]} />}
        >
          <div ref={page} className="tools-hub tool-list" onKeyDown={onKeyDown}>
          {found ? (
            found.length ? <ToolGroup title={found.length === 1 ? "1 tool" : `${found.length} tools`} count={false} tools={found} pins={pins} /> : <PageState icon={Search} title={`No tools match “${text.trim()}”.`} />
          ) : (
            <>
              {pinned.length ? <ToolGroup title="Pinned" count={false} tools={pinned} pins={pins} /> : null}
              {recent.length ? <ToolGroup title="Recently used" count={false} tools={recent} pins={pins} /> : null}
              {families.filter((f) => family === "all" || f.id === family).map((f) => <ToolGroup key={f.id} title={familyName(t, f)} tools={f.tools} pins={pins} />)}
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

/** The box to type in, when the tool starts with one. A photo or file tool starts with its drop area instead. */
function useFirstField(root) {
  useEffect(() => {
    const field = root.current.querySelector(".ws-form .ws-field:first-child :is(textarea, input[type='text'], input[type='url']), .ws-form > textarea");
    const busy = document.activeElement?.matches("input, textarea") || document.querySelector("[aria-modal='true'], dialog[open]");
    if (field && !busy) field.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the tool opens
}

function Tool({ tool: english }) {
  const localize = useToolText();
  const tool = useMemo(() => localize(english), [localize, english]);
  const inspector = useSlot("inspector");
  const root = useRef(null);
  const { pinned } = useToolShelf();
  const isPinned = pinned.includes(english.slug);
  useEffect(() => {
    rememberTool(english.slug);
    refreshShelf();
  }, [english.slug]);
  useFirstField(root);
  return (
    <AppShell headerActions={<><UpgradeFlash /><IconButton label={isPinned ? "Unpin tool" : "Pin tool"} aria-pressed={isPinned} onClick={() => pin(english.slug)}>{isPinned ? <PinOff /> : <Pin />}</IconButton></>}>
      <div ref={root} className="tools-hub wb-tool th-fam" style={{ ...familyStyle(familyById(tool.family)), "--run-keys": mac ? '"⌘ ↩"' : '"Ctrl ↵"' }} data-testid="tool-page" data-slug={tool.slug}>
        <header className="tool-head">
          <ToolGlyph icon={tool.icon} family={tool.family} size="sm" />
          <div className="min-w-0 flex-1"><h2>{tool.name}</h2><p>{tool.summary}</p></div>
        </header>
        <div className="tool-body wb-scroll" data-layout={tool.layout ?? "split"}><ResizableColumns><ToolWorkspace tool={tool} /></ResizableColumns></div>
      </div>
      {inspector ? createPortal(<ToolFacts tool={tool} english={english} localize={localize} />, inspector) : null}
    </AppShell>
  );
}

/** A related tool, in the details panel. */
const Chip = ({ tool, pinned }) => (
  <button {...launch(tool, pinned)} className="tool-chip" style={familyStyle(tool.family)} title={tool.summary}>
    <ToolGlyph icon={tool.icon} family={tool.family} size="sm" /><span className="truncate">{tool.name}</span>
  </button>
);

function ToolFacts({ tool, english, localize }) {
  const { t } = useTranslation("tools");
  const { pinned } = useToolShelf();
  const related = english.related.map(findTool).filter(Boolean).slice(0, 8).map(localize);
  return (
    <div className="tools-hub px-3 py-3">
      <h2 className="text-sm font-semibold text-ink">{tool.name}</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-ink">{tool.sub}</p>
      {related.length ? <h3 className="mb-1.5 mt-5 text-xs font-medium text-muted">{t("tools:page.pairs", "Pairs well with")}</h3> : null}
      <div className="grid gap-1.5">{related.map((r) => <Chip key={r.slug} tool={r} pinned={pinned.includes(r.slug)} />)}</div>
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
    <div ref={root} className="tool-columns" style={{ "--tool-form": `${toolForm}fr`, "--tool-result": `${100 - toolForm}fr` }}>
      {children}
      {gap ? <Splitter label="Resize form and result" unit="percent" value={toolForm} limit={LIMITS.toolForm} scale={100 / gap.width} onChange={(v) => layoutStore.set({ toolForm: v })} className="wb-splitter-float" style={{ left: gap.x, top: gap.y, height: gap.height }} /> : null}
    </div>
  );
}
