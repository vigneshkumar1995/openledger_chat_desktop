"use client";

import "./workspaces.css";
import { Suspense, lazy } from "react";
import { FAMILIES } from "@/lib/tools-hub/contract";
import { loadInputs } from "@/lib/tools-hub/client/persist";
import { getToolRunSubmitted, readRunMarker } from "@/lib/tools-hub/client/run-registry";
import { getAgentToolAsked, readAgentMarker } from "@/lib/tools-hub/client/agent-sessions";
import { useIsClient } from "@/lib/use-is-client";
import { WorkspaceDeps } from "./deps";
import { BelowRow, WorkspaceAside } from "./parts/below-row";
import { fieldDomId } from "./form/field";
import { TextWorkspace } from "./engines/text-workspace";
import { ImageGenWorkspace } from "./engines/image-gen-workspace";
import { ImageEditWorkspace } from "./engines/image-edit-workspace";
import { AudioWorkspace, VideoWorkspace } from "./engines/media-workspaces";
import { RenderWorkspace } from "./engines/render-workspace";
import { WordCounter } from "./engines/word-counter";
import { HandoffWorkspace } from "./engines/handoff-workspace";
import { LinkWorkspace } from "./engines/link-workspace";

/** Agent tools carry the chat's controller, reducer and cards, so they load only on their own pages. */
const AgentWorkspace = lazy(() => import("./engines/agent-workspace").then((m) => ({ default: m.AgentWorkspace })));

function AgentLoading() {
  return (
    <>
      <div className="ws-cols" aria-busy="true">
        <div className="ws-card ws-pad ws-placeholder" />
        <div className="ws-card ws-out" />
      </div>
      <BelowRow />
    </>
  );
}

/** One workspace per engine; the word counter is the browser-only render kind. */
export function EngineWorkspace({ tool, saved }) {
  const props = { tool, saved };
  switch (tool.config.engine) {
    case "image-gen":
      return <ImageGenWorkspace {...props} />;
    case "image-edit":
    case "image-op":
      return <ImageEditWorkspace {...props} />;
    case "video":
      return <VideoWorkspace {...props} />;
    case "tts":
    case "podcast":
    case "music":
      return <AudioWorkspace {...props} />;
    case "render":
      return tool.config.kind === "wordcount" ? (
        <>
          <WordCounter {...props} />
          <BelowRow />
        </>
      ) : (
        <RenderWorkspace {...props} />
      );
    case "agent":
      return (
        <Suspense fallback={<AgentLoading />}>
          <AgentWorkspace {...props} />
        </Suspense>
      );
    case "handoff":
      return <HandoffWorkspace {...props} />;
    case "link":
      return (
        <>
          <LinkWorkspace {...props} />
          <BelowRow />
        </>
      );
    default:
      return <TextWorkspace {...props} />;
  }
}

const TYPED = new Set(["text", "textarea", "url"]);

/** Text typed into the server-rendered form before hydration, which the client remount would otherwise drop. */
const typedEarly = (tool) =>
  Object.fromEntries(tool.inputs.filter((f) => TYPED.has(f.type)).map((f) => [f.id, document.getElementById(fieldDomId(tool.slug, f.id))?.value]).filter(([, v]) => v));

const KEEPABLE = (v) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
/**
 * What the tool's current run was asked with: the live run when the person comes back to the page
 * (it went on without them), else what a reload left behind. Typed values only — files are never kept.
 */
const runInputs = (slug) => {
  const live = getToolRunSubmitted(slug) ?? getAgentToolAsked(slug);
  const values = live ?? readRunMarker(slug)?.values ?? readAgentMarker(slug)?.values ?? null;
  // Not the permission box: it speaks for the photo in the form, and photos are never restored (use-tool-form.js keepsCurrent).
  return values ? Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== "consent" && KEEPABLE(v))) : null;
};

const restoredInputs = (tool) => {
  const early = typedEarly(tool);
  const kept = loadInputs(tool.slug);
  const run = runInputs(tool.slug);
  const base = run ? { ...kept, ...run } : kept;
  return Object.keys(early).length ? { ...base, ...early } : base;
};

/**
 * The interactive part of a tool page. Inputs kept in sessionStorage (while
 * signing in or upgrading) and text typed before hydration are restored after
 * hydration: the engine remounts once on the client with them.
 * `aside` is the page's "Pairs well with" section; it is shown under the
 * examples, under the workspace.
 * @param {{tool: ReturnType<typeof import("@/lib/tools-hub/catalog").publicTool>, deps?: object, aside?: import("react").ReactNode}} props
 */
export function ToolWorkspace({ tool, deps, aside = null }) {
  const mounted = useIsClient();
  const family = FAMILIES.find((f) => f.id === tool.family) ?? FAMILIES[0];
  const body = <EngineWorkspace key={mounted ? "client" : "server"} tool={tool} saved={mounted ? restoredInputs(tool) : null} />;
  return (
    <div className="ws-root" data-engine={tool.config.engine} style={{ "--tint": family.tint, "--tone": family.tone, "--rgb": family.rgb }}>
      <WorkspaceAside.Provider value={aside}>{deps ? <WorkspaceDeps.Provider value={deps}>{body}</WorkspaceDeps.Provider> : body}</WorkspaceAside.Provider>
    </div>
  );
}

export default ToolWorkspace;
