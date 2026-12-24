/** The account, at the foot of the sidebar: who is signed in, the plan, and everything about both. */
import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, ChartNoAxesColumn, ChevronDown, CircleArrowUp, CircleHelp, Gift, Globe, Keyboard, LogOut, Settings, UserRound } from "lucide-react";
import { useDisplayIdentity } from "@/components/auth/use-display-name";
import { InvitePanel } from "@/components/referral/invite-panel";
import { useWalletSession } from "@/components/providers/wallet-session-provider";
import { planName } from "@/lib/billing/plans";
import { formatCreditsCompact } from "@/lib/billing/usage";
import { useUsage } from "@/lib/billing/usage-store";
import { whenLogoutAllowed } from "@/lib/generation/leave-guard";
import { runCommand } from "./command-runner";
import { keysOf } from "./controls";
import { go } from "./history/history-provider";
import { moveFocus } from "./list-keys";
import { openSettings } from "./overlay-state";
import { useAccess } from "./use-access";

/** "test@example.com" is a poor name to show or greet by; "test" is what a person would say. An X handle keeps its "@". */
export const shortName = (name) => String(name ?? "").replace(/(.)@.*$/, "$1");

export function AccountMenu() {
  const { t } = useTranslation(["chat", "app"]);
  const userInfo = useSelector((s) => s.auth.userInfo);
  const { name } = useDisplayIdentity({ userInfo });
  const { usage } = useUsage();
  const { signedIn, plan } = useAccess();
  const { performLogout } = useWalletSession();
  const [open, setOpen] = useState(false);
  const [inviting, setInviting] = useState(false);
  const root = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    root.current.querySelector("[data-item]")?.focus();
    const outside = (e) => root.current?.contains(e.target) || setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", away);
    };
  }, [open]);

  if (!signedIn) {
    return (
      <button type="button" className="wb-row wb-account w-full" onClick={() => go(`/login?from=${encodeURIComponent(window.location.pathname)}`)}>
        <UserRound aria-hidden /> <span className="truncate">{t("app:auth.connectLabel", "Sign in / Sign up")}</span>
      </button>
    );
  }
  const credits = formatCreditsCompact(usage?.remaining);
  const items = [
    { icon: Settings, label: "Settings", side: keysOf("settings.open"), run: () => openSettings() },
    { icon: ChartNoAxesColumn, label: "Usage", side: credits ? `${credits} credits` : "", run: () => openSettings("usage") },
    { icon: Globe, label: "Language", run: () => openSettings("appearance") },
    { icon: Keyboard, label: "Keyboard shortcuts", side: keysOf("help.shortcuts"), run: () => runCommand("help.shortcuts") },
    { icon: CircleHelp, label: "Help center", side: <ArrowUpRight aria-label="opens in your browser" />, run: () => go("/help") },
    null,
    { icon: Gift, label: "Invite friends", run: () => setInviting(true) },
    { icon: CircleArrowUp, label: "Plans", run: () => go("/subscription") },
    null,
    { icon: LogOut, label: t("chat:account.logOut", "Log Out"), run: () => whenLogoutAllowed(() => performLogout()) },
  ];
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else moveFocus(e);
  };
  return (
    <div ref={root} className="relative">
      <InvitePanel open={inviting} onClose={() => setInviting(false)} />
      {open ? (
        <div role="menu" aria-label="Account" className="wb-menu" onKeyDown={onKeyDown}>
          <p className="truncate px-2 pb-1 pt-0.5 text-xs text-muted">{name}</p>
          {items.map((item, i) =>
            item ? (
              <button key={item.label} type="button" role="menuitem" data-item tabIndex={-1} className="wb-row w-full" onClick={() => {
                close();
                item.run();
              }}>
                <item.icon aria-hidden /> <span className="flex-1 truncate text-left">{item.label}</span> {item.side ? <span className="wb-side-text">{item.side}</span> : null}
              </button>
            ) : <hr key={i} />, // eslint-disable-line react/no-array-index-key -- the list is fixed
          )}
        </div>
      ) : null}
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${name || "signed in"}`} title={name} className="wb-row wb-account w-full" onClick={() => setOpen((v) => !v)}>
        <span className="wb-avatar" aria-hidden>{(name || "?").slice(0, 1).toUpperCase()}</span>
        <span className="truncate">{shortName(name)}</span>
        {plan ? <span className="shrink-0 text-xs text-muted" data-testid="account-plan">{planName(plan)}</span> : null}
        <ChevronDown aria-hidden className="ml-auto" />
      </button>
    </div>
  );
}
