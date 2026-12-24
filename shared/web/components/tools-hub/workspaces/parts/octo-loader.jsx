"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

const STEP_MS = 1800;

/** "Octo at his laptop" overlay over a result area while a run has nothing to show yet. */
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
    <div className="ws-octo-load" role="status" aria-live="polite">
      <div className="ws-octo-stage" aria-hidden>
        <span className="ws-octo-shadow" />
        {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size decorative mascot from /public */}
        <img src="/tools-hub/octo-mascot.webp" alt="" width={176} height={166} className="ws-octo-img" />
        <span className="ws-spark ws-spark-1" />
        <span className="ws-spark ws-spark-2" />
        <span className="ws-spark ws-spark-3" />
      </div>
      <p className="ws-octo-msg">
        {list[index % list.length]}
        <span className="ws-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      </p>
      <div className={`ws-lbar ${known ? "" : "ws-lbar-indeterminate"}`} aria-hidden>
        <span style={known ? { width: `${Math.max(4, Math.min(100, progress))}%` } : undefined} />
      </div>
      <p className="ws-octo-sub">{known ? t("tools:loader.percent", "{{pct}}% done", { pct: Math.round(progress) }) : t("tools:loader.onIt", "HeyOpen is on it")}</p>
      {children}
    </div>
  );
}
