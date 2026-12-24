"use client";

import { Suspense, lazy } from "react";
import { useTranslation } from "react-i18next";
import { openLoginModal } from "@/lib/auth/login-modal";
import { openSettings } from "@/lib/settings-open";

const UpgradeSheet = lazy(() => import("@/components/agentic-v2/plan-sheets").then((m) => ({ default: m.UpgradeSheet })));
const UpgradeCreditsModal = lazy(() => import("@/components/modals/upgrade-credits-modal").then((m) => ({ default: m.UpgradeCreditsModal })));

/** Sign-in note in the form; the upgrade and credits sheets load only when needed. */
export function RunGate({ gate, signedIn, toolName, runLabel, onClose }) {
  const { t } = useTranslation("tools");
  if (gate === "sign_in") {
    return signedIn ? (
      <p className="ws-note" role="status">
        {t("tools:gate.signedIn", "You're signed in. Press {{label}} to continue.", { label: runLabel })}
      </p>
    ) : (
      <div className="ws-gate" role="status">
        <p>{t("tools:gate.signIn", "Sign in or create a free account to run this. Your inputs stay here.")}</p>
        <button type="button" className="ws-btn ws-btn-dk ws-btn-sm" onClick={() => openLoginModal()}>
          {t("tools:gate.signInButton", "Sign in")}
        </button>
      </div>
    );
  }
  if (gate === "upgrade") {
    return (
      <Suspense fallback={null}>
        <UpgradeSheet code="upgrade_required" details={{}} toolTitle={toolName} onClose={onClose} />
      </Suspense>
    );
  }
  if (gate === "credits") {
    return (
      <Suspense fallback={null}>
        <UpgradeCreditsModal isOpen onClose={onClose} />
      </Suspense>
    );
  }
  if (gate === "age" || gate === "mature") {
    return (
      <div className="ws-gate" role="status">
        <p>
          {gate === "age"
            ? t("tools:gate.age", "Confirm you're 18 or over in Privacy settings to run this tool.")
            : t("tools:gate.mature", "Turn on Mature content in Privacy settings to run this tool.")}
        </p>
        <button type="button" className="ws-btn ws-btn-dk ws-btn-sm" onClick={() => { onClose(); openSettings("privacy"); }}>
          {t("tools:gate.privacy", "Open Privacy settings")}
        </button>
      </div>
    );
  }
  return null;
}
