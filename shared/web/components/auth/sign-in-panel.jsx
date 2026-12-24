/**
 * Sign-in panel — providers first, password behind a disclosure.
 * ------------------------------------------------------------------
 * The body of the sign-in PAGE (/login,
 * components/auth/auth-page.jsx). Until 2026-12-21 this was the sign-in
 * popup (login-modal.jsx), mounted once and opened from anywhere; the
 * user asked for a dedicated page instead, so the popup's frame — scrim,
 * close button, Escape, scroll lock, phone sheet — went and everything it
 * did moved here unchanged. openLoginModal() (lib/auth/login-modal.js)
 * now navigates to the page.
 *
 * Signing in does not navigate from here: ClerkSessionBridge turns a
 * Clerk session into our token, completeLogin() stores a password one,
 * and the PAGE watches for the session and takes the reader back to
 * where they came from. This panel only says "Signing you in…" meanwhile.
 *
 * ⚠️ EACH BUTTON STARTS ITS OWN PROVIDER. Google / Apple / X go
 * straight to that provider's OAuth popup and Email straight to the
 * email screen — see lib/auth/appkit-social.js, which owns the only
 * imports of AppKit's internals and degrades to AppKit's chooser if a
 * direct launch ever fails. (The Wallet tile was replaced by X on
 * 2026-12-12.)
 *
 * ⚠️ PASSWORD LOGIN IS HIDDEN, NOT GONE. Existing accounts still have
 * one, so the form lives behind a disclosure rather than being deleted.
 * See also LOGIN_CREDENTIALS in wallet-session-provider.jsx, which must
 * keep existing for sessions already carrying that cookie.
 */
"use client";

