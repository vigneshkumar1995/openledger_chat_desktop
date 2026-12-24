"use client";

import { useCallback, useEffect, useState } from "react";

const SHOW_MS = 2400;

/** [node, show]: render `node` once; `show(text)` flashes a short status message. */
export function useToast() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), SHOW_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const show = useCallback((text) => setToast({ text, at: Date.now() }), []);
  const node = (
    <div className="ws-toast-host" role="status" aria-live="polite">
      {toast ? (
        <p key={toast.at} className="ws-toast">
          {toast.text}
        </p>
      ) : null}
    </div>
  );
  return [node, show];
}
