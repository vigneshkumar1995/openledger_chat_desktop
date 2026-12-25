/** Lists that arrive a page at a time: one request at once, late answers dropped, nothing twice. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useOnReconnect } from "../app/connection";

const START = Object.freeze({ items: null, next: null, status: "loading" });
const merge = (a, b) => {
  const seen = new Set(a.map((x) => x.id));
  return [...a, ...b.filter((x) => !seen.has(x.id) && seen.add(x.id))];
};

/**
 * @param {(cursor: any) => Promise<{items: {id}[], next: any}>} load  a new function starts a new list
 * What failed is loaded again when the connection comes back.
 * status: loading | ready | error (the first page) | more | more-error (a later one; the list stays)
 */
export function usePages(load, enabled = true) {
  const [state, setState] = useState(START);
  const run = useRef(0);
  const busy = useRef(false);
  const next = useRef(null);

  const fetchPage = useCallback(
    async (cursor, first) => {
      const mine = (run.current += 1);
      busy.current = true;
      setState((s) => ({ ...s, status: first ? "loading" : "more" }));
      try {
        const page = await load(cursor);
        if (mine !== run.current) return;
        next.current = page.next ?? null;
        setState((s) => ({ items: merge(first ? [] : (s.items ?? []), page.items), next: next.current, status: "ready" }));
      } catch (err) {
        if (mine !== run.current) return;
        console.warn("[list]", err?.message ?? err);
        setState((s) => (first ? { items: [], next: null, status: "error" } : { ...s, status: "more-error" }));
      } finally {
        if (mine === run.current) busy.current = false;
      }
    },
    [load],
  );
  const reload = useCallback(() => fetchPage(null, true), [fetchPage]);
  useEffect(() => {
    if (!enabled) return undefined;
    void reload();
    return () => {
      run.current += 1;
      busy.current = false;
    };
  }, [reload, enabled]);

  const more = useCallback(() => {
    if (!busy.current && next.current !== null) void fetchPage(next.current, false);
  }, [fetchPage]);
  useOnReconnect(() => {
    if (!enabled) return;
    if (state.status === "error") void reload();
    else if (state.status === "more-error") more();
  });
  const change = useCallback((fn) => setState((s) => ({ ...s, items: fn(s.items ?? []) })), []);
  return { ...state, reload, more, change };
}
