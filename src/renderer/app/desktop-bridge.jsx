/** Connects main-process events (menus, tray, deep links, focus after checkout) to the shared UI. */
import { useEffect } from "react";
import { useSelector } from "react-redux";
import { anyRunning, subscribe as subscribeRuns } from "@/lib/chat/chat-run-registry";
import { planStore } from "@/lib/chat/plan-store";
import { refreshUsage } from "@/lib/billing/usage-store";
import { themeStore } from "@/lib/theme";
import { navigate } from "../next/location-store";
import { downloadDone } from "./downloads";
import { runCommand } from "../workbench/command-runner";

const CHECKOUT_RECHECK_MS = [0, 2000, 6000, 15000];

/** After a payment the backend learns of it by webhook, so ask more than once. */
export function recheckBilling({ delays = CHECKOUT_RECHECK_MS, schedule = setTimeout } = {}) {
  return delays.map((ms) =>
    schedule(() => {
      planStore.reload();
      refreshUsage({ force: true });
    }, ms),
  );
}

const COMMANDS = {
  navigate: ({ to }) => navigate(to),
  run: ({ id }) => runCommand(id, "menu"),
  "checkout-returned": () => recheckBilling(),
};

export function DesktopBridge() {
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  useEffect(() => window.heyopen.downloads.onDone(downloadDone), []);
  useEffect(() => window.heyopen.onCommand((c) => COMMANDS[c.name]?.(c)), []);

  useEffect(() => {
    const tell = () => window.heyopen.setTheme(themeStore.get());
    tell();
    return themeStore.subscribe(tell);
  }, []);

  /* An answer that finished while the reader was elsewhere. */
  useEffect(() => {
    let running = anyRunning();
    return subscribeRuns(() => {
      const now = anyRunning();
      if (running && !now && !document.hasFocus()) {
        window.heyopen.notify({ title: "Your answer is ready", body: "Open HeyOpen to read it.", to: window.location.pathname });
      }
      running = now;
    });
  }, []);

  /* Back in the app after leaving for a checkout page: the plan may have changed. */
  useEffect(() => {
    if (!signedIn) return undefined;
    const onFocus = () => {
      if (window.heyopen.takeCheckoutFlag()) recheckBilling();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [signedIn]);
  return null;
}
