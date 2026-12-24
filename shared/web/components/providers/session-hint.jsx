/**
 * Whether a session cookie existed when the SERVER rendered this page.
 * ------------------------------------------------------------------
 * Redux seeds `authToken` from the cookie at module init, so the client
 * knows instantly — but the server does not, and rendered the signed-out
 * account row into the HTML. The first paint therefore said "Connect
 * Wallet" to an already-authenticated user, which is why the sidebar
 * appeared to flip after a refresh.
 *
 * The root layout is a server component, so it can read the cookie and
 * pass the answer down. Now server and first client render agree, which
 * is precisely what the `useIsClient()` guards around this component
 * were working around.
 *
 * ⚠️ A BOOLEAN, NEVER THE TOKEN. This value is serialised into the HTML
 * payload; the token itself must stay in the httpOnly-ish cookie and out
 * of the document.
 *
 * It is a HINT, not authority: it says a cookie was present, not that
 * the session is valid. Use it to avoid rendering the WRONG state during
 * startup, never to grant access — the real check is verifySession /
 * GET /users/me, and an invalid token still resolves to signed-out.
 */

"use client";

import { createContext, useContext } from "react";

const SessionHintContext = createContext(false);

export function SessionHintProvider({ hasSession, children }) {
  return (
    <SessionHintContext.Provider value={Boolean(hasSession)}>
      {children}
    </SessionHintContext.Provider>
  );
}

/** True when the request carried a session cookie. */
export function useSessionHint() {
  return useContext(SessionHintContext);
}
