/** Sign in / create an account: the shared panel in a desktop layout. */
import { useEffect } from "react";
import { useSelector } from "react-redux";
import { Trans, useTranslation } from "react-i18next";
import Link from "next/link";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { BrandMark } from "@/components/brand-mark";
import { AFTER_SIGN_IN } from "@/lib/auth/after-sign-in";
import { authHref, returnTarget } from "@/lib/auth/auth-page";
import { setAuthPageMounted } from "@/lib/auth/login-modal";
import { APP_LOGO_SRC, APP_NAME } from "@/lib/brand";
import { navigate } from "../next/location-store";

export default function SignInScreen({ from: rawFrom, mode }) {
  const { t } = useTranslation(["auth", "app"]);
  const signup = mode === "signup";
  const from = returnTarget(rawFrom);
  const signedIn = Boolean(useSelector((s) => s.auth?.authToken));

  useEffect(() => {
    setAuthPageMounted(true);
    return () => setAuthPageMounted(false);
  }, []);
  useEffect(() => {
    if (signedIn) navigate(from || AFTER_SIGN_IN, { replace: true });
  }, [signedIn, from]);

  return (
    <div className="flex h-full flex-1 bg-canvas" data-testid="sign-in">
      <section className="flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto px-8 py-10">
        <div className="w-full max-w-sm">
          <BrandMark src={APP_LOGO_SRC} className="mb-8 h-8 w-[124px] text-ink" />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {signup ? t("auth:page.signupTitle", "Create your {{app}} account", { app: APP_NAME }) : t("app:login.title", "Sign in to your {{app}} account", { app: APP_NAME })}
          </h1>
          <p className="mb-6 mt-2 text-sm text-muted">
            {signup ? t("auth:page.haveAccount", "Already have an account?") : t("auth:page.noAccount", "New to {{app}}?", { app: APP_NAME })}{" "}
            <Link href={authHref(from, { signup: !signup })} replace className="font-semibold text-ink underline underline-offset-4">
              {signup ? t("auth:page.toLogin", "Log in") : t("auth:page.toSignup", "Create an account")}
            </Link>
          </p>
          <SignInPanel />
          <p className="mt-6 text-xs leading-relaxed text-muted">
            <Trans
              t={t}
              i18nKey="auth:page.terms"
              defaults="By continuing, you agree to our <terms>Terms of Service</terms> and <privacy>Privacy Policy</privacy>."
              components={{ terms: <a className="underline" href="/terms" />, privacy: <a className="underline" href="/privacy-policy" /> }}
            />
          </p>
          <button type="button" className="mt-6 text-sm text-muted underline-offset-4 hover:text-ink hover:underline" onClick={() => navigate("/chat", { replace: true })}>
            {t("common:actions.back", "Back")}
          </button>
        </div>
      </section>
      {/* The picture fades to white at its edges, so its panel is light in both themes. */}
      <aside className="hidden w-[42%] items-center justify-center bg-[#fff6ee] lg:flex" aria-hidden="true">
        <img src="/auth/heyopen-hello.webp" alt="" className="max-h-[70%] max-w-[80%] object-contain" />
      </aside>
    </div>
  );
}
