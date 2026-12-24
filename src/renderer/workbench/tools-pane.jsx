/** The sidebar's tool list, grouped by family. */
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePathname } from "next/navigation";
import { ToolGlyph } from "@/components/tools-hub/shell/tool-glyph";
import { toolPath } from "@/lib/tools-hub/contract";
import { familyName } from "@/lib/tools-hub/family-text";
import { allTools, familiesWith, toolTile, useToolText } from "../app/tools-catalog";
import { go } from "./history/history-provider";
import { FilterInput, PaneHeader } from "./history/history-pane";
import { focusFirstItem, moveFocus } from "./list-keys";

export function ToolsPane() {
  const { t } = useTranslation("tools");
  const localize = useToolText();
  const pathname = usePathname();
  const [text, setText] = useState("");
  const list = useRef(null);
  const tiles = useMemo(() => allTools().map((tool) => toolTile(localize(tool))), [localize]);
  const families = useMemo(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return familiesWith(tiles.filter((tool) => words.every((w) => `${tool.name} ${tool.summary} ${tool.keywords ?? ""}`.toLowerCase().includes(w))));
  }, [tiles, text]);
  const active = tiles.find((tool) => toolPath(tool.slug) === pathname)?.slug;
  const first = families[0]?.tools[0]?.slug;
  const open = (slug, newWindow) => (newWindow ? void window.heyopen.openWindow(toolPath(slug)) : go(toolPath(slug)));

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="tools-pane">
      <PaneHeader title="Tools" />
      <div className="px-2 pb-2"><FilterInput value={text} onChange={setText} placeholder="Filter tools" onDown={() => focusFirstItem(list.current)} /></div>
      <div ref={list} role="tree" aria-label="Tools" className="wb-scroll flex-1 px-1.5 pb-3" onKeyDown={moveFocus}>
        {families.map((family) => (
          <div key={family.id} role="group" aria-label={familyName(t, family)} className="wb-group">
            <h3 className="px-2 pb-1 pt-3 text-xs font-medium text-muted">{familyName(t, family)}</h3>
            {family.tools.map((tool) => (
              <div
                key={tool.slug}
                role="treeitem"
                data-item
                aria-selected={tool.slug === active}
                tabIndex={tool.slug === (active ?? first) ? 0 : -1}
                title={tool.summary}
                className="wb-row"
                onClick={(e) => open(tool.slug, e.metaKey || e.ctrlKey)}
                onAuxClick={(e) => e.button === 1 && open(tool.slug, true)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  open(tool.slug, e.metaKey || e.ctrlKey);
                }}
                onContextMenu={async (e) => {
                  e.preventDefault();
                  const choice = await window.heyopen.menu([{ id: "open", label: "Open" }, { id: "window", label: "Open in new window" }]);
                  if (choice) open(tool.slug, choice === "window");
                }}
              >
                <span className="wb-glyph"><ToolGlyph icon={tool.icon} family={tool.family} size="md" /></span>
                <span className="min-w-0 flex-1 truncate">{tool.name}</span>
              </div>
            ))}
          </div>
        ))}
        {families.length ? null : <p className="px-2 py-3 text-xs text-muted">No tools match.</p>}
      </div>
    </div>
  );
}
