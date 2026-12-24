/** The greeting is drawn by workbench/start-panel.jsx for both chats. Only text the greeting can't say shows here. */
export function ChatWelcome({ title, subtitle }) {
  return title || subtitle ? <p className="mx-auto max-w-3xl px-4 pb-3 text-center text-sm text-muted" data-testid="chat-welcome">{title ?? subtitle}</p> : null;
}
/* No starter pills: the web app shows them to first-time visitors. */
export const ChatSuggestions = () => null;
