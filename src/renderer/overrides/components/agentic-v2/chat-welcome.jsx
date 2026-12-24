/** An empty agentic chat. A window opens many times a day, so it starts with the message box, not a hero. */
import { useTranslation } from "react-i18next";

export function ChatWelcome({ title, subtitle }) {
  const { t } = useTranslation("chat");
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4 pt-6" data-testid="chat-welcome">
      <h1 className="text-lg font-semibold text-ink">{title ?? t("sidebar.nav.agenticChat", "Agentic Chat")}</h1>
      <p className="mt-1 text-sm text-muted">{subtitle ?? t("agents:screen.home.subtitle", "Ask once. Agents research, create and get things done for you.")}</p>
    </div>
  );
}
/* No starter pills: the web app shows them to first-time visitors. */
export const ChatSuggestions = () => null;
