/**
 * First-login dialog: memory consent, and what privacy means here.
 * ------------------------------------------------------------------
 * Shown once PER ACCOUNT, the first time someone is signed in and the
 * memory settings row has not been answered. Either button answers it;
 * there is no third way out, because a dialog that can be dismissed
 * without choosing leaves the reader's memory in whatever state they
 * never agreed to.
 *
 * ⚠️ ONE ACCOUNT, NOT ONE DEVICE — AND THIS COMMENT USED TO SAY THE
 * OPPOSITE. Settings were a per-browser singleton once; db.js v5 moved
 * them to one row per account ("s_u_<id>" / "s_g_<id>", see
 * settingsIdFor). Two wallets on one browser are asked separately,
 * which is the privacy-safe direction: an account that never consented
 * is never treated as having consented.
 *
 * ⚠️ PER ACCOUNT, BUT STILL PER BROWSER. The flag lives in IndexedDB,
 * so a reader who signs in on a second device is asked once more there.
 * Making it follow the account across devices needs a user-level field
 * on the backend, and there is no endpoint to write one — every
 * /users/* route this app calls is a GET. Nothing here pretends
 * otherwise.
 *
 * ⚠️ IT WAITS UNTIL IT KNOWS WHOSE ANSWER IT IS RECORDING. The dialog
 * renders nothing while useMemoryOnboarding() reports "pending", which
 * includes the window where the auth token is back but GET /users/me is
 * not. Reading through that window is what made this dialog reappear on
 * every single login — see the note in settings-store's
 * loadMemorySettings.
 *
 * ⚠️ THE PRIVACY HALF IS INFORMATIONAL AND MUST STAY THAT WAY. It
 * explains what the platform does; it owns no toggle and no button. The
 * live privacy CONTROL is the filter in the chat header
 * (components/chat/privacy-filter.jsx) — this is not a second one.
 */

"use client";

import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { APP_NAME } from "@/lib/brand";
import {
  answerMemoryOnboarding,
  loadMemorySettings,
  useMemoryOnboarding,
} from "@/lib/memory/settings-store";
import { useIsClient } from "@/lib/use-is-client";
import { sheetOverlay, sheetPanel } from "@/components/ui/sheet";

/**
 * The memory body, as ONE string rather than JSX text.
 *
 * ⚠️ JSX ATE THE SPACE AFTER THE BRAND. Written inline as
 * `lets {APP_NAME} save useful…` wrapping onto the next line, the
 * transform stripped the leading space of the chunk that follows the
 * expression and it rendered "HeyOpensave" — caught by the suite, not
 * by eyes. Building the sentence in JS removes the rule entirely, and
 * puts the exact wording in one readable place.
 */
const memoryBody = (t) =>
  t(
    "account:onboarding.memory.body",
    "Keep Chats lets {{appName}} save useful details from your conversations and use them in later chats. Quick Chat keeps them on this device, and Agentic Chat keeps them in your account. They\u2019re sent to the model you chat with, which you can limit in Memory settings. Your chat history is kept either way.",
    { appName: APP_NAME },
  );

