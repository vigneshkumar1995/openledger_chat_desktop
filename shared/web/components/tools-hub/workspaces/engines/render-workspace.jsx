"use client";

import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { WorkspaceShell } from "../shell";
import { CodeOutput, HtmlOutput, MermaidOutput } from "../outputs/render-output";

const OUTPUTS = Object.freeze({
  mermaid: { label: msg("tools:workspace.run.diagram", "Run it"), empty: msg("tools:workspace.empty.diagram", "Your diagram will show here."), render: ({ run, toast }) => <MermaidOutput run={run} toast={toast} /> },
  chart: { label: msg("tools:workspace.run.chart", "Make chart"), empty: msg("tools:workspace.empty.chart", "Your chart will show here."), render: ({ run, toast }) => <MermaidOutput run={run} toast={toast} /> },
  html: { label: msg("tools:workspace.run.page", "Build page"), empty: msg("tools:workspace.empty.page", "Your page preview will show here."), render: ({ run, tool, toast }) => <HtmlOutput run={run} tool={tool} toast={toast} /> },
  code: { label: msg("tools:workspace.run.code", "Write code"), empty: msg("tools:workspace.empty.code", "Your code will show here."), render: ({ run, toast }) => <CodeOutput run={run} toast={toast} /> },
});

/** mermaid, chart, html and code: the reply rendered on the page. */
export function RenderWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const out = OUTPUTS[tool.config.kind] ?? OUTPUTS.code;
  return <WorkspaceShell tool={tool} saved={saved} runLabel={tm(t, out.label)} renderOutput={out.render} emptyText={tm(t, out.empty)} />;
}
