"use client";

import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { WorkspaceShell } from "../shell";
import { CompareSlider } from "../outputs/compare-slider";
import { DownloadLink, extensionFor } from "../parts/actions";
import { objectUrl } from "../parts/object-url";
import { ResultBar } from "../parts/result-bar";
import { consentControl, withControls } from "./controls";

const fieldsFor = (tool, t) => withControls(tool.inputs, [consentControl(tool.config.consent, t)]);

function beforeUrl(tool, submitted) {
  const field = tool.inputs.find((f) => f.type === "image");
  return field && submitted ? objectUrl(submitted[field.id]?.[0]) : null;
}

const renderEdit = ({ run, tool, submitted, toast }) => {
  if (!run.images.length) return null;
  const before = beforeUrl(tool, submitted);
  // A tool with a fixed 1:1 canvas shows its before/after in a square frame.
  const fit = ` ws-fit ws-fit-edit${tool.config.aspect === "1:1" ? " ws-fit-square" : ""}`;
  const single = run.images.length === 1 ? run.images[0] : null;
  return (
    <div className={`ws-result${fit}`}>
      {run.images.map((img, i) => (
        <div key={img.url} className="ws-edit-result">
          <CompareSlider before={before} after={img.url} alt={tx("tools:result.imageAlt", "{{name}} result {{n}}", { name: tool.name, n: i + 1 })} />
          {single ? null : (
            <div className="ws-actions">
              <DownloadLink url={img.url} name={`${tool.slug}-${i + 1}.${extensionFor(img.mime, "png")}`} />
            </div>
          )}
        </div>
      ))}
      <ResultBar>
        {single ? <DownloadLink url={single.url} name={`${tool.slug}-1.${extensionFor(single.mime, "png")}`} /> : null}
      </ResultBar>
    </div>
  );
};

/** image-edit and image-op: upload (plus mask, garment or consent when configured), before/after compare out. */
export function ImageEditWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const labels = { "image-edit": t("tools:workspace.run.editPhoto", "Edit photo"), "image-op": t("tools:workspace.run.apply", "Apply") };
  return (
    <WorkspaceShell
      tool={tool}
      saved={saved}
      fieldsFor={fieldsFor}
      runLabel={labels[tool.config.engine]}
      renderOutput={renderEdit}
      emptyText={t("tools:workspace.empty.edit", "Your edited photo will show here.")}
    />
  );
}
