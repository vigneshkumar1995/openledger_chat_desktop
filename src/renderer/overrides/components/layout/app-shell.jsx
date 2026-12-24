/**
 * The web app wraps every screen in its own sidebar and header. On the desktop
 * one frame stays put around all screens (workbench/workbench.jsx), so this
 * only tells that frame what the screen offers and draws the screen.
 */
import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { ToolHandoffResume } from "@/components/tool-pages/tool-handoff-resume";
import { publishControls, releaseControls, useSlot } from "@desktop/workbench/screen-controls";

export function AppShell({ children, headerActions, headerLeading, ...controls }) {
  const id = useId();
  const toolbar = useSlot("toolbar");
  useEffect(() => publishControls(id, controls));
  useEffect(() => () => releaseControls(id), [id]);
  return (
    <>
      <ToolHandoffResume />
      {children}
      {toolbar && (headerActions || headerLeading) ? createPortal(<>{headerLeading}{headerActions}</>, toolbar) : null}
    </>
  );
}
