/** Desktop: Google, Apple, Discord and X sign-in in the system browser, returning by deep link. */
import { useCallback, useEffect, useRef, useState } from "react";
import { messageForStrategy } from "@/lib/auth/oauth-error";
import { finishDesktopSignIn, unwrap } from "@desktop/app/desktop-session";

export function useClerkSocial() {
  const [clerkError, setClerkError] = useState(null);
  const [starting, setStarting] = useState(false);
  const attempt = useRef(0);

  /* Leaving the page abandons the attempt, so a late return cannot sign anyone in. */
  useEffect(
    () => () => {
      attempt.current += 1;
      void window.heyopen.auth.cancelOAuth();
    },
    [],
  );

  const startClerk = useCallback(async (strategy) => {
    const mine = ++attempt.current;
    setClerkError(null);
    setStarting(true);
    try {
      const result = unwrap(await window.heyopen.auth.startOAuth(strategy));
      if (mine === attempt.current) await finishDesktopSignIn(result);
    } catch (err) {
      if (mine === attempt.current && err.code !== "cancelled") setClerkError(messageForStrategy(strategy, err));
    } finally {
      if (mine === attempt.current) setStarting(false);
    }
  }, []);

  return { startClerk, clerkError, clerkStarting: starting };
}
