/**
 * Sign-in, start to finish: Clerk identity -> HeyOpen token -> session cookie.
 * The token is used once, here, and is never returned to the window.
 */
import { OAUTH_STRATEGIES } from "../../common/ipc.js";
import { createClerkClient } from "./clerk-native.js";

const OAUTH_TIMEOUT_MS = 10 * 60_000;
const JWT = /^[\w-]{4,}\.[\w-]{4,}\.[\w-]{4,}$/;

export function createAuthService({ config, fetchImpl, openExternal, clerk = createClerkClient({ publishableKey: config.clerkKey, fetchImpl, baseUrl: config.clerkUrl || undefined }), schedule = setTimeout, unschedule = clearTimeout }) {
  let email = null; // { mode, id } of the code just sent
  let oauth = null; // the one browser sign-in in flight
  let clerkSession = null;

  async function post(url, body, credentials) {
    const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials, bypassCustomProtocolHandlers: true });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(data?.message || "Sign-in failed. Please try again."), { code: data?.code });
    return data;
  }

  async function startSession({ sessionId, jwt }) {
    clerkSession = sessionId;
    const exchanged = await post(`${config.base.replace(/\/+$/, "")}/auth/oauth/exchange`, { id_token: jwt, opl: "" }, "omit");
    const token = exchanged?.data?.token;
    if (!JWT.test(token ?? "")) throw new Error("Sign-in failed. Please try again.");
    const { marker } = await post(`${config.webOrigin}/api/auth/session`, { token }, "include");
    return { marker, isNewUser: exchanged.data.is_new_user === true };
  }

  function settleOAuth(error, value) {
    const pending = oauth;
    oauth = null;
    if (!pending) return;
    unschedule(pending.timer);
    if (error) pending.reject(error);
    else pending.resolve(value);
  }
  const cancelled = () => Object.assign(new Error("Sign-in was cancelled."), { code: "cancelled" });

  return {
    async startEmail(address) {
      const clean = String(address ?? "").trim();
      if (clean.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw Object.assign(new Error("Enter a valid email address."), { errors: [{ code: "form_param_format_invalid" }] });
      email = await clerk.startEmail(clean);
      return { mode: email.mode };
    },
    async verifyEmail({ code } = {}) {
      if (!email) throw new Error("Send a new code first.");
      if (!/^\d{4,8}$/.test(String(code ?? ""))) throw Object.assign(new Error("That code isn’t right."), { errors: [{ code: "form_code_incorrect" }] });
      const result = await startSession(await clerk.verifyEmail({ ...email, code: String(code) }));
      email = null;
      return result;
    },
    async startOAuth(strategy) {
      if (!OAUTH_STRATEGIES.includes(strategy)) throw new Error("Unknown sign-in method.");
      settleOAuth(cancelled());
      const { id, url } = await clerk.startOAuth(strategy, config.oauthRedirect);
      const returned = new Promise((resolve, reject) => {
        oauth = { id, resolve, reject, timer: schedule(() => settleOAuth(Object.assign(new Error("Sign-in timed out. Please try again."), { code: "timeout" })), OAUTH_TIMEOUT_MS) };
      });
      returned.catch(() => {});
      await openExternal(url);
      const nonce = await returned;
      return startSession(await clerk.finishOAuth(id, nonce));
    },
    cancelOAuth: () => settleOAuth(cancelled()),
    /**
     * A deep link back from the browser. Any program can open one, so it only
     * counts while this app is waiting for it, and it carries no credential:
     * the nonce is useless without the client token held above.
     */
    handleCallback(params) {
      if (!oauth) return false;
      const nonce = params.get("rotating_token_nonce");
      if (nonce && nonce.length <= 512) settleOAuth(null, nonce);
      else settleOAuth(cancelled());
      return true;
    },
    async signOut() {
      settleOAuth(cancelled());
      email = null;
      const ending = clerkSession;
      clerkSession = null;
      await clerk.end(ending);
    },
  };
}
