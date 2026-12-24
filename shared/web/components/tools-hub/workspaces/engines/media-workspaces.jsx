"use client";

import { useTranslation } from "react-i18next";
import { WorkspaceShell } from "../shell";
import { AudioOutput, VideoOutput } from "../outputs/media-output";
import { aspectControl, durationControl, withControls } from "./controls";

const videoFields = (tool, t) => withControls(tool.inputs, [durationControl(tool.config.durations, t), aspectControl(tool.config.aspects, t)]);
const renderVideo = ({ run, tool }) => <VideoOutput run={run} tool={tool} />;

/** Prompt (and optional photo) in; a job is polled until the clip is ready. */
export function VideoWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  return (
    <WorkspaceShell
      tool={tool}
      saved={saved}
      fieldsFor={videoFields}
      runLabel={t("tools:workspace.run.video", "Create video")}
      renderOutput={renderVideo}
      emptyText={t("tools:workspace.empty.video", "Your video will show here. Clips take a minute or two.")}
    />
  );
}

/** TTS caps the main text box at the tool's max_chars. */
const audioFields = (tool) => {
  const cap = tool.config.max_chars;
  const main = tool.inputs.find((f) => f.type === "textarea");
  return cap && main ? tool.inputs.map((f) => (f === main ? { ...f, max_length: Math.min(f.max_length, cap) } : f)) : tool.inputs;
};

const renderAudio = ({ run, tool }) => <AudioOutput run={run} tool={tool} showScript={tool.config.engine === "podcast"} />;

/** tts, podcast and music: an audio player with download (and the podcast script). */
export function AudioWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const labels = { tts: t("tools:workspace.run.audio", "Make audio"), podcast: t("tools:workspace.run.podcast", "Make podcast"), music: t("tools:workspace.run.music", "Make music") };
  return (
    <WorkspaceShell
      tool={tool}
      saved={saved}
      fieldsFor={audioFields}
      runLabel={labels[tool.config.engine]}
      renderOutput={renderAudio}
      emptyText={t("tools:workspace.empty.audio", "Your audio will show here.")}
    />
  );
}
