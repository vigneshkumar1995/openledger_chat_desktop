"use client";

/**
 * /cancellation-survey: cancel a subscription, with a few questions first (user, 2026-12-22).
 * ------------------------------------------------------------------
 * Settings → Billing → "Continue to cancel" sends a reader here
 * (components/modals/billing-tab.jsx); nothing is cancelled yet. The
 * flow:
 *
 *   1. Signed in only. The route redirects a signed-out visit to /login on
 *      the server (app/cancellation-survey/page.js); here, a token that is
 *      gone in the browser (expired, signed out in another tab) goes to
 *      /login too, coming back to this page.
 *   2. Is there anything to cancel? GET /subscriptions/me, read fresh on
 *      every open (lib/billing/cancel-survey.js cancelEligibility, the same
 *      checks as the Settings button). The page can be opened without that
 *      button (a refresh after a cancel, Back, a bookmark, a second tab):
 *        already cancelled      → the "cancelled" screen with its date, no survey
 *        Free / crypto / inactive → a full load of /chat (nothing to cancel)
 *      Checked once, on open: after a cancel made here, the page stays on
 *      its "cancelled" screen.
 *   3. The questions: GET /subscriptions/cancel-survey, the API only. A
 *      failed load shows an error with "Try again".
 *   4. The last button ("Cancel subscription"): POST /subscriptions/cancel,
 *      then POST /subscriptions/cancel-survey with the answers
 *      (lib/billing/cancel-survey.js cancelWithSurvey). A failed cancel
 *      shows its error above the button, keeps the answers and sends
 *      nothing. A cancel that worked shows "cancelled", even if the
 *      answers could not be sent.
 *   5. Leaving before the end (closing the tab, going back) cancels
 *      nothing and sends nothing.
 *
 * Every question is required: the page clears the API's `optional`, and
 * the survey has no Skip (user, 2026-12-22).
 *
 *   questions + calls  lib/billing/cancel-survey.js
 *   rules              lib/survey/engine.js
 *   screens            components/survey
 *
 * Answers live in this page's state only (no sessionStorage, user
 * 2026-12-23): a reload starts again at the first question.
 *
 * LOADING: a skeleton (components/survey/survey-skeleton.jsx) while the
 * sign-in is checked and while the questions load. The questions are
 * shown as the API sends them (it gets Accept-Language).
 *
 * Text: the "account" namespace, cancelSurvey.*.
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { CARD, PAGE, WRAP } from "@/components/marketing/lp-kit";
import { fontVariables } from "@/components/landing/fonts";
import { SurveyFlow } from "@/components/survey/survey-flow";
import { SurveyThanks } from "@/components/survey/survey-thanks";
import { SurveySkeleton } from "@/components/survey/survey-skeleton";
import { useAuthPending } from "@/lib/auth/auth-pending";
import { useIsClient } from "@/lib/use-is-client";
import { herePath, openLoginModal } from "@/lib/auth/login-modal";
import { cancelEligibility, cancelWithSurvey, getCancelSurvey } from "@/lib/billing/cancel-survey";
import { getSubscription } from "@/lib/billing/subscription";
import { formatBillingDate } from "@/lib/billing/format";
import { PLANS } from "@/lib/billing/plans";
import { APP_LOGO_LIGHT, APP_NAME } from "@/lib/brand";
import { buildSubmitBody } from "@/lib/survey/engine";

/* "Back to heyOpen" after the cancel. */
const AFTER_SURVEY_HREF = "/chat";

/** "PRO" / "PRO+" / "ENTERPRISE" → "Pro" / "Pro+" / "Max"; null when unknown. */
export function planLabelForTier(tier) {
  if (typeof tier !== "string" || !tier) return null;
  const plan = PLANS.find((p) => p.tier && p.tier.toUpperCase() === tier.toUpperCase());
  return plan ? plan.name : null;
}

/** "2027-12-19" → "19 December 2027" in the reader's language. Noon, so no time zone moves the day. */
function formatDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day || "") ? formatBillingDate(`${day}T12:00:00`) : null;
}

