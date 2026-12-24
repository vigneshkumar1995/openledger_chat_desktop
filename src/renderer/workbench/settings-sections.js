/** The settings sections and who sees them. `to` marks one that is a page of its own. */
import { BadgeDollarSign, Brain, ChartNoAxesColumn, Coins, CreditCard, HardDrive, Monitor, Palette, Plug, ShieldCheck, UserRound } from "lucide-react";

export const SETTINGS = Object.freeze([
  [
    { id: "account", label: "Account", icon: UserRound, words: "profile email security password delete", signedIn: true },
    { id: "billing", label: "Billing", icon: CreditCard, words: "invoice payment card cancel", signedIn: true },
    { id: "usage", label: "Usage", icon: ChartNoAxesColumn, words: "limits credits spending" },
    { id: "credits", label: "Credits history", icon: Coins, words: "top up", signedIn: true },
  ],
  [
    { id: "appearance", label: "Appearance", icon: Palette, words: "theme dark light language width" },
    { id: "memory", label: "Memory", icon: Brain, words: "remember instructions" },
    { id: "privacy", label: "Privacy", icon: ShieldCheck, words: "data delete mature", agentic: true },
    { id: "storage", label: "Storage", icon: HardDrive, words: "chats on this computer clear space" },
  ],
  [{ id: "desktop", label: "Desktop app", icon: Monitor, words: "login startup tray notifications updates version" }],
  [
    { id: "plans", label: "Plans", icon: BadgeDollarSign, words: "upgrade subscription price pro", to: "/subscription" },
    { id: "connections", label: "Connected apps", icon: Plug, words: "connectors integrations", to: "/agentic-chat/connectors", agentic: true },
  ],
]);
export const settingsFor = ({ signedIn, agentic }) => SETTINGS.map((g) => g.filter((i) => (!i.signedIn || signedIn) && (!i.agentic || agentic))).filter((g) => g.length);

export function matchSettings(groups, text) {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return groups.map((g) => g.filter((i) => words.every((w) => `${i.label} ${i.words}`.toLowerCase().includes(w)))).filter((g) => g.length);
}

/** The web app opens settings by tab name; these are the same places here. */
const TABS = { behavior: "appearance", general: "appearance", security: "account", profile: "account" };
export const sectionId = (tab) => {
  const id = (typeof tab === "object" ? tab?.id : tab) ?? "";
  return TABS[id] ?? id;
};
export const settingsHref = (tab) => {
  const item = SETTINGS.flat().find((i) => i.id === sectionId(tab));
  return item?.to ?? (item ? `/settings/${item.id}` : "/settings");
};
