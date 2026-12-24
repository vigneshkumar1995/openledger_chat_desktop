/**
 * Clerk's native-app API (the one its mobile SDKs use), from the main process.
 *
 * `_is_native=1` makes Clerk return its client token in the Authorization
 * header instead of a cookie. The token lives in memory only: once Clerk's
 * session token is exchanged for a HeyOpen session, nothing here is needed.
 */
import { randomUUID } from "node:crypto";

export class ClerkError extends Error {
  constructor(status, errors) {
    const first = errors?.[0];
    super(first?.long_message || first?.message || "Sign-in failed. Please try again.");
    this.name = "ClerkError";
    this.status = status;
    this.code = first?.code;
    this.errors = (errors ?? []).map(({ code, message, long_message: longMessage }) => ({ code, message, longMessage }));
  }
}

/** pk_live_<base64 of "host$"> -> https://host */
export function frontendApi(publishableKey) {
  const match = /^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/.exec(publishableKey || "");
  const host = match ? Buffer.from(match[1], "base64").toString("utf8").replace(/\$$/, "") : "";
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new Error("Sign-in isn't configured in this build.");
  return `https://${host.toLowerCase()}`;
}

const EMAIL_CODE = "email_code";
const failure = (code, message) => new ClerkError(400, [{ code, message }]);

export function createClerkClient({ publishableKey, fetchImpl, baseUrl }) {
  let clientToken = "";
  const deviceId = randomUUID();

  async function call(method, path, params = {}) {
    const url = new URL(`/v1${path}`, baseUrl ?? frontendApi(publishableKey));
    url.searchParams.set("_is_native", "1");
    const headers = { "x-mobile": "1", "x-native-device-id": deviceId, ...(clientToken ? { authorization: clientToken } : {}) };
    let body;
    if (method === "GET") for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    else {
      headers["content-type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(params).toString();
    }
    const res = await fetchImpl(url.href, { method, headers, body, credentials: "omit", bypassCustomProtocolHandlers: true });
    const token = res.headers.get("authorization");
    if (token) clientToken = token;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ClerkError(res.status, data?.errors);
    return data?.response ?? data;
  }

  async function sessionToken(sessionId) {
    if (!sessionId) throw failure("not_finished", "We couldn’t finish signing you in. Please try again.");
    const { jwt } = await call("POST", `/client/sessions/${encodeURIComponent(sessionId)}/tokens`);
    if (!jwt) throw failure("not_finished", "We couldn’t finish signing you in. Please try again.");
    return { sessionId, jwt };
  }

  return {
    /** Signs in with the address, or starts an account when there is none. */
    async startEmail(email) {
      let signIn;
      try {
        signIn = await call("POST", "/client/sign_ins", { identifier: email });
      } catch (err) {
        if (err.code !== "form_identifier_not_found") throw err;
        const signUp = await call("POST", "/client/sign_ups", { email_address: email });
        await call("POST", `/client/sign_ups/${signUp.id}/prepare_verification`, { strategy: EMAIL_CODE });
        return { mode: "signUp", id: signUp.id };
      }
      const factor = signIn.supported_first_factors?.find((f) => f.strategy === EMAIL_CODE);
      if (!factor) throw failure("no_email_factor", "That account can’t receive a sign-in code. Please use another method.");
      await call("POST", `/client/sign_ins/${signIn.id}/prepare_first_factor`, { strategy: EMAIL_CODE, email_address_id: factor.email_address_id });
      return { mode: "signIn", id: signIn.id };
    },
    async verifyEmail({ mode, id, code }) {
      const done = await (mode === "signUp"
        ? call("POST", `/client/sign_ups/${id}/attempt_verification`, { strategy: EMAIL_CODE, code })
        : call("POST", `/client/sign_ins/${id}/attempt_first_factor`, { strategy: EMAIL_CODE, code }));
      return sessionToken(done.created_session_id);
    },
    async startOAuth(strategy, redirectUrl) {
      const signIn = await call("POST", "/client/sign_ins", { strategy, redirect_url: redirectUrl });
      const url = signIn.first_factor_verification?.external_verification_redirect_url;
      if (!url || new URL(url).protocol !== "https:") throw failure("misconfigured_oauth_provider", "That sign-in isn’t available right now.");
      return { id: signIn.id, url };
    },
    async finishOAuth(id, nonce) {
      const signIn = await call("GET", `/client/sign_ins/${id}`, { rotating_token_nonce: nonce });
      if (signIn.created_session_id) return sessionToken(signIn.created_session_id);
      if (signIn.first_factor_verification?.status !== "transferable") {
        const reason = signIn.first_factor_verification?.error;
        throw new ClerkError(400, reason ? [reason] : undefined);
      }
      /* First visit with this provider: the sign-in becomes a new account. */
      const signUp = await call("POST", "/client/sign_ups", { transfer: "true" });
      return sessionToken(signUp.created_session_id);
    },
    async end(sessionId) {
      if (clientToken && sessionId) await call("POST", `/client/sessions/${encodeURIComponent(sessionId)}/end`).catch(() => {});
      clientToken = "";
    },
  };
}
