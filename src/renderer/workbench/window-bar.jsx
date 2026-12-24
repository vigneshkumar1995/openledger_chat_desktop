/** Draws a chat's own controls (where it is kept, Share, its Soul) in the window's top bar instead of a second bar below it. */
import { Children } from "react";
import { createPortal } from "react-dom";
import { ChatModeSelect } from "@/components/agentic-v2/chat-mode-select";
import { useSlot } from "./screen-controls";

/** The shared bar is two groups: who the chat is with, which goes beside the title, and what can be done, on the right. */
export function WindowBar({ children, className: _web, ...rest }) {
  const toolbar = useSlot("toolbar");
  const side = useSlot("title-side");
  const [who, actions] = Children.toArray(children);
  return (
    <>
      {side ? createPortal(<div className="wb-chatbar">{who}</div>, side) : null}
      {toolbar ? createPortal(<div className="wb-chatbar" {...rest}>{actions}</div>, toolbar) : null}
    </>
  );
}

/** Where the chat is kept (Synced, This device, Temporary) belongs beside its title. */
export function TitleChatMode(props) {
  const side = useSlot("title-side");
  return side ? createPortal(<ChatModeSelect {...props} />, side) : null;
}

export { Share as ShareIcon } from "lucide-react";
