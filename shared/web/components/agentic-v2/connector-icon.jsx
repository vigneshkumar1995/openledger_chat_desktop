"use client";

/**
 * A connector's icon from the catalog: https only, loaded lazily with no
 * referrer. Anything else, or an image that fails to load, is the Plug icon.
 */

import { useState } from "react";
import { Plug } from "lucide-react";
import { safeIconUrl } from "@/lib/agentic-v2/connector-catalog";

export function ConnectorIcon({ url, className = "h-8 w-8", iconClassName = "h-4 w-4" }) {
  const src = safeIconUrl(url);
  const [failed, setFailed] = useState(null);
  if (!src || failed === src) {
    return (
      <span className={`grid shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted ${className}`} data-testid="connector-icon-fallback">
        <Plug className={iconClassName} aria-hidden />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- third-party icon, not proxied
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
      className={`shrink-0 rounded-lg border border-line bg-raised object-contain p-0.5 ${className}`}
      data-testid="connector-icon"
    />
  );
}
