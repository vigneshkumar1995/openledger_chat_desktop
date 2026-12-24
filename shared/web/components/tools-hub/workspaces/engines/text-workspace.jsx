"use client";

import { useTranslation } from "react-i18next";
import { isBlankText } from "@/lib/tools-hub/text-input";
import { WorkspaceShell } from "../shell";
import { TextOutput } from "../outputs/text-output";



const renderText = ({ run, tool, toast }) => <TextOutput run={run} tool={tool} toast={toast} />;

const isTextField = (f) => f.type === "text" || f.type === "textarea";

/** solve needs a typed question or a photo of it (the server says the same). */
function checkInputs(tool, values, t) {
  if (tool.config.engine !== "solve") return {};
  const typed = tool.inputs.some((f) => isTextField(f) && !isBlankText(String(values[f.id] ?? "")));
  const photo = tool.inputs.some((f) => f.type === "image" && values[f.id]?.length);
  const first = tool.inputs.find(isTextField) ?? tool.inputs.find((f) => f.type === "image");
  return typed || photo || !first ? {} : { [first.id]: t("tools:workspace.solveNeedsQuestion", "Type the question or add a photo of it.") };
}

/** text, solve, web, doc and audio-in: a form in, streamed Markdown out. */
export function TextWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const labels = {
    text: t("tools:workspace.run.generate", "Generate"),
    solve: t("tools:workspace.run.solve", "Solve it"),
    web: t("tools:workspace.run.web", "Get the answer"),
    doc: t("tools:workspace.run.doc", "Read it"),
    "audio-in": t("tools:workspace.run.transcribe", "Transcribe"),
  };
  const runLabel = Object.hasOwn(labels, tool.config.engine) ? labels[tool.config.engine] : t("tools:workspace.run.generate", "Generate");
  return <WorkspaceShell tool={tool} saved={saved} runLabel={runLabel} renderOutput={renderText} checkInputs={checkInputs} />;
}
