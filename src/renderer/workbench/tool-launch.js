/** Opening and pinning a tool, the same from the tools list, a tool's details and an empty chat. */
import { linkHref } from "@/components/tools-hub/workspaces/engines/link-workspace";
import { toolPath } from "@/lib/tools-hub/contract";
import { rememberTool } from "../app/recent-tools";
import { MAX_PINS, refreshShelf, togglePin } from "../app/tool-shelf";
import { popupActions } from "../kit/actions";
import { go } from "./history/history-provider";
import { showNotice } from "./notice";

/** A tool that only opens another part of the app goes straight there; a page with one button would be in the way. */
const placeOf = (tool) => (tool.config.engine === "link" ? linkHref(tool.config.href, tool.config.prefill) : toolPath(tool.slug));
function open(tool, newWindow) {
  if (newWindow) return void window.heyopen.openWindow(placeOf(tool));
  if (tool.config.engine === "link") {
    rememberTool(tool.slug);
    refreshShelf();
  }
  return go(placeOf(tool));
}
export function pin(slug) {
  if (!togglePin(slug)) showNotice(`You can pin up to ${MAX_PINS} tools. Unpin one first.`);
}
/** Every button that opens a tool: a click, a new window with the middle button, and a menu. */
export const launch = (tool, pinned) => ({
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
