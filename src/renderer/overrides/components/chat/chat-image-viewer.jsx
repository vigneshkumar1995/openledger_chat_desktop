/** The pictures of one conversation in the desktop viewer, all of them in the strip below. */
import { MediaResultActions } from "@/components/chat/media-result-actions";
import { closeImageViewer, stepImageViewer, useImageViewer } from "@/lib/chat/image-viewer-store";
import { Viewer } from "@desktop/kit/viewer";

export function ChatImageViewer() {
  const view = useImageViewer();
  if (!view?.srcs[view.index]) return null;
  return (
    <Viewer items={view.srcs.map((url) => ({ url, kind: "image" }))} index={view.index} onIndex={(next) => stepImageViewer(next - view.index)} onClose={closeImageViewer}>
      <MediaResultActions key={view.srcs[view.index]} src={view.srcs[view.index]} kind="image" className="wb-icon" canShare={Boolean(view.shareOk?.[view.index])} />
    </Viewer>
  );
}
