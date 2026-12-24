/** The shared screens' way to open one picture or video large: the desktop viewer (kit/viewer.jsx). */
import { Viewer } from "@desktop/kit/viewer";

export function Lightbox({ item, onClose, actions, onPrev, onNext, index = 1, count = 1 }) {
  if (!item) return null;
  const at = index - 1;
  return (
    <Viewer items={[{ kind: "image", ...item }]} index={0} place={{ index: at, count }} onIndex={(next) => ((next - at + count) % count === 1 ? onNext : onPrev)?.()} onClose={onClose}>
      {actions}
    </Viewer>
  );
}
