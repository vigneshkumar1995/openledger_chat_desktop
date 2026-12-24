"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isBlankText } from "@/lib/tools-hub/text-input";
import { WorkspaceShell } from "../shell";
import { ImageOutput } from "../outputs/image-output";
import { MemeEditor } from "../outputs/meme-editor";
import { objectUrl } from "../parts/object-url";
import { aspectControl, countControl, withControls } from "./controls";

const fieldsFor = (tool, t) => withControls(tool.inputs, [aspectControl(tool.config.aspects, t), countControl(tool.config.max_images, t)]);

const uploadField = (tool) => tool.inputs.find((f) => f.type === "image") ?? null;
const promptField = (tool) => tool.inputs.find((f) => f.type === "textarea") ?? tool.inputs.find((f) => f.type === "text") ?? null;
const upload = (tool, values) => {
  const field = uploadField(tool);
  return field ? values[field.id]?.[0] ?? null : null;
};
const hasCaptionFields = (tool) => ["top_text", "bottom_text"].every((id) => tool.inputs.some((f) => f.id === id));

const isMeme = (tool) => tool.config.overlay === "meme";

/** Meme with an uploaded photo: captions go straight on it, nothing is generated. */
const runsLocally = (tool, values) => isMeme(tool) && Boolean(upload(tool, values));

/** Meme without a photo needs a description of the picture to make. */
function checkInputs(tool, values, t) {
  const prompt = promptField(tool);
  if (!isMeme(tool) || !prompt || upload(tool, values) || !isBlankText(String(values[prompt.id] ?? ""))) return {};
  return { [prompt.id]: t("tools:workspace.memeNeedsPicture", "Describe the picture, or upload your own.") };
}

function MemeOutput({ run, tool, values, toast }) {
  const [picked, setPicked] = useState(0);
  const uploaded = upload(tool, values);
  const generated = run.images[Math.min(picked, run.images.length - 1)]?.url ?? null;
  const src = uploaded ? objectUrl(uploaded) : generated;
  if (!src) return null;
  const captions = hasCaptionFields(tool) ? { top: values.top_text ?? "", bottom: values.bottom_text ?? "" } : null;
  return (
    <div className="ws-result">
      <MemeEditor src={src} toast={toast} captions={captions} />
      {!uploaded && run.images.length > 1 ? <ImageOutput run={run} tool={tool} picked={picked} onPick={setPicked} /> : null}
    </div>
  );
}

const renderImages = ({ run, tool, values, toast }) =>
  isMeme(tool) ? <MemeOutput run={run} tool={tool} values={values} toast={toast} /> : <ImageOutput run={run} tool={tool} transparent={tool.config.transparent} />;

/** Prompt + shape/count controls in, a grid of pictures out (meme captions and transparent previews when configured). */
export function ImageGenWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const many = (tool.config.max_images ?? 1) > 1;
  const label = isMeme(tool) ? t("tools:workspace.run.meme", "Make meme") : many ? t("tools:workspace.run.images", "Create images") : t("tools:workspace.run.image", "Create image");
  return (
    <WorkspaceShell
      tool={tool}
      saved={saved}
      fieldsFor={fieldsFor}
      runLabel={label}
      renderOutput={renderImages}
      checkInputs={checkInputs}
      runsLocally={runsLocally}
      emptyText={isMeme(tool) ? t("tools:workspace.empty.meme", "Upload a picture or describe one, and your meme shows here.") : t("tools:workspace.empty.images", "Your pictures will show here.")}
    />
  );
}
