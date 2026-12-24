/** Desktop implementation of `next/link`. */
import { navigate } from "./location-store";

const toHref = (href) => {
  if (typeof href === "string") return href;
  const query = href?.query ? `?${new URLSearchParams(href.query)}` : (href?.search ?? "");
  return `${href?.pathname ?? ""}${query}${href?.hash ?? ""}`;
};

/* Next-only props must not reach the DOM. */
export default function Link({ href, replace = false, prefetch, scroll, shallow, locale, legacyBehavior, passHref, onNavigate, onClick, target, ...rest }) {
  const to = toHref(href);
  const handle = (event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if ((target && target !== "_self") || rest.download != null || !to.startsWith("/") || to.startsWith("//")) return;
    event.preventDefault();
    navigate(to, { replace });
  };
  return <a {...rest} href={to} target={target} onClick={handle} />;
}