export function FirstLoginModal() {
  const { t } = useTranslation("account");
  const onboarding = useMemoryOnboarding();
  const isClient = useIsClient();
  /* The server always renders "signed out"; letting the first client
     render disagree makes React keep the server markup for this
     subtree. Same guard the composer's send button uses. */
  const signedIn = Boolean(useSelector((s) => s.auth.authToken)) && isClient;
  const [saving, setSaving] = useState(false);

  /**
   * ⚠️ KEYED ON `signedIn`, NOT []. Signing in changes WHICH row is the
   * right one to read — the scope goes from "g_<guest>" (or nothing) to
   * "u_<id>". Reading only on mount meant the answer for the account
   * that just signed in was never looked up at all; the store would
   * keep serving whatever the page's first read happened to find.
   * loadMemorySettings is scope-aware now and re-reads when it has to,
   * so calling it again here is cheap when nothing changed.
   */
  useEffect(() => {
    loadMemorySettings();
  }, [signedIn]);

  /**
   * ⚠️ "pending" IS "STILL LOADING", NOT "NOT ANSWERED". Treating it as
   * unanswered would flash this dialog in front of every returning
   * reader for as long as IndexedDB — and GET /users/me — take to
   * reply. That flash was the bug.
   */
  const open = signedIn && onboarding === "ask";

  if (!open) return null;

  async function answer(keep) {
    if (saving) return;
    setSaving(true);
    const ok = await answerMemoryOnboarding(keep);
    /* A failed write must not close this: the dialog is the only place
       the question gets asked, and closing it would leave the flag
       unset and the toggles in a state nobody chose. */
    if (!ok) setSaving(false);
  }

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-overlay/70 p-4 backdrop-blur-sm ${sheetOverlay()}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-login-title"
      data-first-login
    >
      {/* max-h + overflow so the two sections still reach their buttons
          on a short phone in landscape. */}
      {/* A bottom sheet on a phone (components/ui/sheet.jsx). No way out
          but answering, as on desktop — so no scrim tap and no X. The
          inner cap moves to dvh there, to stay inside the sheet's own. */}
      <div className={`my-auto w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl ${sheetPanel()}`}>
        <div className="max-h-[85vh] overflow-y-auto max-[520px]:max-h-[85dvh]">
          {/* ---- Memory: the half that asks something ---- */}
          <section className="p-6">
            <h2 id="first-login-title" className="text-lg font-semibold text-ink">
              {t("onboarding.memory.title", "Enable Persistent Chat Storage")}
            </h2>
            {/*
              ⚠️ THE LAST SENTENCE IS A CORRECTION, NOT A REASSURANCE.
              This used to read "In order to not lose your chat history
              on this device click Keep Chats", which was false: chat
              history lives in its own database (openledger_chat_history,
              lib/chat/conversation-store-idb.js) and none of the three
              memory toggles touches it. "Enable this later" has never
              lost anyone a chat. Saying so explicitly is the only way a
              reader who saw the old wording learns it was wrong.
            */}
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
              {memoryBody(t)}
            </p>

            {/* Stacked below 400px of ACTUAL width: "Enable this later" is
                a long label and two of these side by side wrap mid-word
                on a small phone. */}
            <div className="@container mt-5">
              <div className="flex flex-col gap-2 @min-[22rem]:flex-row @min-[22rem]:justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => answer(false)}
                  data-enable-later
                  className="rounded-full border border-line bg-surface px-4 py-2 text-[13px] font-semibold text-ink transition hover:bg-sunken disabled:opacity-50"
                >
                  {t("onboarding.memory.later", "Enable this later")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => answer(true)}
                  data-keep-chats
                  className="rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50"
                >
                  {t("onboarding.memory.keep", "Keep Chats")}
                </button>
              </div>
            </div>
          </section>

          {/* ---- Privacy: the half that only tells you something ----
              Visually subordinate on purpose: a sunken panel with no
              control in it, so the eye reads "this is the explanation",
              not "this is a second question". */}
          <section className="border-t border-line bg-sunken/60 p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-muted" aria-hidden />
              <h3 className="text-[15px] font-semibold text-ink">
                {t("onboarding.privacy.title", "We Believe in Privacy")}
              </h3>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              {t("onboarding.privacy.body", "Your privacy matters to us. Your personal details will not be shared with third-party AI model providers, and your identity remains protected while using our platform.")}
            </p>

            <h4 className="mt-4 text-[13.5px] font-semibold text-ink">
              {t("onboarding.privacy.zdrTitle", "Privacy Models:")}
            </h4>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              {t("onboarding.privacy.zdrBody", "Privacy Models run on providers that don't keep your prompts or answers. Requests still pass through our gateway; our Privacy Policy explains what it keeps and for how long.")}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
