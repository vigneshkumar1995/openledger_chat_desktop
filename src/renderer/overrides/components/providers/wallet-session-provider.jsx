/** Desktop session owner: same context as the web provider, without the wallet half. */
import { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import { useDispatch } from "react-redux";
import { navigate } from "@desktop/next/location-store";
import { userLogout } from "@/lib/redux/auth-slice";
import { clearLocalSession } from "@/lib/auth/local-session";
import { beginLogout, clerkSignOutIfAny, endLogout, registerClerkSignOut } from "@/lib/auth/clerk-signout";
import { clearPendingVideosOnSignOut } from "@/lib/chat/pending-videos";

const WalletSessionContext = createContext({ performLogout: async () => {}, isAuthenticating: false });

export function WalletSessionProvider({ children }) {
  const dispatch = useDispatch();
  useEffect(() => {
    registerClerkSignOut(() => window.heyopen.auth.signOut());
    return () => registerClerkSignOut(null);
  }, []);

  const performLogout = useCallback(
    async (opts) => {
      if (!beginLogout()) return;
      try {
        await clerkSignOutIfAny();
        clearPendingVideosOnSignOut();
        const cleared = clearLocalSession();
        dispatch(userLogout());
        await cleared;
      } finally {
        endLogout();
      }
      const to = opts?.redirectTo;
      navigate(typeof to === "string" && /^\/(?!\/)/.test(to) ? to : "/chat", { replace: true });
    },
    [dispatch],
  );

  const value = useMemo(() => ({ performLogout, isAuthenticating: false }), [performLogout]);
  return <WalletSessionContext.Provider value={value}>{children}</WalletSessionContext.Provider>;
}
export const useWalletSession = () => useContext(WalletSessionContext);