export function CancellationSurveyPage({ plan = null, accessUntil = null }) {
  const { t, i18n } = useTranslation("account");
  const isClient = useIsClient();
  const authToken = useSelector((s) => s.auth?.authToken);
  const signInFinishing = useAuthPending();
  /* The sign-in check: not on the server, and not while a sign-in is finishing. */
  const checkingSignIn = !isClient || (signInFinishing && !authToken);
  const signedOut = !checkingSignIn && !authToken;

  const [phase, setPhase] = useState("loading"); // loading | loadError | survey | sending | done | already
  const [current, setCurrent] = useState(null); // the subscription, from GET /subscriptions/me
  const [survey, setSurvey] = useState(null);
  const [state, setState] = useState({ answers: {}, currentId: null });
  const [cancelError, setCancelError] = useState(null);
  const [cancelledUntil, setCancelledUntil] = useState(null); // periodEnd from the cancel's answer
  const [attempt, setAttempt] = useState(0); // "Try again" after a failed load

  const language = i18n?.resolvedLanguage || i18n?.language || "en";
  /* The subscription's own plan and date first; the query only fills a gap. */
  const planLabel = planLabelForTier(current?.tier) || planLabelForTier(plan);
  const periodEnd = cancelledUntil || current?.periodEnd;
  const accessDate = periodEnd ? formatBillingDate(periodEnd) : formatDay(accessUntil);

  /* Signed out in the browser (the server let the page through on a cookie
     whose token is gone): to /login, back here afterwards. */
  useEffect(() => {
    if (signedOut) openLoginModal({ returnTo: herePath() });
  }, [signedOut]);

  /* Signed in: check the subscription, then load the questions from the API. */
  useEffect(() => {
    if (checkingSignIn || signedOut) return undefined;
    let alive = true;
    setPhase("loading");
    (async () => {
      const subscription = await getSubscription();
      if (!alive) return null;
      setCurrent(subscription);
      const eligibility = cancelEligibility(subscription);
      if (eligibility === "cancelled") {
        setPhase("already");
        return null;
      }
      if (eligibility === "none") {
        // Nothing to cancel: on to the chat, fully loaded, and not kept in history.
        window.location.replace(AFTER_SURVEY_HREF);
        return null;
      }
      return getCancelSurvey();
    })()
      .then((fromApi) => {
        if (!alive || !fromApi) return;
        /* Every question is required (user, 2026-12-22), whatever the API
           says: the backend still marks the two comment boxes optional. */
        const loaded = { ...fromApi, questions: fromApi.questions.map((q) => ({ ...q, optional: false })) };
        setSurvey(loaded);
        setState({ answers: {}, currentId: loaded.start });
        setPhase("survey");
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.response?.status === 401) openLoginModal({ returnTo: herePath() });
        else setPhase("loadError");
      });
    return () => {
      alive = false;
    };
  }, [checkingSignIn, signedOut, attempt]);

  const onChange = (next) => {
    setState(next);
    setCancelError(null);
  };

  /* The last button: cancel, then send the answers. */
  const onFinish = useCallback(
    async (answers) => {
      setPhase("sending");
      setCancelError(null);
      const body = buildSubmitBody({ survey, answers, plan, language, completed: true });
      try {
        const { subscription } = await cancelWithSurvey(body);
        if (subscription?.periodEnd) setCancelledUntil(subscription.periodEnd);
        setPhase("done");
      } catch (err) {
        if (err?.response?.status === 401) {
          // The session ended: sign in, then answer again (nothing was cancelled or sent).
          openLoginModal({ returnTo: herePath() });
          setPhase("survey");
          return;
        }
        const apiMessage = err?.response?.data?.message;
        setCancelError(
          typeof apiMessage === "string" && apiMessage
            ? apiMessage
            : t("cancelSurvey.cancelError", "Couldn’t cancel your subscription. Try again."),
        );
        setPhase("survey");
      }
    },
    [survey, plan, language, t],
  );

  const labels = {
    step: (index, total) => t("cancelSurvey.step", "Step {{index}} of {{total}}", { index, total }),
    back: t("cancelSurvey.back", "Back"),
    next: t("cancelSurvey.next", "Continue"),
    finish: t("cancelSurvey.finish", "Cancel subscription"),
    sending: t("cancelSurvey.sending", "Cancelling…"),
    chooseAll: t("cancelSurvey.chooseAll", "Choose all that apply."),
    chooseUpTo: (max) => t("cancelSurvey.chooseUpTo", "Choose up to {{max}}.", { max }),
    otherPlaceholder: t("cancelSurvey.otherPlaceholder", "Tell us more"),
    counter: (count, max) => t("cancelSurvey.counter", "{{count}} / {{max}}", { count, max }),
    tooLong: (max) => t("cancelSurvey.tooLong", "Keep it under {{max}} characters.", { max }),
  };

  const done = phase === "done";
  const loading = checkingSignIn || signedOut || phase === "loading";
  const already = phase === "already";

  return (
    <main id="main" className={`${PAGE} ${fontVariables} [color-scheme:light] min-h-dvh shrink-0`}>
      {/* A page on its own: no header or footer. Top-aligned, not centred: a
          centred page moved its heading every time a step changed the card's height.
          shrink-0: <body> is a fixed-height flex column here, so without it the
          page shrank to the screen and the dark app background showed below. */}
      <div className={`${WRAP} flex min-h-dvh flex-col items-center pt-[clamp(32px,9vh,96px)] pb-[clamp(32px,8vh,80px)]`}>
        <div className="w-full max-w-[840px]">
          {/* The wordmark, on every state (loading, survey, cancelled). The
              black one always: this page is light even in the app's dark
              theme, where BrandLogo would switch to the white wordmark. */}
          <img
            src={APP_LOGO_LIGHT}
            alt={APP_NAME}
            width={136}
            height={34}
            className="mx-auto mb-[clamp(16px,3vh,28px)] block h-[34px] w-[136px] select-none object-contain"
          />
          {loading ? (
            <SurveySkeleton label={t("cancelSurvey.loading", "Loading…")} />
          ) : (
            <>
              {!done && !already && (
                /* Nothing is cancelled yet: say what the last button does. */
                <header className="px-1 text-center">
                  <h1 className="font-(family-name:--lp-font-tight) text-[clamp(24px,2.8vw,30px)] font-normal leading-[1.15] tracking-[-0.03em] text-[#0B0B0C] [text-wrap:balance]">
                    {t("cancelSurvey.heading", "One last step before cancellation is complete")}
                  </h1>
                  <p className="mx-auto mt-1.5 max-w-[680px] text-[15px] leading-[1.55] text-[#55524E] [text-wrap:balance]">
                    {t("cancelSurvey.intro", "Tell us why you’re leaving. Your subscription is cancelled when you send your answers.")}
                  </p>
                </header>
              )}

              <section className={`${CARD} ${done || already ? "" : "mt-7"} p-[clamp(20px,3.4vw,32px)]`} aria-live="polite">
                {phase === "loadError" && (
                  <div className="py-6 text-center" role="alert">
                    <p className="text-[15px] text-[#55524E]">{t("cancelSurvey.loadError", "Couldn’t load the questions.")}</p>
                    <button
                      type="button"
                      onClick={() => setAttempt((n) => n + 1)}
                      className="mt-4 h-11 cursor-pointer rounded-full bg-[#0B0B0C] px-6 text-[14.5px] font-medium text-white hover:bg-[#2A2A2E]"
                    >
                      {t("cancelSurvey.retry", "Try again")}
                    </button>
                  </div>
                )}
                {(phase === "survey" || phase === "sending") && survey && (
                  <SurveyFlow
                    survey={survey}
                    answers={state.answers}
                    currentId={state.currentId}
                    onChange={onChange}
                    onFinish={onFinish}
                    labels={labels}
                    busy={phase === "sending"}
                    error={cancelError}
                  />
                )}
                {already && (
                  /* Opened again after the cancel (a refresh, Back, a bookmark): its status, no second survey. */
                  <SurveyThanks
                    title={
                      planLabel
                        ? t("cancelSurvey.thanks.titlePlan", "Your {{plan}} subscription is cancelled", { plan: planLabel })
                        : t("cancelSurvey.thanks.title", "Your subscription is cancelled")
                    }
                    body={
                      accessDate
                        ? t("cancelSurvey.thanks.bodyDate", "You keep access until {{date}}.", { date: accessDate })
                        : t("cancelSurvey.thanks.body", "You keep access until your billing period ends.")
                    }
                    actionLabel={t("cancelSurvey.thanks.action", "Back to {{appName}}", { appName: APP_NAME })}
                    actionHref={AFTER_SURVEY_HREF}
                    fullReload
                  />
                )}
                {done && (
                  <SurveyThanks
                    title={
                      planLabel
                        ? t("cancelSurvey.thanks.titlePlan", "Your {{plan}} subscription is cancelled", { plan: planLabel })
                        : t("cancelSurvey.thanks.title", "Your subscription is cancelled")
                    }
                    body={
                      /* One sentence per line, so a short last word never sits alone. */
                      <>
                        <span className="block">
                          {accessDate
                            ? t("cancelSurvey.thanks.bodyDate", "You keep access until {{date}}.", { date: accessDate })
                            : t("cancelSurvey.thanks.body", "You keep access until your billing period ends.")}
                        </span>
                        <span className="block">{t("cancelSurvey.thanks.note", "Thanks for telling us why.")}</span>
                      </>
                    }
                    actionLabel={t("cancelSurvey.thanks.action", "Back to {{appName}}", { appName: APP_NAME })}
                    actionHref={AFTER_SURVEY_HREF}
                    /* A full load of /chat (user, 2026-12-22): the app then reads
                       the cancelled subscription fresh (plan badge, credits)
                       instead of showing what it held before the cancel. */
                    fullReload
                  />
                )}
              </section>

            </>
          )}
        </div>
      </div>
    </main>
  );
}
