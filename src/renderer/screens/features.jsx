/**
 * Compare, Souls, Library, Community Feed, and the pages of Agentic Chat that
 * are not a chat. The pages are built from the kit (kit/page.jsx) over the web
 * app's own data code; chats and comparisons are the shared screens.
 */
import { ReloadOnPlanRecovery } from "@/components/agentic-v2/reload-on-plan-recovery";
import { RoomScreen } from "@/components/agentic-v2/rooms/room-screen";
import { RoomsIndex } from "@/components/agentic-v2/rooms/rooms-index";
import { SoulChatPage } from "@/components/agentic-v2/soul-chat-page";
import { CouncilScreen } from "@/components/council/council-screen";
import { Library as LibraryPage } from "./pages/library";
import { Notes as NotesPage } from "./pages/notes";
import { Scheduled as ScheduledPage } from "./pages/scheduled";
import { Styles as StylesPage } from "./pages/styles";

export { CommunityFeed } from "./pages/feed";
export { Souls } from "./pages/souls";
export const Compare = ({ params }) => <CouncilScreen conversationId={params.id} />;
/** A chat with one Soul. Another Soul, or another chat with this one, is a new screen, as it is on the web. */
export const SoulChat = ({ params }) => <ReloadOnPlanRecovery><SoulChatPage key={`${params.slug}/${params.threadId ?? ""}`} /></ReloadOnPlanRecovery>;

const agentic = (Page) =>
  function AgenticPage() {
    return <ReloadOnPlanRecovery><Page /></ReloadOnPlanRecovery>;
  };
export const Library = agentic(LibraryPage);
export const Scheduled = agentic(ScheduledPage);
export const Notes = agentic(NotesPage);
export const Styles = agentic(StylesPage);
export const Rooms = agentic(RoomsIndex);
export const Room = ({ params }) => <RoomScreen roomId={params.id} />;
