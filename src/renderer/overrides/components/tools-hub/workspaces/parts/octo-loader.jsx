/** While a tool works: what it is doing, and how far it is. The website's mascot stays on the website. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const STEP_MS = 1800;

export function OctoLoader({ messages, progress = null, children = null }) {
  const { t } = useTranslation("tools");
  const [index, setIndex] = useState(0);
  const list = messages?.length ? messages : [t("tools:loader.working", "Working on it")];
  useEffect(() => {
    if (list.length < 2) return undefined;
    const timer = setInterval(() => setIndex((i) => (i + 1) % list.length), STEP_MS);
    return () => clearInterval(timer);
  }, [list.length]);
  const known = typeof progress === "number";
  return (
    <div className="ws-octo-load" role="status" aria-live="polite" data-testid="tool-working">
      <p className="ws-octo-msg">{list[index % list.length]}…</p>
      <div className={`ws-lbar ${known ? "" : "ws-lbar-indeterminate"}`} aria-hidden><span style={known ? { width: `${Math.max(4, Math.min(100, progress))}%` } : undefined} /></div>
      {known ? <p className="ws-octo-sub">{t("tools:loader.percent", "{{pct}}% done", { pct: Math.round(progress) })}</p> : null}
      {children}
    </div>
  );
}
