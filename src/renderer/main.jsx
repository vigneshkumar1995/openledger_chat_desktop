/** Renderer entry: providers in the web app's order, minus what only a website needs. */
import "./styles/index.css";
import { installHistory } from "./next/location-store";
import { createRoot } from "react-dom/client";
import { AuthGate } from "@/components/auth/auth-gate";
import { LoginNavigator } from "@/components/auth/login-navigator";
import { LeaveWarning } from "@/components/generation/leave-warning";
import { FirstLoginModal } from "@/components/onboarding/first-login-modal";
import { ReduxProvider } from "@/components/providers/redux-provider";
import { SessionHintProvider } from "@/components/providers/session-hint";
import { UserInfoFetcher } from "@/components/providers/user-info-fetcher";
import { WalletSessionProvider } from "@/components/providers/wallet-session-provider";
import { AppToastHost } from "@/components/ui/app-toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { APP_NAMESPACES, loadResources } from "@/lib/i18n/resources";
import { savedLanguage } from "@/lib/i18n/switch-language";
import { DesktopBridge } from "./app/desktop-bridge";
import { Router } from "./app/router";
import { ServerData } from "./app/server-data";
import { installTransfers } from "./app/transfers";
import { Workbench } from "./workbench/workbench";

installHistory();
installTransfers();
/* Chromium's speech service needs Google's own API keys, which Electron does
   not have. Hiding it makes the shared dictation record and use the backend. */
window.SpeechRecognition = undefined;
window.webkitSpeechRecognition = undefined;

const NAMESPACES = [...APP_NAMESPACES, "tools"];

async function start() {
  document.documentElement.dataset.platform = window.heyopen.platform;
  const i18n = await loadResources(savedLanguage(), NAMESPACES);
  /* An empty Quick Chat says "New chat" (already translated in the web app) instead of the website's hero line. */
  for (const { chat } of Object.values(i18n.resources)) if (chat?.welcome) chat.welcome = { ...chat.welcome, title: chat.sidebar?.newChat ?? "New chat" };
  document.documentElement.lang = i18n.lang;
  createRoot(document.getElementById("root")).render(
    <SessionHintProvider hasSession={Boolean(window.heyopen.session.marker())}>
      <I18nProvider lang={i18n.lang} resources={i18n.resources}>
        <ReduxProvider>
          <WalletSessionProvider>
            <UserInfoFetcher />
            <ServerData />
            <DesktopBridge />
            <AppToastHost />
            <LoginNavigator />
            <FirstLoginModal />
            <AuthGate>
              <Workbench>
                <Router />
              </Workbench>
            </AuthGate>
            <LeaveWarning />
          </WalletSessionProvider>
        </ReduxProvider>
      </I18nProvider>
    </SessionHintProvider>,
  );
}
void start();
