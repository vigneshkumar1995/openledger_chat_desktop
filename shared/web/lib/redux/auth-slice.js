/**
 * Auth Redux slice — session + userInfo + web3 wallet state.
 *
 * `authToken` is the session MARKER (lib/auth/cookies.js sessionMarker),
 * never the token itself, which is HttpOnly: truthy while signed in and
 * different for another account, which is all its readers use it for.
 */

import { createSlice } from "@reduxjs/toolkit";
import { purgeLegacySessionCookie, sessionMarker } from "@/lib/auth/cookies";
import { readCachedUser } from "@/lib/auth/user-cache";

if (typeof window !== "undefined") purgeLegacySessionCookie();
const authToken = typeof window !== "undefined" ? sessionMarker() : null;

/**
 * Seeded from localStorage so the account row can render a real name on
 * the FIRST paint instead of a placeholder while GET /users/me is in
 * flight. It is a display-only subset ({id, name, username}) and is
 * overwritten by the API response as soon as it arrives — never treat it
 * as authority, and never assume other /users/me fields are present.
 * Returns null unless the cache was written for this exact token.
 */
const cachedUser = readCachedUser(authToken);

/**
 * `userApiKey.apiKey` holds this non-secret MARKER, never the real gateway
 * key (which stays server-side). Like `authToken` above, readers use it only
 * to tell "signed in with a provisioned key"; it is never sent as a
 * credential — every API route derives the real key from the session.
 */
export const SESSION_KEY_MARKER = "session-managed";

const initialState = {
  loading: false,
  authToken: authToken ?? null,
  userInfo: cachedUser,
  userApiKey: null,
  web3UserInfo: null,
  error: null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setLoginRequest: (state) => {
      state.loading = true;
      state.error = null;
    },
    setUserDetails: (state, { payload }) => {
      state.loading = false;
      state.authToken = payload?.authToken ?? null;
      state.error = null;
    },
    setUserInfo: (state, { payload }) => {
      state.loading = false;
      const incoming = payload?.data ?? null;
      // MERGE the wallet address forward instead of replacing wholesale.
      // /users/me does not return one, so a plain assignment wiped the
      // address restored from cache — the row showed it on the first
      // paint and then fell back to a placeholder the moment the API
      // answered, which looked exactly like the bug being fixed.
      state.userInfo = incoming
        ? { ...incoming, address: incoming.address ?? state.userInfo?.address ?? null }
        : null;
      state.error = null;
    },
    setUserApiKey: (state, { payload }) => {
      state.userApiKey = payload ?? null;
    },
    setWeb3UserInfo: (state, { payload }) => {
      state.loading = false;
      state.web3UserInfo = payload;
      state.error = null;
    },
    errorToLogin: (state, { payload }) => {
      state.loading = false;
      state.error = payload;
    },
    userLogout: (state) => {
      state.loading = false;
      state.authToken = null;
      state.userInfo = null;
      state.userApiKey = null;
      state.web3UserInfo = null;
      state.error = null;
    },
  },
});

export const {
  setLoginRequest,
  setUserDetails,
  setUserInfo,
  setUserApiKey,
  setWeb3UserInfo,
  errorToLogin,
  userLogout,
} = authSlice.actions;

export default authSlice.reducer;
