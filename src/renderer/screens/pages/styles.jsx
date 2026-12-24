/** Photo styles and Photo to video: pick a look, then a picture; the answer is made in a new chat. */
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { PhotoChooser } from "@/components/agentic-v2/styles-screen";
import { ToolIcon } from "@/components/agentic-v2/tool-icons";
import { useGate } from "@/components/agentic-v2/v2-page";
import { GALLERY_TABS } from "@/lib/agentic-v2/photo-styles";
import { armStyleLaunch, styleLaunchHref } from "@/lib/agentic-v2/style-launch";
import { createStudioRepository } from "@/lib/agentic-v2/thread-repository";
import { PageFrame } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { SearchBox, Tabs } from "../../workbench/controls";
import { go } from "../../workbench/history/history-provider";

export function Styles() {
  const { t } = useTranslation("agents");
  const video = useSearchParams().get("tab") === "video";
  const title = t("stylesScreen.styles.title", "Photo styles");
  const gate = useGate();
  return gate ? <PageFrame title={title}>{gate}</PageFrame> : <Gallery title={title} first={video ? "video" : "styles"} />;
}

function Gallery({ title, first }) {
  const { t } = useTranslation("agents");
  const repo = useMemo(() => createStudioRepository(), []);
  const [tab, setTab] = useState(first);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState(null);
  const gallery = GALLERY_TABS.find((g) => g.id === tab) ?? GALLERY_TABS[0];
  const words = text.trim().toLowerCase();
  const items = gallery.items.filter((i) => `${i.title} ${i.blurb}`.toLowerCase().includes(words));
  const choose = (item) => setChosen({ kind: gallery.kind, item });
  const collection = useCollection(items, { keyOf: (i) => i.id, grid: true, onOpen: choose, onPreview: choose });
  /* The new chat sends by itself only because this window armed it (lib/agentic-v2/style-launch.js). */
  const launch = (assetId) => {
    const target = { assetId, kind: chosen.kind, id: chosen.item.id };
    const href = styleLaunchHref(target);
    if (!href) return;
    armStyleLaunch(target);
    go(href);
  };
  return (
    <PageFrame
      title={title}
      data-testid="styles-screen"
      tools={<SearchBox page className="kit-search" value={text} onChange={setText} placeholder="Search styles" onDown={collection.focus} />}
      scope={<Tabs label={t("stylesScreen.gallery.aria", "Gallery")} value={tab} onChange={setTab} tabs={GALLERY_TABS.map((g) => [g.id, g.name])} />}
      status={<span className="truncate">{tab === "video" ? t("stylesScreen.video.note", "Videos are 5 seconds and follow your photo's shape. The chat shows the price first; nothing is made until you approve.") : t("stylesScreen.styles.note", "Faces stay recognisable and no text or watermark is added. Each style makes one new picture in a new chat.")}</span>}
    >
      <ul role="listbox" aria-label={gallery.name} className="kit-grid" style={{ "--tile": "190px" }} data-testid="styles-grid" {...collection.rootProps}>
        {items.map((item) => {
          const props = collection.itemProps(item);
          /* One click is enough: there is nothing else to do with a style. */
          return (
            <li key={item.id} role="option" className="kit-file kit-style" data-testid="style-card" data-kind={gallery.kind} data-id={item.id} {...props} onDoubleClick={undefined} onClick={(e) => {
              props.onClick(e);
              choose(item);
            }}>
              <span className="kit-thumb" style={{ background: item.art }}><span className="kit-glyph"><ToolIcon name={item.icon} className="size-5" /></span></span>
              <span className="kit-name">{item.title}</span>
              <span className="kit-blurb">{item.blurb}</span>
            </li>
          );
        })}
      </ul>
      {items.length ? null : <p className="kit-end">No styles match.</p>}
      {chosen ? <PhotoChooser repo={repo} chosen={chosen} onClose={() => setChosen(null)} onReady={launch} /> : null}
    </PageFrame>
  );
}
