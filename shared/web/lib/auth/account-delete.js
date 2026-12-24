import { sessionMarker } from "./cookies";
import { tx } from "@/lib/i18n/translate";

const GRACE_DAYS = 30;

export { GRACE_DAYS as ACCOUNT_DELETE_GRACE_DAYS };

/**
 * Browser calls the same-origin Next proxy. Direct calls to
 * apidn …/users/delete-request are challenged by Cloudflare (HTML 403,
 * no CORS) and surface as "Could not reach the server".
 */
export function getAccountDeleteRequestUrl() {
  if (typeof window !== "undefined") {
    return "/api/account/delete-request";
  }
  const base = String(process.env.NEXT_PUBLIC_BASE_SERVER_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (!base) {
    return "https://apidn.openledger.dev/web/api/v2/users/delete-request";
  }
  return `${base}/users/delete-request`;
}

export async function requestAccountDeletion() {
  if (!sessionMarker()) {
    return { ok: false, error: tx("app:accountDelete.signedOut", "You need to be signed in to delete your account.") };
  }

  let res;
  try {
    /**
     * ⚠️ NEVER SEND Authorization ON THIS PATH against ais.openledger.xyz.
     * Cloudflare returns a bare text/plain 502 whenever Authorization is
     * present on POST /api/account/delete-request (cookie-only or
     * x-session-token succeed). The route reads the HttpOnly session
     * cookie itself.
     */
    res = await fetch(getAccountDeleteRequestUrl(), {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({}),
    });
  } catch {
    return {
      ok: false,
      error: tx("app:accountDelete.network", "Could not reach the server. Check your connection and try again."),
    };
  }

  if (res.ok) return { ok: true };

  let message = tx("app:accountDelete.requestFailed", "Request failed ({{status}}).", { status: res.status });
  try {
    const body = await res.json();
    if (body?.error || body?.message) {
      message = String(body.error || body.message);
    }
  } catch {
    // keep status message
  }
  return { ok: false, error: message };
}
