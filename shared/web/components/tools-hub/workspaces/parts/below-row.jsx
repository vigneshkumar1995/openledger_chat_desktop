"use client";

import { createContext, useContext } from "react";

/** The tool page's "Pairs well with" section, handed down so it can sit under the workspace. */
export const WorkspaceAside = createContext(null);

/** The full-width row under a workspace. */
export function BelowRow() {
  const aside = useContext(WorkspaceAside);
  return aside ? <div className="ws-below">{aside}</div> : null;
}
