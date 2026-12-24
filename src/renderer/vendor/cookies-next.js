/**
 * Desktop implementation of `cookies-next`.
 *
 * Script cookies do not exist on the app's own scheme, so preference cookies
 * live in localStorage. The one exception is `ethos_signed_in`: the backend
 * sets it beside the HttpOnly session cookie, both stay in the main process's
 * cookie jar, and the bridge hands over this non-secret marker only.
 */
const PREFIX = "heyopen:cookie:";
const MARKER = "ethos_signed_in";
const bridge = () => globalThis.heyopen?.session;

export function getCookie(name) {
  if (name === MARKER) return bridge()?.marker() || undefined;
  try {
    return localStorage.getItem(PREFIX + name) ?? undefined;
  } catch {
    return undefined;
  }
}
export function setCookie(name, value) {
  if (name === MARKER) return;
  try {
    localStorage.setItem(PREFIX + name, String(value));
  } catch {
    /* storage unavailable: the preference lasts for this run only */
  }
}
export function deleteCookie(name) {
  if (name === MARKER) {
    bridge()?.forgetMarker();
    return;
  }
  try {
    localStorage.removeItem(PREFIX + name);
  } catch {
    /* nothing stored */
  }
}
export const hasCookie = (name) => getCookie(name) !== undefined;
