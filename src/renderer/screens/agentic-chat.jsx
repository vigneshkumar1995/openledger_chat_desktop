/** Agentic Chat: the current (v2) screen, or v1 when a build turns v2 off, as on the web. */
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { ReloadOnPlanRecovery } from "@/components/agentic-v2/reload-on-plan-recovery";
import { ResumeUpgrade } from "@/components/subscription/resume-upgrade";
import { isAgenticV2Enabled } from "@/lib/agentic-v2/flags";

const blank = () => <div className="h-full flex-1 bg-canvas" />;
const V1 = dynamic(() => import("@/components/agentic-chat/agentic-chat-screen").then((m) => m.AgenticChatScreen), { loading: blank });
const V2 = dynamic(() => import("@/components/agentic-v2/agentic-v2-screen").then((m) => m.AgenticV2Screen), { loading: blank });

export default function AgenticChat({ params }) {
  const forceV1 = useSearchParams().get("v") === "1";
  return (
    <ReloadOnPlanRecovery>
      <ResumeUpgrade />
      {isAgenticV2Enabled() && !forceV1 ? <V2 threadId={params.id} surface={null} /> : <V1 runId={params.id} />}
    </ReloadOnPlanRecovery>
  );
}
