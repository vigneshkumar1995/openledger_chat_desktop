/**
 * Retry under a Quick Chat answer that the connection broke. The shared chat
 * offers none on a failed answer; for this one failure asking again is the cure.
 */
import { ActionBarPrimitive, useAuiState } from "@assistant-ui/react";
import { RotateCw } from "lucide-react";
import { isConnectionFailure } from "../../common/connection.js";

export function ConnectionRetry({ text }) {
  const live = useAuiState((s) => s.message?.status?.error?.message ?? s.message?.status?.error);
  const last = useAuiState((s) => Boolean(s.message?.isLast));
  if (!last || !isConnectionFailure(text ?? live)) return null;
  return <ActionBarPrimitive.Reload className="wb-button mt-2 inline-flex items-center gap-2" data-testid="connection-retry"><RotateCw aria-hidden className="size-3.5" /> Retry</ActionBarPrimitive.Reload>;
}
