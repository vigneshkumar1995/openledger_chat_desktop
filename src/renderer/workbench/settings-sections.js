/** The settings sections, their addresses and who sees them. */
export const SETTINGS = Object.freeze([
  { group: "App", items: [
    { id: "general", label: "General", to: "/settings/general" },
    { id: "storage", label: "Storage on this computer", to: "/settings/storage" },
  ] },
  { group: "Account", items: [
    { id: "account", label: "Profile and security", to: "/settings/account", signedIn: true },
    { id: "plans", label: "Plans", to: "/subscription" },
    { id: "billing", label: "Billing", to: "/settings/billing", signedIn: true },
    { id: "usage", label: "Usage", to: "/settings/usage" },
    { id: "credits", label: "Credits history", to: "/settings/credits", signedIn: true },
  ] },
  { group: "Chat", items: [
    { id: "memory", label: "Memory", to: "/settings/memory" },
    { id: "privacy", label: "Privacy and data", to: "/settings/privacy", agentic: true },
    { id: "connections", label: "Connected apps", to: "/agentic-chat/connectors", agentic: true },
  ] },
]);
export const settingsFor = ({ signedIn, agentic }) =>
  SETTINGS.map((g) => ({ ...g, items: g.items.filter((i) => (!i.signedIn || signedIn) && (!i.agentic || agentic)) })).filter((g) => g.items.length);

/** The web app opens settings by tab name; these are the same places here. */
const TABS = { appearance: "general", behavior: "general" };
export function settingsHref(tab) {
  const id = typeof tab === "object" ? tab?.id : tab;
  const wanted = TABS[id] ?? id;
  return SETTINGS.flatMap((g) => g.items).find((i) => i.id === wanted)?.to ?? "/settings/general";
}
