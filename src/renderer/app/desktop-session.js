/** The renderer's half of a sign-in: adopt the session the main process has just created. */
import { getStore } from "@/lib/redux/store";
import { adoptSession, LOGIN_CLERK } from "@/lib/auth/session";

/** IPC cannot carry Error subclasses, so results are { ok, value } or { ok: false, error }. */
export function unwrap(result) {
  if (result?.ok) return result.value;
  const { message, code, errors } = result?.error ?? {};
  throw Object.assign(new Error(message || "Something went wrong. Please try again."), { code, errors });
}

export async function finishDesktopSignIn({ marker }) {
  adoptSession(marker, getStore().dispatch, LOGIN_CLERK);
}