import { useCallback, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { Trans, useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Mail } from "lucide-react";
import { startEmail, startSocial, startWallet } from "@/lib/auth/appkit-social";
import { ProviderTiles } from "@/components/auth/provider-tiles";
import {
  canUseCustomEmail,
  finishConnection,
  requestEmailCode,
  submitOtp,
  waitForDevice,
} from "@/lib/auth/appkit-email";
import { readableAuthError } from "@/lib/auth/auth-error";
import { CLERK_ENABLED } from "@/lib/auth/clerk-config";
import {
  clerkSendEmailCode,
  clerkVerifyEmailCode,
  messageForClerkEmail,
} from "@/lib/auth/clerk-email";
import { OtpInput } from "./otp-input";
import { useIsClient } from "@/lib/use-is-client";
import { useLoginModalNotice } from "@/lib/auth/login-modal";
import { InfoNotice } from "@/components/chat/info-notice";
import { guestLoginApi } from "@/lib/auth/methods";
import { completeLogin, LOGIN_CREDENTIALS } from "@/lib/auth/session";
import { errorToLogin, setLoginRequest } from "@/lib/redux/auth-slice";
import { APP_NAME } from "@/lib/brand";
import {
  AppleMark,
  DiscordMark,
  GoogleMark,
  XMark,
} from "./provider-marks";

const INPUT_CLS =
  "w-full h-12 rounded-xl border border-line bg-canvas px-3.5 text-sm text-ink " +
  "placeholder:text-muted transition focus:border-[#F97316] focus:bg-surface focus:outline-none " +
  "focus:ring-4 focus:ring-[#F97316]/15 " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const LABEL_CLS = "block text-xs font-semibold text-ink";

/**
 * The provider tiles, in order.
 *
 * ⚠️ `social: null` WOULD BE THE WALLET BRANCH, NOT A MISSING VALUE: the
 * tile reads it as "not an OAuth provider" and calls startWallet()
 * instead of startSocial(). No tile uses it since the Wallet slot became
 * X (2026-12-12); the branch is kept for the AppKit fallback.
 */
/**
 * ⚠️ `clerk` IS WHICH PROVIDER OWNS THE METHOD, NOT A SECOND BUTTON.
 * Google, Apple, Discord and X authenticate through Clerk and are
 * exchanged for our token at /auth/oauth/exchange. `social` stays beside each one
 * as the AppKit fallback a build with no Clerk key uses — see
 * authRouteFor().
 *
 * ⚠️ A STRATEGY HERE DOES NOT MEAN THE PROVIDER IS TURNED ON. Enabling
 * a connection is a Clerk DASHBOARD action, and Clerk refuses the
 * redirect for one that is off — which this app surfaces as a readable
 * sentence rather than a dead button. Measured against the live
 * instance on 2026-11-23 (its public /v1/environment):
 *
 *     google   enabled
 *     discord  enabled
 *     apple    DISABLED
 *
 * Apple is also the one provider Clerk has no shared development
 * credentials for: it needs an Apple Developer Services ID, Team ID,
 * Key ID and signing key before the toggle does anything. Wired here so
 * it works the moment that is done, with no code change.
 *
 * 2026-12-03: Apple's credentials are being added to both instances
 * (dev and clerk.heyopen.ai) and the waitlist screens offer it too
 * (lib/auth/waitlist-start.js APPLE_STRATEGY). Nothing here changed —
 * this tile was already correct. Re-read /v1/environment before trusting
 * the table above.
 */
/*
 * 2026-12-12: the Wallet tile was replaced by X in the same slot (user
 * request). X runs Clerk's `oauth_x` (enabled on the instance, read from
 * /v1/environment that day), through the same /sso-callback → bridge
 * exchange as Google; AppKit's `x` social is the no-Clerk fallback. A
 * wallet sign-in stays reachable through AppKit's own list, not here.
 */
/*
 * 2026-12-15: the Discord tile was hidden (user request); 2026-12-17 it is
 * back between Apple and X (user request). Its Clerk connection, the
 * /sso-callback path and the disabled-provider error were never removed,
 * so restoring this row is the whole change.
 */
export const PROVIDERS = [
  { id: "google", label: "Google", Mark: GoogleMark, social: "google", clerk: "oauth_google" },
  { id: "apple", label: "Apple", Mark: AppleMark, social: "apple", clerk: "oauth_apple" },
  { id: "discord", label: "Discord", Mark: DiscordMark, social: "discord", clerk: "oauth_discord" },
  { id: "x", label: "X", Mark: XMark, social: "x", clerk: "oauth_x" },
];

/**
 * What went wrong, in the user's words rather than the provider's.
 *
 * ⚠️ MOVED TO lib/auth/auth-error.js, NOT COPIED. This was axios-only,
 * so an embedded-wallet failure fell through every branch and put
 * "Internal server error" on screen — and /mobile-email, written later,
 * repeated the same `err?.message` fallback and inherited the same
 * hole. Both now call one helper, which also covers provider errors.
 */
const messageFor = readableAuthError;

export function SignInPanel() {
  const mounted = useIsClient();
  /* Why the modal is back, when it is — a cancelled or failed provider
     sign-in (components/auth/sso-return-handler.jsx). */
  const notice = useLoginModalNotice();
  const dispatch = useDispatch();
  const { t } = useTranslation("app");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showCredentials, setShowCredentials] = useState(false);
  /**
   * The email flow's own step. "idle" is the provider row; everything
   * else replaces it, so the modal is only ever doing one thing.
   */
  const [step, setStep] = useState("idle"); // idle|sending|otp|device|verifying
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  /**
   * Which Clerk resource the pending code belongs to — a sign-in for a
   * returning reader, a sign-up for a new one (lib/auth/clerk-email.js).
   *
   * ⚠️ A REF, NOT STATE, AND IT IS SAFE HERE. Nothing renders from it,
   * so state would only add a render. The race recorded in memory — a
   * ref synced in an EFFECT being read after an await before the effect
   * ran — does not apply: this is written inside sendCode() before the
   * code even arrives in the reader's inbox, and read in verifyCode()
   * only after they have typed six digits.
   */
  const clerkMode = useRef(null);

  /**
   * Leave the password view, clearing what was typed into it.
   *
   * ⚠️ SHARED WITH finish(), DELIBERATELY. Back and a finished sign-in both have to
   * leave the form empty — two copies of that rule is how one of them
   * ends up re-opening pre-filled.
   */
  const resetCredentials = useCallback(() => {
    setUsername("");
    setPassword("");
    setShowPassword(false);
    setShowCredentials(false);
  }, []);

  /** Signed in: clear what was typed and say so until the page moves on
   *  (the page, not this panel, takes the reader back). */
  const finish = useCallback(() => {
    resetCredentials();
    setStep("done");
    setEmail("");
    setOtp("");
    setError(null);
    clerkMode.current = null;
  }, [resetCredentials]);

  /**
   * Hand off to AppKit, which renders its own modal over this page.
   *
   * ⚠️ NOTHING IS AWAITED BEFORE THE LAUNCH. A social login opens its
   * OAuth popup synchronously, on this click's user gesture; an await
   * (or anything that defers the call to a later task) gets the popup
   * blocked, which looks exactly like the provider being broken.
   */
  const handOff = useCallback(
    (launch) => {
      if (submitting) return;
      launch();
    },
    [submitting],
  );

  /**
   * Ask for a code, and route on what the provider says it wants.
   *
   * ⚠️ A THROW HERE IS USUALLY RATE LIMITING, NOT A FAULT. The provider
   * refuses a second request made too soon, so the exception IS the
   * ordinary "you just asked" case and has to read as one.
   */
  const sendCode = useCallback(
    async (address) => {
      const clean = (address || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
        setError(t("auth:email.invalidAddress", "Enter a valid email address."));
        return;
      }
      setError(null);
      setStep("sending");
      try {
        /**
         * ⚠️ BRANCHED HERE, INSIDE THE CALLBACK, AND NOT AT MODULE LOAD.
         * This is the same decision provider-tiles.jsx makes, for the
         * reason clerk-enabled.test.js records: choosing an EXPORT from
         * `process.env` when the module first ran resolved to the wrong
         * implementation in the production bundle and shipped a dead
         * button. A read inside a function the reader triggers has no
         * initialisation order to get wrong.
         *
         * ⚠️ CLERK HAS NO DEVICE-APPROVAL STEP for an email code, so
         * `step === "device"` is unreachable on this path. That branch
         * stays for AppKit, which still owns the flow when Clerk is not
         * configured and on /mobile-email.
         */
        if (CLERK_ENABLED) {
          clerkMode.current = await clerkSendEmailCode(clean);
          setOtp("");
          setStep("otp");
          return;
        }

        const action = await requestEmailCode(clean);
        if (action === "CONNECT") {
          setStep("verifying");
          await finishConnection();
          finish();
          return;
        }
        if (action === "VERIFY_DEVICE") {
          setStep("device");
          /* connectDevice() resolves when the emailed link is clicked.
             Then the provider wants asking again — which is what
             AppKit's own device view does. */
          await waitForDevice();
          const next = await requestEmailCode(clean);
          setStep(next === "CONNECT" ? "verifying" : "otp");
          if (next === "CONNECT") {
            await finishConnection();
            finish();
          }
          return;
        }
        setOtp("");
        setStep("otp");
      } catch (err) {
        console.error("[auth] email sign-in failed:", err?.message || err);
        setError(CLERK_ENABLED ? messageForClerkEmail(err) : messageFor(err));
        setStep("idle");
      }
    },
    [finish, t],
  );

  /**
   * ⚠️ TWO CALLS, AND THE SECOND ONE IS THE SIGN-IN. connectOtp only
   * verifies the code; without finishConnection() the reader sees a
   * accepted code and no session.
   */
  const verifyCode = useCallback(
    async (code) => {
      setError(null);
      setStep("verifying");
      try {
        /**
         * ⚠️ NOTHING FURTHER TO PLUMB AFTER THIS. clerkVerifyEmailCode
         * activates the Clerk session, and ClerkSessionBridge — mounted
         * app-wide by ReownProvider — is already watching for exactly
         * that: it exchanges the session token at /auth/oauth/exchange
         * and calls completeLogin(). The panel's job ends at finish(),
         * the same division of labour the AppKit path below has.
         */
        if (CLERK_ENABLED) {
          await clerkVerifyEmailCode(code, clerkMode.current);
          finish();
          return;
        }

        await submitOtp(code);
        await finishConnection();
        finish();
      } catch (err) {
        console.error("[auth] code verification failed:", err?.message || err);
        setError(CLERK_ENABLED ? messageForClerkEmail(err) : messageFor(err));
        setOtp("");
        setStep("otp");
      }
    },
    [finish],
  );

  const submit = useCallback(
    async (event) => {
      event.preventDefault();
      // Guard as well as `disabled`: Enter in a field submits the form
      // directly, without going through the button.
      if (submitting) return;

      const name = username.trim();
      if (!name || !password) {
        setError(t("login.errors.missingCredentials", "Enter your username and password."));
        return;
      }

      setSubmitting(true);
      setError(null);
      dispatch(setLoginRequest());

      try {
        const response = await guestLoginApi({ username: name, password });
        // The token comes from the response and nowhere else.
        const token = response.data?.data?.token;
        if (!token) throw new Error(t("auth:signInFailed", "Sign-in failed. Please try again."));

        // Cookie + Redux, exactly as the wallet path does it. Everything
        // after this — /users/me, adopting the guest's conversations, the
        // plan and the catalogue — is UserInfoFetcher reacting to the
        // token, so there is nothing further to do here.
        await completeLogin(token, dispatch, LOGIN_CREDENTIALS);
        finish();
      } catch (err) {
        const text = messageFor(err);
        console.error("[auth] credential login failed:", text);
        setError(text);
        dispatch(errorToLogin(text));
      } finally {
        setSubmitting(false);
      }
    },
    [finish, dispatch, password, submitting, t, username],
  );

  /* AppKit's capabilities (canUseCustomEmail) are only known in the
     browser: hold the panel's room until then rather than render a guess. */
  if (!mounted) return <div aria-busy="true" className="min-h-72" />;

  /* Anything in flight locks every control, so a second click cannot
     start a second login over the top of the first. `clerkStarting`
     joins them: the redirect is in flight and the page is about to
     leave, so a second provider must not be startable over it. */
  const busy = submitting || step === "sending" || step === "verifying" || step === "done";
  /* Falls back to AppKit's own email screen when the auth connector is
     not there to drive — today's behaviour, which works.

     ⚠️ CLERK MAKES THE QUESTION MOOT, AND MISSING THAT WOULD HAND THE
     ADDRESS TO THE WRONG PROVIDER. canUseCustomEmail() asks whether
     APPKIT's connector can take a typed address; when Clerk owns this
     flow there is no AppKit connector to ask about, so without this the
     Continue button would fall through to startEmail() and open
     AppKit's own email screen over the top of ours. */
  const customEmail = CLERK_ENABLED || canUseCustomEmail();
  /**
   * ⚠️ "verifying" BELONGS TO THIS VIEW TOO, AND LEAVING IT OUT MADE THE
   * MODAL FLASH. Submitting a code sets step to "verifying", which this
   * test used to exclude — so for the length of the request the dialog
   * fell through to the provider tiles and then came back to the code
   * screen. Measured in a browser while verifying the Clerk email flow.
   *
   * The proof it was never intended: the branch below renders a
   * "Verifying…" line guarded by `step === "verifying"`, which could
   * therefore never appear. It can now.
   *
   * ⚠️ GUARDED ON `otp`, BECAUSE "verifying" IS REACHED TWO WAYS. AppKit's
   * sendCode() also sets it when the provider answers CONNECT — with no
   * code typed and nothing to verify — and showing six empty boxes there
   * would be a dead end. That path leaves `otp` empty, so it still gets
   * the tiles exactly as it does today.
   */
  const onOtpStep =
    step === "otp" || step === "device" || (step === "verifying" && otp.length > 0);


  return (
        <div className="space-y-4">
          {/**
           * ⚠️ THREE VIEWS, ONE AT A TIME. The password form used to be
           * APPENDED below the providers rather than replacing them, so
           * choosing it left Google / Apple / Discord / Wallet, the
           * email field and Connect Wallet all still on screen and the
           * modal grew into a scroll. A secondary view that does not
           * hide the primary one is not a view.
           */}
          {step === "done" ? (
            <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("auth:landingAuth.signingIn", "Signing you in…")}
            </p>
          ) : showCredentials ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  resetCredentials();
                  setError(null);
                }}
                disabled={submitting}
                className="flex items-center gap-1.5 text-xs text-muted transition hover:text-ink disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                {t("common:actions.back", "Back")}
              </button>

              <form onSubmit={submit} className="space-y-3">
                <div className="space-y-1.5">
                  <label className={LABEL_CLS} htmlFor="login-username">
                    {t("login.username.label", "Username")}
                  </label>
                  <input
                    id="login-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={submitting}
                    autoComplete="username"
                    className={INPUT_CLS}
                    placeholder={t("login.username.placeholder", "Your username")}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className={LABEL_CLS} htmlFor="login-password">
                    {t("login.password.label", "Password")}
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting}
                      autoComplete="current-password"
                      className={`${INPUT_CLS} pr-10`}
                      placeholder={t("login.password.placeholder", "Your password")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t("login.password.hide", "Hide password") : t("login.password.show", "Show password")}
                      className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted transition hover:text-ink"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <p role="alert" className="text-xs text-danger">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {submitting ? t("login.signingIn", "Signing in…") : t("login.signIn", "Sign in")}
                </button>
              </form>
            </div>
          ) : onOtpStep ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setStep("idle");
                  setOtp("");
                  setError(null);
                }}
                className="flex items-center gap-1.5 text-xs text-muted transition hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                {t("common:actions.back", "Back")}
              </button>

              {step === "device" ? (
                /* ⚠️ NOT AN OTP, AND IT MUST NOT LOOK LIKE ONE. The
                   provider asked for DEVICE approval — a link in the
                   inbox, not a code — so six empty boxes here would be
                   a dead end the reader could never fill. */
                <div className="space-y-2 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted" aria-hidden />
                  <p className="text-sm font-medium text-ink">{t("login.device.title", "Approve this device")}</p>
                  <p className="text-xs text-muted">
                    <Trans
                      t={t}
                      i18nKey="login.device.detail"
                      defaults="We sent a link to <email>{{email}}</email>. Open it to continue — this page will carry on by itself."
                      values={{ email }}
                      components={{ email: <span className="text-ink" /> }}
                    />
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-1 text-center">
                    <p className="text-sm font-medium text-ink">{t("login.otp.title", "Enter your code")}</p>
                    <p className="text-xs text-muted">
                      <Trans
                        t={t}
                        i18nKey="login.otp.sentTo"
                        defaults="Sent to <email>{{email}}</email>"
                        values={{ email }}
                        components={{ email: <span className="text-ink" /> }}
                      />
                    </p>
                  </div>

                  <OtpInput
                    value={otp}
                    onChange={setOtp}
                    onComplete={verifyCode}
                    disabled={step === "verifying"}
                  />

                  {step === "verifying" && (
                    <p className="flex items-center justify-center gap-2 text-xs text-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      {t("login.otp.verifying", "Verifying…")}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => sendCode(email)}
                    disabled={busy}
                    className="w-full text-center text-xs text-muted underline-offset-2 transition hover:text-ink hover:underline disabled:opacity-50"
                  >
                    {t("login.otp.resend", "Send a new code")}
                  </button>
                </>
              )}

              {/* ⚠️ EITHER SOURCE, ONE SLOT. A Clerk redirect that never
                  starts fails in its own hook, not in this component's
                  `error` state; without this the tile would simply do
                  nothing and look broken. The app's own sentence, as
                  everywhere else — see lib/auth/auth-error.js. */}
              {error && (
                <p role="alert" className="text-center text-xs text-danger">
                  {error}
                </p>
              )}
            </div>
          ) : (
          <>
              {/* Info, not error: a Cancel is the reader's own choice.
                  Hidden once a fresh error has something newer to say. */}
              {notice && !error && (
                <InfoNotice size="sm" data-login-notice="true">
                  {notice}
                </InfoNotice>
              )}
              {/* ⚠️ A COMPONENT, NOT AN INLINE ROW, SO CLERK'S HOOK HAS
                  A HOME. useSignIn() throws outside <ClerkProvider> and
                  cannot be called conditionally here, so the row picks
                  its own variant — see components/auth/provider-tiles.jsx
                  for why choosing at module load failed in the bundle. */}
              <ProviderTiles
                providers={PROVIDERS}
                busy={busy}
                onError={setError}
                onAppKit={(provider) =>
                  handOff(
                    provider.social
                      ? () => startSocial(provider.social)
                      : startWallet,
                  )
                }
              />

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="text-xs text-muted">{t("auth:page.orEmail", "or continue with email")}</span>
                <span className="h-px flex-1 bg-line" />
              </div>

              {/* See the file header: this opens AppKit on click rather
                  than collecting an address it cannot forward.

                  ONE FIELD (login page redesign, 2026-12-21): the address
                  and its send button share a pill, after the home page's
                  own message box — the label floats inside, the round
                  orange button sends. Enter still sends; the error line
                  below is unchanged. */}
              <div
                className="ap-email group relative flex h-14 items-center rounded-2xl border border-line bg-canvas pl-11 pr-1.5 transition duration-200 focus-within:border-transparent focus-within:bg-surface focus-within:shadow-[0_0_0_1.5px_#F97316,0_0_0_6px_rgba(249,115,22,0.12),0_14px_32px_-14px_rgba(226,70,140,0.45)]"
                data-testid="login-email-field"
              >
                <Mail
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted transition-colors group-focus-within:text-[#F97316]"
                  aria-hidden
                />
                {/* A REAL input: what is typed here is what gets the code
                    (lib/auth/appkit-email.js). `placeholder=" "` is what
                    lets the label below know whether anything is typed. */}
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      sendCode(email);
                    }
                  }}
                  disabled={busy}
                  autoComplete="email"
                  placeholder=" "
                  className="peer h-full min-w-0 flex-1 bg-transparent pr-2 pt-4 text-[15px] text-ink outline-none focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                />
                <label
                  htmlFor="login-email"
                  className="pointer-events-none absolute left-11 top-1/2 -translate-y-1/2 text-sm text-muted transition-all duration-200 peer-focus:top-[15px] peer-focus:text-[11px] peer-focus:font-semibold peer-focus:text-[#C2560F] peer-[:not(:placeholder-shown)]:top-[15px] peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-semibold"
                >
                  {t("login.email.label", "Email address")}
                </label>
                <button
                  type="button"
                  onClick={() =>
                    customEmail ? sendCode(email) : handOff(startEmail)
                  }
                  disabled={busy}
                  aria-label={step === "sending" ? t("login.email.sending", "Sending code…") : t("common:actions.continue", "Continue")}
                  title={t("common:actions.continue", "Continue")}
                  data-testid="login-email-continue"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF9A4D] via-[#F97316] to-[#E2468C] text-white shadow-[0_8px_18px_-8px_rgba(249,115,22,0.9)] transition duration-150 hover:scale-[1.04] hover:shadow-[0_10px_22px_-8px_rgba(226,70,140,0.8)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
                >
                  {step === "sending" ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                  ) : (
                    <ArrowRight className="h-5 w-5 transition-transform group-focus-within:translate-x-0.5" aria-hidden />
                  )}
                </button>
              </div>
              {step === "sending" ? (
                <p className="sr-only" role="status">
                  {t("login.email.sending", "Sending code…")}
                </p>
              ) : null}

              {/* Kept apart from the providers above, as the brief asks:
                  a wallet is a different kind of thing from an account
                  with a provider. It is also the only button here that
                  can open exactly what it names. */}
              {/* {(
                <button
                  type="button"
                  onClick={() => handOff(startWallet)}
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-raised px-4 py-2.5 text-sm font-medium text-ink transition hover:border-line-strong hover:bg-selected disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Wallet className="h-4 w-4" aria-hidden />
                  Connect Wallet
                </button>
              )} */}
          </>
          )}

          {/* ⚠️ BOTH OF THESE SIT OUTSIDE THE BRANCH ABOVE, so each needs
              its own guard or it reappears UNDER the view it belongs to:
              the password view carries its own error line and must not
              offer a second way into itself. */}
          {!onOtpStep && !showCredentials && error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}

          {/* {!onOtpStep && !showCredentials && (
            <button
              type="button"
              onClick={() => {
                setShowCredentials(true);
                setError(null);
              }}
              className="w-full text-center text-xs text-muted underline-offset-2 transition hover:text-ink hover:underline"
            >
             
              {t("login.withPassword", "Sign in with Password")}
            </button>
          )} */}

          {/**
            * ⚠️ CLERK'S BOT CHECK NEEDS A HOME, AND WITHOUT ONE AN EMAIL
            * SIGN-UP CANNOT COMPLETE. Measured in a browser against the
            * live instance: the code was accepted
            * (attempt_verification -> 200, unverifiedFields []) and the
            * sign-up still ended as
            *
            *   status: "missing_requirements"
            *   missingFields: ["protect_check"]
            *   createdSessionId: null
            *
            * so the reader entered the right code and was told we
            * couldn't finish signing them in. `protect_check` is Clerk's
            * bot protection; clerk-js satisfies it by mounting an
            * (ordinarily invisible) widget into this element, and a
            * custom flow that never renders one has no way to produce
            * the token. It is also why a plain curl to /v1/client/
            * sign_ups answered `action_blocked`.
            *
            * ⚠️ IT SITS OUTSIDE EVERY BRANCH ABOVE, DELIBERATELY. The
            * element has to exist BEFORE signUp.create() runs and stay
            * mounted across the step changes that follow; inside a
            * branch it would unmount the moment the view changed.
            *
            * ⚠️ `id` IS THE CONTRACT — clerk-js looks for exactly
            * `#clerk-captcha`. It is empty and unstyled by design: in
            * "smart" mode nothing is drawn unless a challenge is really
            * needed, and then it needs the room to draw it.
            */}
          {/* No `empty:hidden` here: `display:none` at the moment
              clerk-js mounts its widget is exactly how an invisible
              challenge fails to run. An empty div costs no height. */}
          {CLERK_ENABLED && <div id="clerk-captcha" />}
        </div>
  );
}
