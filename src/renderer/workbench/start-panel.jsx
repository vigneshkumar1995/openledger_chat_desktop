/**
 * What surrounds the message box in an empty chat: a greeting above, a few
 * tools below (pinned, last used, then some to start with). The box itself belongs to the shared chat screens, so this
 * finds their empty state and draws into it (order is set in shared-screens.css).
 */
import "@/components/tools-hub/shell/tools-hub.css"; // the tools' colours
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { useDisplayIdentity } from "@/components/auth/use-display-name";
import { ToolGlyph } from "@/components/tools-hub/shell/tool-glyph";
import { firstName, greeting } from "../app/greeting";
import { toolsAtHand, useToolShelf } from "../app/tool-shelf";
import { findTool, useToolText } from "../app/tools-catalog";
import { go } from "./history/history-provider";
import { launch } from "./tool-launch";

const HOST = '[data-pane="main"] :is([data-thread-viewport] > .min-h-full, [data-testid="chat-stage"][data-centred])';

function useHost() {
  const [host, setHost] = useState(null);
  useEffect(() => {
    let frame = 0;
    const find = () => {
      frame = 0;
      setHost(document.querySelector(HOST));
    };
    const observer = new MutationObserver(() => (frame ||= requestAnimationFrame(find)));
    observer.observe(document.querySelector('[data-pane="main"]'), { childList: true, subtree: true, attributes: true, attributeFilter: ["data-centred"] });
    find();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return host;
}

export function StartPanel() {
  const host = useHost();
  const { i18n } = useTranslation();
  const localize = useToolText();
  const shelf = useToolShelf();
  const signedIn = Boolean(useSelector((s) => s.auth.authToken));
  const userInfo = useSelector((s) => s.auth.userInfo);
  const { name, kind } = useDisplayIdentity({ userInfo });
  if (!host) return null;
  /* A wallet address is not something to greet anyone by. */
  const who = signedIn && kind !== "address" ? firstName(name) : "";
  const tools = toolsAtHand(shelf).map(findTool).filter(Boolean).map(localize);
  return createPortal(
    <>
      <h1 className="wb-greeting" data-testid="greeting">
        <span aria-hidden="true" className="wb-octopus" data-testid="octopus" />
        <span>{greeting(i18n.language)}{who ? `, ${who}` : ""}</span>
      </h1>
      <section aria-label="Tools" className="tools-hub wb-start-tools">
        <header><h2>Tools</h2><button type="button" onClick={() => go("/ai-tools")}>All tools<ChevronRight aria-hidden /></button></header>
        <div>
          {tools.map((tool) => (
            <button key={tool.slug} {...launch(tool, shelf.pinned.includes(tool.slug))} className="wb-start-tool" title={tool.summary}>
              <ToolGlyph icon={tool.icon} family={tool.family} size="sm" />
              <span className="truncate">{tool.name}</span>
            </button>
          ))}
        </div>
      </section>
    </>,
    host,
  );
}
