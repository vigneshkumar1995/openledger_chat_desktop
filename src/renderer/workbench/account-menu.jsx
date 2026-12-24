/** The account, at the foot of the sidebar: who is signed in, the plan, and everything about both. */
import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ArrowUpRight, Brain, ChartNoAxesColumn, ChevronDown, CircleArrowUp, CircleHelp, Gift, Globe, HardDrive, Keyboard, LogOut, Monitor, Moon, Settings, Sun, SunMoon, UserRound } from "lucide-react";
import { useDisplayIdentity } from "@/components/auth/use-display-name";
import { InvitePanel } from "@/components/referral/invite-panel";
import { useWalletSession } from "@/components/providers/wallet-session-provider";
import { planName } from "@/lib/billing/plans";
import { formatCreditsCompact } from "@/lib/billing/usage";
import { useUsage } from "@/lib/billing/usage-store";
import { whenLogoutAllowed } from "@/lib/generation/leave-guard";
import { useTheme } from "@/lib/theme";
import { runCommand } from "./command-runner";
import { keysOf } from "./controls";
import { go } from "./history/history-provider";
import { moveFocus } from "./list-keys";
import { openSettings } from "./overlay-state";
import { useAccess } from "./use-access";

/** "test@example.com" is a poor name to show or greet by; "test" is what a person would say. An X handle keeps its "@". */
export const shortName = (name) => String(name ?? "").replace(/(.)@.*$/, "$1");

export const signIn = () => go(`/login?from=${encodeURIComponent(window.location.pathname)}`);

const THEMES = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Match system", Monitor]];
/** Light, dark or the system's. One stop for the arrows; left and right change it, and the menu stays open to show the result. */
function ThemeRow() {
  const [theme, setTheme] = useTheme();
  const at = Math.max(0, THEMES.findIndex(([id]) => id === theme));
  const pick = (index, focus) => {
    setTheme(THEMES[index][0]);
    if (focus) focus.children[index].focus();
  };
  return (
    <div className="wb-row wb-theme">
      <SunMoon aria-hidden /> <span className="flex-1">Theme</span>
      <div role="group" aria-label="Theme" className="wb-segments" onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        pick((at + by + THEMES.length) % THEMES.length, e.currentTarget);
      }}>
        {THEMES.map(([id, label, Icon], n) => <button key={id} type="button" role="menuitemradio" aria-checked={n === at} aria-pressed={n === at} aria-label={label} title={label} tabIndex={-1} data-item={n === at ? "" : undefined} onClick={() => pick(n)}><Icon aria-hidden /></button>)}
      </div>
    </div>
  );
}

/**
 * The foot of the sidebar. Signed in: the account and everything about it.
 * Signed out: a way in, and beside it everything that needs no account.
 */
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
    root.current.querySelector("[role=menu] [data-item]")?.focus();
    const outside = (e) => root.current?.contains(e.target) || setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", away);
    };
  }, [open]);

  const credits = formatCreditsCompact(usage?.remaining);
  const items = [
    { icon: Settings, label: "Settings", side: keysOf("settings.open"), run: () => openSettings(signedIn ? undefined : "appearance") },
    ...(signedIn ? [{ icon: ChartNoAxesColumn, label: "Usage", side: credits ? `${credits} credits` : "", run: () => openSettings("usage") }] : []),
    { id: "theme" },
    { icon: Globe, label: "Language", run: () => openSettings("appearance") },
    /* A guest's chats and memories live on this computer, so these two matter most to a guest. */
    ...(signedIn ? [] : [{ icon: Brain, label: "Memory", run: () => openSettings("memory") }, { icon: HardDrive, label: "Storage", run: () => openSettings("storage") }]),
    { icon: Keyboard, label: "Keyboard shortcuts", side: keysOf("help.shortcuts"), run: () => runCommand("help.shortcuts") },
    { icon: CircleHelp, label: "Help center", side: <ArrowUpRight aria-label="opens in your browser" />, run: () => go("/help") },
    null,
    ...(signedIn ? [{ icon: Gift, label: "Invite friends", run: () => setInviting(true) }] : []),
    { icon: CircleArrowUp, label: "Plans", run: () => go("/subscription") },
    ...(signedIn ? [null, { icon: LogOut, label: t("chat:account.logOut", "Log Out"), run: () => whenLogoutAllowed(() => performLogout()) }] : []),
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
    } else if (!e.defaultPrevented) moveFocus(e);
  };
  const toggle = { ref: button, type: "button", "aria-haspopup": "menu", "aria-expanded": open, onClick: () => setOpen((v) => !v) };
  return (
    <div ref={root} className="relative">
      <InvitePanel open={inviting} onClose={() => setInviting(false)} />
      {open ? (
        <div role="menu" aria-label={signedIn ? "Account" : "Settings and help"} className="wb-menu" onKeyDown={onKeyDown}>
          {signedIn ? <p className="truncate px-2 pb-1 pt-0.5 text-xs text-muted">{name}</p> : null}
          {items.map((item, i) =>
            item?.id === "theme" ? <ThemeRow key="theme" /> : item ? (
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
      {signedIn ? (
        <button {...toggle} aria-label={`Account: ${name || "signed in"}`} title={name} className="wb-row wb-account w-full">
          <span className="wb-avatar" aria-hidden>{(name || "?").slice(0, 1).toUpperCase()}</span>
          <span className="truncate">{shortName(name)}</span>
          {plan ? <span className="shrink-0 text-xs text-muted" data-testid="account-plan">{planName(plan)}</span> : null}
          <ChevronDown aria-hidden className="ml-auto" />
        </button>
      ) : (
        <div className="flex items-center gap-1">
          <button type="button" className="wb-row wb-account min-w-0 flex-1" onClick={signIn}><UserRound aria-hidden /> <span className="truncate">{t("app:auth.connectLabel", "Sign in / Sign up")}</span></button>
          <button {...toggle} aria-label="Settings and help" title="Settings and help" className="wb-icon"><Settings aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
