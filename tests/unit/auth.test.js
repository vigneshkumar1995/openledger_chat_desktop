import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAuthService } from "../../src/main/auth/auth-service.js";
import { createClerkClient, frontendApi } from "../../src/main/auth/clerk-native.js";
import { CODE, startMockBackend } from "../mock-backend.mjs";

let backend;
beforeAll(async () => {
  backend = await startMockBackend();
});
afterAll(() => backend.close());
beforeEach(() => {
  backend.seen.length = 0;
  backend.state.oauth = "existing";
});

function service(overrides = {}) {
  const config = { webOrigin: backend.origin, base: `${backend.origin}/base`, clerkKey: "", oauthRedirect: "heyopen://sso-callback" };
  const fetchImpl = (url, { bypassCustomProtocolHandlers: _b, ...options }) => fetch(url, options);
  const openExternal = vi.fn(async () => {});
  const clerk = createClerkClient({ fetchImpl, baseUrl: backend.origin });
  return { openExternal, auth: createAuthService({ config, fetchImpl, openExternal, clerk, ...overrides }) };
}
const params = (o) => new URLSearchParams(o);
const opened = (openExternal) => vi.waitFor(() => expect(openExternal).toHaveBeenCalled());

describe("email code", () => {
  it("signs in and returns only the marker", async () => {
    const { auth } = service();
    expect(await auth.startEmail(" test@example.com ")).toEqual({ mode: "signIn" });
    expect(await auth.verifyEmail({ code: CODE })).toEqual({ marker: expect.stringMatching(/^[0-9a-f]{32}$/), isNewUser: false });
  });
  it("starts an account for a new address", async () => {
    const { auth } = service();
    expect(await auth.startEmail("new@example.com")).toEqual({ mode: "signUp" });
    expect((await auth.verifyEmail({ code: CODE })).marker).toBeTruthy();
  });
  it("keeps Clerk's error code, and lets the code be entered again", async () => {
    const { auth } = service();
    await auth.startEmail("test@example.com");
    await expect(auth.verifyEmail({ code: "000000" })).rejects.toMatchObject({ errors: [{ code: "form_code_incorrect" }] });
    expect((await auth.verifyEmail({ code: CODE })).marker).toBeTruthy();
  });
  it("refuses a bad address before calling anyone", async () => {
    const { auth } = service();
    await expect(auth.startEmail("nope")).rejects.toMatchObject({ errors: [{ code: "form_param_format_invalid" }] });
    expect(backend.seen).toHaveLength(0);
  });
});

describe("browser sign-in", () => {
  it.each(["existing", "transferable"])("finishes from the deep link (%s account)", async (kind) => {
    backend.state.oauth = kind;
    const { auth, openExternal } = service();
    const result = auth.startOAuth("oauth_google");
    await opened(openExternal);
    expect(auth.handleCallback(params({ rotating_token_nonce: "good-nonce" }))).toBe(true);
    expect((await result).marker).toBeTruthy();
  });
  it("ignores a callback nobody asked for", () => {
    const { auth } = service();
    expect(auth.handleCallback(params({ rotating_token_nonce: "good-nonce" }))).toBe(false);
    expect(backend.seen).toHaveLength(0);
  });
  it("fails on a forged nonce", async () => {
    const { auth, openExternal } = service();
    const result = auth.startOAuth("oauth_google");
    await opened(openExternal);
    auth.handleCallback(params({ rotating_token_nonce: "forged" }));
    await expect(result).rejects.toThrow();
    expect(backend.seen.some((r) => r.path === "/api/auth/session")).toBe(false);
  });
  it("can be cancelled, times out, and refuses unknown providers", async () => {
    const { auth, openExternal } = service();
    const first = auth.startOAuth("oauth_x");
    await opened(openExternal);
    auth.cancelOAuth();
    await expect(first).rejects.toMatchObject({ code: "cancelled" });
    await expect(auth.startOAuth("oauth_evil")).rejects.toThrow("Unknown");
    const quick = service({ schedule: (fn) => setTimeout(fn, 5) });
    await expect(quick.auth.startOAuth("oauth_google")).rejects.toMatchObject({ code: "timeout" });
  });
});

it("reads the Clerk host from a publishable key only", () => {
  expect(frontendApi(`pk_live_${Buffer.from("clerk.heyopen.ai$").toString("base64")}`)).toBe("https://clerk.heyopen.ai");
  expect(() => frontendApi("sk_live_abc")).toThrow();
  expect(() => frontendApi("")).toThrow("isn't configured");
});
