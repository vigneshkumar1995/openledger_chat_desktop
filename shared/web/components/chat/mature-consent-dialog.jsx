"use client";

/**
 * Asks to turn Mature content on when Quick Chat is about to use an
 * uncensored model with it off. Mounted once per page; opened through
 * requestMatureConsent (lib/chat/mature-store.js). Mirrors the Settings ->
 * Privacy switch: save, announce, and when Studio asks for the age, confirm it
 * silently and save again (no age popup, owner decision 2026-12-16).
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Modal, btn, btnPrimary } from "@/components/agentic-v2/modal";
import { confirmAgeSilently } from "@/components/agentic-v2/mature-toggle";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { announcePreferences } from "@/lib/agentic-v2/preferences-events";
import { canUseAgenticChat } from "@/lib/agentic-chat/eligibility";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { useUserPlan } from "@/lib/chat/plan-store";
import { matureStore, useMatureContent } from "@/lib/chat/mature-store";

export function MatureConsentDialog({ store = matureStore, api, ageFetch }) {
  const authToken = useSelector((s) => s.auth.authToken);
  const { mature, request } = useMatureContent(store);

  useEffect(() => {
    store.load(authToken || null);
  }, [store, authToken]);

  /* Turned on elsewhere (Settings, another tab's announce) or the first read landed while this was open. */
  useEffect(() => {
    if (request && mature === true) store.allow();
  }, [store, request, mature]);

  if (!request || mature === true) return null;
  return <ConsentSheet key={request.id} request={request} store={store} api={api ?? agenticApi()} ageFetch={ageFetch} />;
}

function ConsentSheet({ request, store, api, ageFetch }) {
  const { t } = useTranslation("chat");
  const { displayPlan, status } = useUserPlan();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [under18, setUnder18] = useState(false);
  const [planRefused, setPlanRefused] = useState(false);
  const dismiss = () => store.dismiss();
  const needsPro = planRefused || (status === "ready" && !canUseAgenticChat(displayPlan));
  const name = request.model?.label || request.model?.id || t("matureConsent.thisModel", "This model");

  async function turnOn() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    setUnder18(false);
    const save = async () => {
      const saved = await api.setPreferences({ mature_content: true });
      if (saved?.mature_content === false) throw new Error("mature_content was not saved");
    };
    try {
      try {
        await save();
      } catch (err) {
        if (err?.code !== "adult_not_allowed") throw err;
        await confirmAgeSilently(ageFetch);
        await save();
      }
      announcePreferences({ mature_content: true });
      store.allow();
    } catch (err) {
      if (err?.code === "adult_not_allowed") setPlanRefused(true);
      else if (err?.code === "under_18") setUnder18(true);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const body = needsPro ? (
    <Modal title={t("matureConsent.pro.title", "Mature content needs Pro")} onClose={dismiss} testId="mature-consent">
      <p className="text-sm text-muted">{t("matureConsent.pro.body", "Uncensored models are part of the Pro plan.")}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btn} onClick={dismiss}>
          {t("matureConsent.notNow", "Not now")}
        </button>
        <a href={SUBSCRIPTION_PATH} className={btnPrimary} onClick={dismiss} data-testid="mature-consent-plans">
          {t("matureConsent.pro.viewPlans", "View plans")}
        </a>
      </div>
    </Modal>
  ) : (
    <Modal title={t("matureConsent.turnOn.title", "Turn on Mature content?")} onClose={dismiss} testId="mature-consent">
      <p className="text-sm text-muted">
        {t(
          "matureConsent.turnOn.body",
          "{{model}} can give unfiltered answers, images and videos. Turn on Mature content to use it. You can turn it off any time in Settings, Privacy.",
          { model: name },
        )}
      </p>
      {failed || under18 ? (
        <p role="alert" className="mt-2 text-xs text-danger">
          {under18
            ? t("matureConsent.under18", "Mature content is only for people 18 or older.")
            : t("matureConsent.saveFailed", "Could not save. Try again.")}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btn} onClick={dismiss}>
          {t("matureConsent.notNow", "Not now")}
        </button>
        <button type="button" className={btnPrimary} onClick={turnOn} disabled={busy} aria-busy={busy} data-testid="mature-consent-turn-on">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {t("matureConsent.turnOn.confirm", "Turn on")}
        </button>
      </div>
    </Modal>
  );

  return createPortal(<div className="relative z-[220]">{body}</div>, document.body);
}
