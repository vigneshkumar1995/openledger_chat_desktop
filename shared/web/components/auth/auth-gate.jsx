/**
 * AuthGate — the page is rendered only once the sign-in state is known.
 * ------------------------------------------------------------------
 * Sign-in has three states, not two (lib/auth/auth-pending.js):
 *
 *   signed in   — our token exists                  → the page
 *   signed out  — no token, nothing finishing        → the page
 *   resolving   — no token, a sign-in is finishing   → the wait screen
 *
 * and a fourth on the way out:
 *
 *   signing out — Log Out pressed in this tab        → the wait screen
 *
 * Logout clears the session before it leaves for the next page; read as
 * "signed out", the page being left re-rendered as the guest page (sign-
 * in card, "Sign in / Sign up") for the moment before the browser moved.
 * Here it is replaced by the wait screen from the press until the next
 * page loads — which renders signed out directly. The flag is the
 * logout's own (lib/auth/clerk-signout.js beginLogout/endLogout): it ends
 * when the page unloads, or with endLogout() if the logout fails, which
 * brings the page back as it was. Another tab's logout does not set it.
 *
 * Before this, "resolving" fell through to "signed out": straight after
 * a Google / X / Apple sign-in the whole page rendered signed out
 * (sign-in card, "Sign in / Sign up" in header and sidebar), then
 * rendered again signed in. Here the page simply is not rendered while
 * resolving — it mounts once, already in its final state. Nothing is
 * layered over it, nothing fades, nothing renders twice.
 *
 * ⚠️ IT WRAPS THE PAGE, NOT THE PROVIDERS. It sits inside ReownProvider
 * around `children` only, so the machinery that RESOLVES the state —
 * ClerkSessionBridge (the exchange), the login modal, UserInfoFetcher —
 * keeps running while the page waits.
 *
 * ⚠️ SERVER AND HYDRATION RENDERS USE THE SERVER'S READING. The root
 * layout passes what the request's cookies said (`serverHasSession`,
 * `serverPending`); the first client render uses the same values, so
 * the server HTML is already the wait screen and hydration agrees with
 * it. The browser's own state takes over from the next render.
 *
 * ⚠️ NEVER ON THE PAGES THAT FINISH A SIGN-IN THEMSELVES. /sso-callback
 * mounts Clerk's callback, the waitlist pair run their own exchange, and
 * /telegram/connect runs its own Clerk flow (the bridge skips all of
 * them). Gating them would stop the very thing being waited for.
 */

"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";

import { BrandWaitScreen } from "@/components/brand/brand-wait-screen";
import { useAuthPending } from "@/lib/auth/auth-pending";
import { isLoggingOut, subscribeLogout } from "@/lib/auth/clerk-signout";
import { CLERK_SSO_CALLBACK } from "@/lib/auth/clerk";
import { APP_NAME } from "@/lib/brand";
import { useIsClient } from "@/lib/use-is-client";
import { WAITLIST_CALLBACK, WAITLIST_FINISH } from "@landing/waitlist-return";

const SELF_FINISHING = new Set([CLERK_SSO_CALLBACK, WAITLIST_CALLBACK, WAITLIST_FINISH, "/telegram/connect"]);

export function AuthGate({ serverHasSession = false, serverPending = false, children }) {
  const isClient = useIsClient();
  const pathname = usePathname();
  const token = useSelector((s) => s.auth?.authToken);
  const pending = useAuthPending(serverPending);
  const signingOut = useSyncExternalStore(subscribeLogout, isLoggingOut, () => false);
  const signedIn = isClient ? Boolean(token) : serverHasSession;

  if (signingOut) return <Waiting out />;
  const resolving = pending && !signedIn && !SELF_FINISHING.has(pathname);
  if (!resolving) return children;
  return <Waiting />;
}

function Waiting({ out = false }) {
  const { t } = useTranslation("app");
  return (
    <BrandWaitScreen
      title={
        out
          ? t("auth.signingOut", "Signing you out of {{app}}…", { app: APP_NAME })
          : t("ssoCallback.signingIn", "Signing you in to {{app}}…", { app: APP_NAME })
      }
      body={t("ssoCallback.moment", "This only takes a moment.")}
    />
  );
}
