"use client";

import { createContext, useContext } from "react";

/** Browser effects a workspace performs, injectable for tests. */
export const DEFAULT_DEPS = Object.freeze({
  fetch: (...args) => globalThis.fetch(...args),
  sleep: undefined,
  navigate: (href) => window.location.assign(href),
});

export const WorkspaceDeps = createContext(DEFAULT_DEPS);
export const useDeps = () => useContext(WorkspaceDeps);
