/**
 * Axios client for OpenLedger base API (auth, /users/me). Signed-in
 * /users/me goes through /api/upstream/base, which adds the raw token
 * (no "Bearer ") server-side; sign-in calls go direct.
 */

import axios from "axios";
import { withReaderLanguage } from "@/lib/i18n/translate";
import { routeThroughSession } from "./upstream-client";
import { forceLogout } from "./local-session";
import { isHandoffResumeWindow } from "./session-handoff";
import { clearPendingAccountDeleteOnResume } from "./pending-account-delete";

const baseAxios = axios.create({
  baseURL: process.env.NEXT_PUBLIC_BASE_SERVER_URL,
});

baseAxios.interceptors.request.use(
  (config) => {
    return withReaderLanguage(routeThroughSession("base", config));
  },
  (error) => Promise.reject(error),
);

baseAxios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 423) {
      /**
       * Soft-deleted / locked. A mobile handoff must stay signed in —
       * wiping here flashes Connected → Connect Wallet on /subscription
       * after the user already signed in again on the app (resume).
       *
       * ⚠️ FOR THE RESUME WINDOW ONLY. This asked hasHandoffSession(),
       * which stays true until the tab closes — so one handoff disarmed
       * 423 for the whole session and a genuinely locked account was
       * never signed out, it just failed every request in silence.
       * isHandoffResumeWindow() covers the redirect and the calls that
       * follow it, and nothing after that.
       */
      if (typeof window !== "undefined" && isHandoffResumeWindow()) {
        clearPendingAccountDeleteOnResume();
        return Promise.reject(error);
      }
      /**
       * ⚠️ THE FULL LOGOUT, NOT JUST THE TOKEN COOKIE. Clearing only the
       * token left Clerk's session, the login method, the cached profile
       * and the persisted wallet behind, and ClerkSessionBridge then
       * exchanged straight back in to the locked account. forceLogout
       * runs the same teardown as performLogout (Clerk first), tells the
       * other tabs, and lands on "/chat" like every other logout. Not
       * awaited: the request still rejects now; the page leaves after.
       */
      void forceLogout("/chat");
    }
    return Promise.reject(error);
  },
);

export default baseAxios;
