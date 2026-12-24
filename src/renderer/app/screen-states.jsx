/** "Not found" and "crashed" screens. */
import { navigate } from "../next/location-store";

function Notice({ title, body, children, ...rest }) {
  return (
    <section className="flex h-full flex-1 flex-col items-center justify-center gap-3 bg-canvas px-6 text-center" {...rest}>
      <h1 className="text-xl font-semibold text-ink">{title}</h1>
      <p className="max-w-md text-sm text-muted">{body}</p>
      <div className="mt-2 flex gap-2">{children}</div>
    </section>
  );
}
const PRIMARY = "rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-surface transition hover:opacity-90";
const QUIET = "rounded-lg border border-line px-4 py-2 text-sm font-medium text-ink transition hover:bg-selected";

export function ScreenNotFound() {
  return (
    <Notice title="This screen isn’t available" body="The link may be old, or the item was deleted." data-testid="screen-not-found">
      <button type="button" className={PRIMARY} onClick={() => navigate("/chat")}>Go to Quick Chat</button>
    </Notice>
  );
}
export function ScreenOnWebsite({ onOpen }) {
  return (
    <Notice title="This page is on the HeyOpen website" body="It isn’t part of the desktop app." data-testid="screen-on-website">
      <button type="button" className={PRIMARY} onClick={onOpen}>Open in browser</button>
      <button type="button" className={QUIET} onClick={() => navigate("/chat")}>Go to Quick Chat</button>
    </Notice>
  );
}
export function ScreenError({ error, onRetry }) {
  return (
    <Notice title="This screen ran into a problem" body="Your chats are safe. Try again, or reload the window." role="alert" data-testid="screen-error">
      <button type="button" className={PRIMARY} onClick={onRetry}>Try again</button>
      <button type="button" className={QUIET} onClick={() => window.location.reload()}>Reload window</button>
      {import.meta.env.DEV ? <pre className="max-w-xl overflow-auto text-left text-xs text-danger">{String(error?.stack || error)}</pre> : null}
    </Notice>
  );
}
