/**
 * useIsClient — false during SSR and the first (hydration) render, true
 * afterwards.
 *
 * The idiomatic way in this codebase to defer browser-only work such as
 * createPortal or reading localStorage. Uses useSyncExternalStore rather
 * than a `useEffect(() => setMounted(true))`, which triggers a cascading
 * re-render and the react-hooks/set-state-in-effect rule.
 */

"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

export function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true, // client
    () => false, // server / first render
  );
}
