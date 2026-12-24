import { ChatScreen } from "@/components/chat/chat-screen";
import { ResumeUpgrade } from "@/components/subscription/resume-upgrade";

export default function QuickChatScreen({ params }) {
  return (
    <>
      <ChatScreen conversationId={params.id} />
      <ResumeUpgrade />
    </>
  );
}
