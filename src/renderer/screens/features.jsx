/**
 * Compare, Souls, Library, Community Feed, and the pages of Agentic Chat that
 * are not a chat. The screens are the web app's own; what is desktop-specific is
 * how they are reached, how they sit in the window (styles/shared-screens.css)
 * and that moving between them never reloads it.
 */
import { useTranslation } from "react-i18next";
import { useSearchParams } from "next/navigation";
import "@/components/souls/soul-preview.css";
import { LibraryScreen } from "@/components/agentic-v2/library-screen";
import { NotesScreen } from "@/components/agentic-v2/office/notes-screen";
import { ReloadOnPlanRecovery } from "@/components/agentic-v2/reload-on-plan-recovery";
import { RoomScreen } from "@/components/agentic-v2/rooms/room-screen";
import { RoomsIndex } from "@/components/agentic-v2/rooms/rooms-index";
import { ScheduledScreen } from "@/components/agentic-v2/scheduled-screen";
import { SoulChatPage } from "@/components/agentic-v2/soul-chat-page";
import { StylesScreen } from "@/components/agentic-v2/styles-screen";
import { CouncilScreen } from "@/components/council/council-screen";
import { Feed } from "@/components/feed/feed";
import { AppShell } from "@/components/layout/app-shell";
import { SoulsDirectory } from "@/components/souls/directory";
import { APP_NAME } from "@/lib/brand";
import { go } from "../workbench/history/history-provider";

export const Compare = ({ params }) => <CouncilScreen conversationId={params.id} />;

export const Souls = () => (
  <AppShell>
    <main className="souls-hub wb-scroll h-full overflow-x-clip bg-canvas text-ink"><SoulsDirectory /></main>
  </AppShell>
);
/** A chat with one Soul. Another Soul, or another chat with this one, is a new screen, as it is on the web. */
export const SoulChat = ({ params }) => <ReloadOnPlanRecovery><SoulChatPage key={`${params.slug}/${params.threadId ?? ""}`} /></ReloadOnPlanRecovery>;

export function CommunityFeed() {
  const { t } = useTranslation("explore");
  return (
    <AppShell>
      <div className="wb-scroll h-full bg-canvas">
        <div className="wb-page wb-page-wide" data-testid="feed-screen">
          <header className="wb-page-head"><h1>{t("feed.page.title", "Community Feed")}</h1></header>
          <p className="wb-page-sub">{t("feed.page.subtitle", "Explore the best creations from the {{appName}} community.", { appName: APP_NAME })}</p>
          <Feed infinite />
        </div>
      </div>
    </AppShell>
  );
}

const page = (Screen) =>
  function AgenticPage(props) {
    return <ReloadOnPlanRecovery><div className="wb-shared h-full"><Screen navigate={go} {...props} /></div></ReloadOnPlanRecovery>;
  };
export const Library = page(LibraryScreen);
export const Scheduled = page(() => <ScheduledScreen />);
export const Notes = page(NotesScreen);
export const Rooms = page(() => <RoomsIndex />);
export const Styles = page(function PhotoStyles({ navigate }) {
  const tab = useSearchParams().get("tab") === "video" ? "video" : "styles";
  return <StylesScreen navigate={navigate} tab={tab} />;
});
export const Room = ({ params }) => <RoomScreen roomId={params.id} />;
