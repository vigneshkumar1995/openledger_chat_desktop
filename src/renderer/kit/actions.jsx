/**
 * What can be done with the selected items, written once per page as a list:
 *   { id, label, icon?, run, enabled?, danger?, primary? }   or null for a divider
 * The same list makes the context menu, the buttons in the details panel and
 * the ones in the status bar, so they cannot disagree.
 */
const usable = (actions) => actions.filter((a) => a && a.enabled !== false);

export async function popupActions(actions) {
  const items = [];
  for (const a of actions) {
    if (a?.enabled === false) continue;
    if (a) items.push({ id: a.id, label: a.menuLabel ?? a.label, ...(typeof a.checked === "boolean" ? { checked: a.checked } : {}) });
    else if (items.length && items.at(-1).type !== "separator") items.push({ type: "separator" });
  }
  if (items.at(-1)?.type === "separator") items.pop();
  if (!items.length) return;
  const id = await window.heyopen.menu(items);
  if (id) await actions.find((a) => a?.id === id)?.run();
}

/** The details panel: the main action across the full width, the others below it. */
export function ActionButtons({ actions }) {
  return (
    <div className="kit-actions" role="group" aria-label="Actions">
      {usable(actions).map((a) => (
        <button key={a.id} type="button" className={`wb-button ${a.primary ? "wb-primary" : ""}`} data-danger={a.danger || undefined} data-testid={a.testId} disabled={a.busy} onClick={() => a.run()}>
          {a.icon ? <a.icon aria-hidden /> : null}<span className="truncate">{a.label}</span>
        </button>
      ))}
    </div>
  );
}
/** The status bar: icons only, each named by its tooltip. */
export function ActionIcons({ actions }) {
  return usable(actions).filter((a) => a.icon).map((a) => (
    <button key={a.id} type="button" aria-label={a.label} title={a.label} className="wb-icon" data-danger={a.danger || undefined} disabled={a.busy} onClick={() => a.run()}><a.icon aria-hidden /></button>
  ));
}
