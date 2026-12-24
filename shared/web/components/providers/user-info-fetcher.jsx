/**
 * When authToken is set (cookie hydrate or post-SIWE):
 *   1. GET /users/me → Redux userInfo
 *   2. GET /proxyllm/keys/fetch → Redux userApiKey  (studio pattern)
 *   3. GET /subscriptions/me     → plan store (billing + model access)
 */

"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import { getUserInfo, getUserKey } from "@/lib/auth/methods";
import { setUserInfo, setUserApiKey, setUserDetails, userLogout, SESSION_KEY_MARKER } from "@/lib/redux/auth-slice";
import { writeCachedUser, clearCachedUser } from "@/lib/auth/user-cache";
import { subscribeAuth } from "@/lib/auth/auth-sync";
import { sessionMarker } from "@/lib/auth/cookies";
import { useAppKitAccount } from "@reown/appkit/react";
import { loadSubscription, planStore } from "@/lib/chat/plan-store";
import { modelStore } from "@/lib/chat/model-store";
import { loadUsage, refreshUsage } from "@/lib/billing/usage-store";
import { consumeTopUpReturn } from "@/lib/billing/top-up";
import { getGuestId } from "@/lib/chat/store";
import { recentModelsStore } from "@/lib/chat/recent-models-store";
import { rekeyScope } from "@/lib/chat/conversation-store-idb";
import { clearHistoryCache } from "@/lib/chat/history-cache";
import { fetchGuestSession } from "@/lib/guest/session";
import { loadCatalog } from "@/lib/chat/model-store";
import { isAgenticRoute } from "@/lib/agentic-v2/sidebar-search";
import { adoptGuestDeviceThreads } from "@/lib/agentic-v2/thread-repository";
import nodeServerAxios from "@/lib/auth/node-server-axios";
import { isSelfReferral, markReferralApplied, referralCodesToApply } from "@/lib/auth/referral";
import { showAppToast } from "@/components/ui/app-toast";
import { tx } from "@/lib/i18n/translate";

/**
 * The reader tried their own referral code (backend error_code 2001).
 * Our words, never the backend's message.
 */
function notifySelfReferral() {
  showAppToast({
    tone: "warning",
    title: tx("app:referral.self.title", "Oops! You can’t use your own referral code."),
    body: tx("app:referral.self.body", "Share your link with friends to earn rewards!"),
  });
}
import { recoverAccountDeleteIfPending } from "@/lib/auth/pending-account-delete";
import { hasHandoffSession } from "@/lib/auth/session-handoff";

/**
 * Move a guest's on-device conversations into their account scope, once
 * per session. Runs the first time /users/me resolves a user id after
 * sign-in; a no-op on later loads (the guest scope is already empty).
 */
let rekeyedFor = null;

/**
 * /users/me attempts and the wait before each retry.
 *
 * ⚠️ ONE FAILED READ USED TO STRAND THE WHOLE SESSION. Nothing else asks
 * for the profile again, so without a user id the on-device history
 * scope never resolved and new chats weren't saved until a reload.
 * A few short retries cover a cold backend or a dropped connection.
 */
const USER_INFO_RETRY_DELAYS_MS = [1000, 3000];

/** An answer about the session itself — retrying cannot change it. */
function isAuthRejection(err) {
  const status = err?.response?.status;
  return status === 401 || status === 403 || status === 423;
}

async function fetchUserInfoWithRetry(isCancelled) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await getUserInfo();
    } catch (err) {
      const delay = USER_INFO_RETRY_DELAYS_MS[attempt];
      if (delay == null || isAuthRejection(err) || isCancelled()) throw err;
      await new Promise((r) => setTimeout(r, delay));
      if (isCancelled()) throw err;
    }
  }
}
async function adoptGuestHistory(userId) {
  if (userId == null || rekeyedFor === userId) return;
  rekeyedFor = userId;
  try {
    await rekeyScope("g_" + getGuestId(), "u_" + userId);
    clearHistoryCache();
  } catch (err) {
    console.error("[history] adopt guest history failed:", err);
  }
  // Agentic Chat's on-device chats too; a failure leaves the guest store whole for the next load.
  try {
    await adoptGuestDeviceThreads(userId, { guestId: getGuestId() });
  } catch (err) {
    console.error("[history] adopt guest Agentic chats failed:", err);
  }
}

