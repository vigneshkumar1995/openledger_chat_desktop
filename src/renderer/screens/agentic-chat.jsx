/** Agentic Chat: the current (v2) screen, or v1 when a build turns v2 off, as on the web. */
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { ReloadOnPlanRecovery } from "@/components/agentic-v2/reload-on-plan-recovery";
import { ResumeUpgrade } from "@/components/subscription/resume-upgrade";
import { isAgenticV2Enabled } from "@/lib/agentic-v2/flags";
import { useReconnectKey } from "../app/connection";

const blank = () => <div className="h-full flex-1 bg-canvas" />;
const V1 = dynamic(() => import("@/components/agentic-chat/agentic-chat-screen").then((m) => m.AgenticChatScreen), { loading: blank });
const V2 = dynamic(() => import("@/components/agentic-v2/agentic-v2-screen").then((m) => m.AgenticV2Screen), { loading: blank });

/** Text waiting in the message box: loading the screen again would lose it. */
const typing = () => [...document.querySelectorAll('[data-pane="main"] :is(textarea, [contenteditable="true"])')].some((el) => (el.value ?? el.textContent).trim());

export default function AgenticChat({ params }) {
  /* A saved chat opened without a connection couldn't be read. A new one has nothing to read. */
  const round = useReconnectKey(() => !params.id || typing());
  const forceV1 = useSearchParams().get("v") === "1";
  return (
    <ReloadOnPlanRecovery>
      <ResumeUpgrade />
      {isAgenticV2Enabled() && !forceV1 ? <V2 key={round} threadId={params.id} surface={null} /> : <V1 runId={params.id} />}
    </ReloadOnPlanRecovery>
  );
}
