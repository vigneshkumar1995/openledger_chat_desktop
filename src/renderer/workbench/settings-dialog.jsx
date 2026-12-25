/** Settings: search and sections on the left, the section on the right. The bodies are the web app's own. */
import { Suspense, lazy, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useReconnectKey } from "../app/connection";
import { SearchBox } from "./controls";
import { go } from "./history/history-provider";
import { focusFirstItem, moveFocus } from "./list-keys";
import { matchSettings, sectionId, settingsFor } from "./settings-sections";
import { Overlay } from "./overlay";
import { openSettings } from "./overlay-state";
import { useAccess } from "./use-access";

const SettingsBody = lazy(() => import("../screens/settings").then((m) => ({ default: m.SettingsBody })));

export function SettingsDialog({ state }) {
  const access = useAccess();
  const [text, setText] = useState("");
  const nav = useRef(null);
  const groups = settingsFor(access);
  const items = groups.flat();
  const wanted = sectionId(state.section);
  const active = items.find((i) => i.id === wanted && !i.to) ?? items.find((i) => !i.to);
  const shown = matchSettings(groups, text);
  const stop = shown.flat().includes(active) ? active : shown.flat()[0];

  return (
    <Overlay title="Settings" data-testid="settings">
          <div className="wb-settings-nav">
            <SearchBox value={text} onChange={setText} placeholder="Search settings" onDown={() => focusFirstItem(nav.current)} />
            <nav ref={nav} aria-label="Settings" className="wb-scroll min-h-0 flex-1" onKeyDown={moveFocus}>
              {shown.map((group) => (
                <div key={group[0].id} role="group">
                  {group.map(({ id, label, icon: Icon, to }) => (
                    <button key={id} type="button" data-item tabIndex={id === stop?.id ? 0 : -1} aria-current={id === active?.id ? "page" : undefined} className="wb-row w-full" onClick={() => (to ? go(to) : openSettings(id))}>
                      <Icon aria-hidden /> <span className="flex-1 truncate text-left">{label}</span> {to ? <ArrowUpRight aria-hidden /> : null}
                    </button>
                  ))}
                </div>
              ))}
              {shown.length ? null : <p className="px-2 py-2 text-xs text-muted">No settings match.</p>}
            </nav>
          </div>
          {active ? (
            <Section key={active.id} section={active} tab={state.tab ?? (state.section === "security" ? "security" : null)} />
          ) : null}
    </Overlay>
  );
}

function Section({ section, tab }) {
  const root = useRef(null);
  const round = useReconnectKey(() => root.current?.contains(document.activeElement) && document.activeElement.matches("input, textarea"));
  return (
    <section ref={root} aria-label={section.label} className="wb-scroll min-w-0 flex-1 px-6 py-5" data-testid={`settings-${section.id}`}>
      <Suspense fallback={null}><SettingsBody key={round} id={section.id} tab={tab} /></Suspense>
    </section>
  );
}