export function UserInfoFetcher() {
  const dispatch = useDispatch();
  const authToken = useSelector((state) => state.auth.authToken);
  // Only for namespacing the recents list below — the profile itself is
  // dispatched from this component, so this reads back what it wrote.
  const userInfo = useSelector((state) => state.auth.userInfo);
  const { address } = useAppKitAccount();
  /**
   * ⚠️ READ THROUGH A REF in the /users/me effect, not a dependency. The
   * wallet reconnects after the first render on every wallet page load,
   * and as a dependency that re-ran /users/me, the key fetch, the model
   * catalogue and the referral POST a second time.
   */
  const addressRef = useRef(address);
  useEffect(() => {
    addressRef.current = address;
  }, [address]);

  /**
   * The model catalogue is rendered into the page by the server
   * (app/layout.js → CatalogBridge); loadCatalog() only re-renders it when
   * the session changed under it (sign-in / sign-out without a reload).
   * That re-render is deferred on the Agentic Chat routes, where nothing
   * reads the model list, and made the moment the reader leaves for a
   * surface that does (/chat, /council …).
   */
  const pathname = usePathname();
  const onAgentic = isAgenticRoute(pathname);
  const onAgenticRef = useRef(onAgentic);
  const pendingCatalog = useRef(false);
  useEffect(() => {
    onAgenticRef.current = onAgentic;
    if (onAgentic || !pendingCatalog.current) return;
    pendingCatalog.current = false;
    loadCatalog();
  }, [onAgentic]);
  const requestCatalog = useCallback(() => {
    if (onAgenticRef.current) {
      pendingCatalog.current = true;
      return;
    }
    pendingCatalog.current = false;
    loadCatalog();
  }, []);

  /**
   * Follow a sign-in or sign-out that happened in another tab.
   *
   * ⚠️ THE COOKIE IS RE-READ, NOT THE MESSAGE TRUSTED. Every tab
   * shares the cookie jar, so it is the only thing that can be right;
   * the message merely says "look again". A login that has already been
   * replaced by a logout therefore cannot resurrect a dead session, and
   * duplicate or late messages are harmless.
   *
   * ⚠️ DISPATCH IS ALL IT DOES. Everything that follows a token —
   * /users/me, adopting the guest's conversations, the plan, usage and
   * the model catalogue — already hangs off `authToken` in the effects
   * below, and the sign-out path already has its own teardown. Doing
   * more here would be a second implementation of both.
   */
  useEffect(() =>
    subscribeAuth((kind) => {
      const token = sessionMarker() || null;
      if (kind === "login") {
        if (token) dispatch(setUserDetails({ authToken: token }));
        return;
      }
      // Logout. A cookie still present means another tab signed in again
      // between the two messages; the newer truth wins.
      if (token) {
        dispatch(setUserDetails({ authToken: token }));
        return;
      }
      dispatch(userLogout());
      clearCachedUser();
      // The sidebar reads history from a module-level cache, not a live
      // query — without this the previous account's chats stay listed.
      clearHistoryCache();
    }),
  [dispatch]);

  /**
   * Cache the WALLET ADDRESS, not just the /users/me fields.
   *
   * A wallet-only account has no username and no name, so the account
   * row renders shortAddress(address) — and that address comes from the
   * wallet on a different clock from the API. Without this the cache
   * held nothing identifying for such an account and the row sat on its
   * placeholder until wagmi reconnected on every refresh.
   *
   * Taken from useAppKitAccount rather than the API response so it does
   * not depend on what /users/me calls its address field.
   */
  useEffect(() => {
    if (!authToken || !address) return;
    writeCachedUser(authToken, { address });
  }, [authToken, address]);

  /**
   * Point the recently-used-models list at this reader.
   *
   * ⚠️ HERE, NOT IN THE PICKER. Favourites can only change from the
   * picker, so that component owns their namespace. A model becomes
   * "recently used" from the SEND path, which happens whether or not
   * the picker was ever opened — set there, a signed-in reader's first
   * sends would be filed under "guest". This provider is mounted app
   * wide and already has the user, so it is the honest place for it.
   */
  useEffect(() => {
    const key = userInfo?.id || userInfo?.username || getGuestId();
    recentModelsStore.setUser(key);
    /* The last model this account chose, restored here for the same
       reason the recents namespace is set here: this provider is the
       one place that knows WHO is signed in, app-wide. */
    modelStore.setUser(key);
  }, [userInfo?.id, userInfo?.username]);

  // Signed out resolves without a request, so this runs for both states.
  useEffect(() => {
    /**
     * The model store gates access on sign-in BEFORE the plan (a guest
     * has no subscription, so their plan is a fallback that would
     * otherwise unlock the whole Pro tier). It is told here rather than
     * from the picker because the picker is not always mounted, while
     * the transport reads this store at send time from outside React.
     */
    modelStore.setSignedIn(Boolean(authToken));
    loadSubscription(authToken);
    // Feeds the sidebar's "Plan | budget left" line. One fetch per
    // session rather than one per navigation — see usage-store.
    loadUsage(authToken);
  }, [authToken]);

  /**
   * Guests get a per-IP LiteLLM key from studio (model-scoped), not a
   * shared GATEWAY_API_KEY. Cleared on sign-in so the user key wins.
   */
  useEffect(() => {
    if (authToken) return;

    let cancelled = false;
    (async () => {
      const session = await fetchGuestSession();
      if (cancelled || !session?.ready) return;
      /* F2: the guest key stays server-side too — store only the readiness
         marker. The chat/agentic routes resolve the per-IP guest key
         themselves (resolveGuestApiKey / studio.guestApiKey). */
      dispatch(setUserApiKey({ apiKey: SESSION_KEY_MARKER, guest: true }));
      /**
       * ⚠️ THE GUEST KEY NEVER SCOPES THE CATALOGUE. The gateway answers a
       * guest key with the one model that key may CALL, so a visitor could
       * not browse anything; the server renders the keyless (full) list
       * for anyone without a session (lib/ai/catalog-for-request.js). The
       * allowlist that gates access arrives from this same guest-session
       * response, through setGuestModelAllowlist in lib/guest/session.js.
       */
      requestCatalog();
      // Allowlist landed after setSignedIn(false) — force a rebuild.
      modelStore.refreshAccess();
    })();

    return () => {
      cancelled = true;
    };
  }, [authToken, dispatch, requestCatalog]);

  /**
   * Catch up on a purchase that completed while this tab was away.
   *
   * ⚠️ ONE READ IS NOT ENOUGH, AND THAT IS THE WHOLE POINT. Stripe
   * sends the reader back the moment the card clears; the credits are
   * granted by a webhook that arrives after that. The load they return
   * on therefore asks too early, gets the old figure and keeps it —
   * which is what "the balance stays at 0 after buying" looks like.
   * These few re-reads cover the gap and then stop; the note they are
   * driven by is cleared when read, so an ordinary reload polls nothing.
   *
   * ⚠️ HERE, NOT IN THE BILLING SCREEN. The reader comes back to
   * whatever page the success URL points at, and the sidebar's own
   * credits line is just as wrong until this runs.
   */
  useEffect(() => {
    if (!authToken) return undefined;
    if (!consumeTopUpReturn()) return undefined;
    const timers = [0, 1500, 4000, 9000].map((delay) =>
      setTimeout(() => refreshUsage({ force: true }), delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [authToken]);

  /**
   * Re-read the budget when the tab comes back to the foreground.
   *
   * Spend can move while the tab is hidden — another device, another
   * window, or a job that finished after the user looked away. This is
   * also the only refresh that reaches pages with no chat runtime, such
   * as Feed or Settings. The store throttles, so a user flicking between
   * tabs costs at most one GET per 15s.
   */
  useEffect(() => {
    if (!authToken) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshUsage();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [authToken]);

  /**
   * An upgrade or cancellation changes the budget outright, not just the
   * amount spent against it — so this one skips the throttle. Keyed on
   * the values that actually imply a new budget; the plan store emits on
   * every state change, including its own loading flips.
   */
  useEffect(() => {
    if (!authToken) return;
    let previous = null;
    return planStore.subscribe(() => {
      const sub = planStore.getSubscription();
      const key = planStore.getStatus() === "ready" ? `${planStore.get()}:${sub?.status ?? ""}` : null;
      if (key === null || key === previous) return;
      const first = previous === null;
      previous = key;
      // The initial load already has a usage fetch of its own.
      if (!first) refreshUsage({ force: true });
    });
  }, [authToken]);

  useEffect(() => {
    if (!authToken) return;

    let cancelled = false;

    (async () => {
      try {
        const response = await fetchUserInfoWithRetry(() => cancelled);
        const data = response?.data?.data ?? response?.data;
        if (!cancelled && data) {
          dispatch(setUserInfo({ data }));
          // Cached here rather than in the reducer so reducers stay pure.
          // Keyed to the token, so a different account cannot read it.
          writeCachedUser(authToken, data);
          // The guest's chats follow them into their account.
          adoptGuestHistory(data.id);

          // Login resumes a soft-deleted account — clear local pending flag
          // (do not re-POST delete-request; that signed users out again).
          if (!cancelled) {
            await recoverAccountDeleteIfPending({
              address: addressRef.current || data.address,
              userId: data.id ?? data.user_id,
              token: authToken,
              resumeSession: hasHandoffSession(),
            });
          }
        }
      } catch (err) {
        if (cancelled) return;
        console.error("[auth] Failed to fetch /users/me:", err);
        // Soft-delete grace: keep handoff signed-in; clear local pending.
        if (hasHandoffSession()) {
          await recoverAccountDeleteIfPending({ resumeSession: true });
        }
      }

      // A newer session (sign-out, or another account) owns what follows;
      // running on would POST the referral twice.
      if (cancelled) return;

      /* The codes the login just delivered (lib/auth/referral.js keeps
         them as "apply pending"), or one saved while already signed in. */
      const toApply = referralCodesToApply();
      const storedReferralCode = toApply.referral_code;
      const storedAffiliateCode = toApply.affiliate_referral_code;
      if (storedReferralCode || storedAffiliateCode) {
        try {
          const res = await nodeServerAxios.post("/users/referral", {
            ...(storedReferralCode ? { code: storedReferralCode } : {}),
            ...(storedAffiliateCode ? { affiliate_referral_code: storedAffiliateCode } : {}),
          });
          markReferralApplied(toApply);
          /* A 200 can still carry { success: false, error_code: 2001 }. */
          if (isSelfReferral(res?.data)) notifySelfReferral();
        } catch (err) {
          const status = err?.response?.status;
          /**
           * ⚠️ 2001 IS SETTLED, WHATEVER THE STATUS. Its HTTP status is
           * unspecified; anything outside 400/409 used to fall through to
           * "retry on the next load", which for a self-referral means
           * failing — and warning — on every page load forever. The
           * code is dropped, the reader told once, and sign-in is not
           * touched: this runs after the session already exists.
           */
          if (isSelfReferral(err)) {
            markReferralApplied(toApply);
            notifySelfReferral();
          } else if (status === 400 || status === 409) markReferralApplied(toApply);
          else console.error("[auth] Failed to apply referral code:", err);
        }
      }

      try {
        const keyRes = await getUserKey();
        if (!cancelled && keyRes?.data) {
          /* F1: the gateway key stays server-side. The browser keeps only a
             non-secret readiness marker so session-gated UI still works; every
             API route derives the real key from the session itself
             (lib/auth/verify-session, lib/auth/verified-key). */
          dispatch(setUserApiKey({ apiKey: SESSION_KEY_MARKER, guest: false }));
          /**
           * ⚠️ THE CATALOGUE IS KEYED BY CREDENTIAL, AND NOTHING ELSE
           * LOADS IT FOR A SIGNED-IN USER. The guest branch below already
           * does this; here only the key was dispatched, so `liveModels`
           * stayed on the bundled STATIC_MODELS until the CHAT model
           * picker mounted and loaded it itself.
           *
           * Any surface that is not /chat therefore opened with no
           * models. Measured on /council: landing there directly gave an
           * empty picker and "Pick at least 2 models" on send, while
           * visiting /chat first and navigating across worked — because
           * the chat picker had loaded the catalogue on the way past.
           *
           * The provider that owns credential -> catalogue sequencing is
           * the right place for it, so every surface gets it rather than
           * each one remembering to ask.
           */
          requestCatalog();
        }
      } catch (err) {
        console.error("[auth] Failed to fetch /proxyllm/keys/fetch:", err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authToken, dispatch, requestCatalog]);

  return null;
}
