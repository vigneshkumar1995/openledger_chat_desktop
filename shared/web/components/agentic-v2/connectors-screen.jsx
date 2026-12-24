"use client";

/**
 * Connectors (/agentic-chat/connectors): accounts the assistant may use for
 * you. The list (lib/agentic-v2/connectors.js) is on the left, the chosen
 * one's details on the right; on phones they stack. Each entry is live when
 * Studio's `catalog` says so (Google: `available`), else "Coming soon".
 *
 *   Google        POST google/start → Google's consent page → BFF callback
 *                 → back here with ?connected=google or ?error=1.
 *   GitHub, Base  POST mcp {kind} → the app's sign-in page → BFF callback
 *                 → back here with ?connected=<kind> or ?error=1. Read-only.
 *   Hyperliquid,  A PUBLIC wallet address. Anything that looks like a
 *   Robinhood     private key or recovery phrase is refused here and never
 *   Chain         sent anywhere.
 *   Custom        Name + https address (+ optional access token, never shown
 *                 again). Several allowed; each has "Allow actions" and
 *                 Remove.
 *
 * Disconnecting a signed-in account asks first.
 *
 * Two tabs: "Connected" (the list above) and "Browse" (connector-browse.jsx:
 * search the public catalog and add one). ?browse=<id> (a chat suggestion)
 * opens Browse at that entry. Browse is offered only while Studio says
 * custom connectors are available (`catalog.custom`): adding from it would
 * otherwise fail. With nothing available at all, the page says connectors
 * aren't set up yet.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, CircleCheck, Loader2, Plug, Plus, Trash2, TriangleAlert, Unplug } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import {
  CONNECTOR_ENTRIES,
  MAX_CONNECTOR_NAME,
  SECRET_REFUSAL,
  connectNotice,
  connectedEntryId,
  customProblem,
  isAuthorizeUrl,
  isGoogleConsentUrl,
  shortAddress,
  walletProblem,
  walletProblemText,
} from "@/lib/agentic-v2/connectors";
import { browseTarget } from "@/lib/agentic-v2/connector-catalog";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { ConnectorBrowse } from "./connector-browse";
import { ToolIcon } from "./tool-icons";
import { Modal, btn, btnDanger, btnPrimary, input } from "./modal";
import { V2Page } from "./v2-page";

const goTo = (url) => {
  window.location.assign(url);
};

/** Can this entry be connected now? */
function entryAvailable(entry, list) {
  if (!list) return false;
  if (entry.type === "google") return Boolean(list.available);
  return list.catalog?.[entry.key] === true;
}

/** Studio answered, and not one connector can be connected. */
function nothingSetUp(list) {
  if (!list || list.failed || list.available) return false;
  return !Object.values(list.catalog || {}).some((on) => on === true);
}

/** The user's rows for this entry. */
function entryRows(entry, list) {
  const rows = list?.connectors || [];
  if (entry.type === "google" || entry.type === "wallet") return rows.filter((c) => c.provider === entry.provider);
  return rows.filter((c) => c.provider === "mcp" && c.kind === entry.kind);
}

function rowState(entry, list) {
  if (!list) return null;
  if (!entryAvailable(entry, list)) return "soon";
  const rows = entryRows(entry, list);
  if (!rows.length) return "off";
  return rows.some((r) => r.status === "active") ? "on" : "expired";
}

const TABS = [
  ["connected", msg("agents:connectorsScreen.tabs.connected", "Connected")],
  ["browse", msg("agents:connectorsScreen.tabs.browse", "Browse")],
];

const STATE_WORDS = {
  on: msg("agents:connectorsScreen.state.on", "Connected"),
  expired: msg("agents:connectorsScreen.state.expired", "Needs reconnecting"),
  off: msg("agents:connectorsScreen.state.off", "Not connected"),
  soon: msg("agents:connectorsScreen.state.soon", "Coming soon"),
};

export function ConnectorsScreen({ api: injectedApi, skipGates = false, search, navigate = goTo }) {
  const { t } = useTranslation("agents");
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const [query] = useState(() => search ?? (typeof window !== "undefined" ? window.location.search : ""));
  const [list, setList] = useState(null); // {available, connectors, catalog}
  const [selected, setSelected] = useState(() => connectedEntryId(query) || "google");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // e.g. "connect-github", "save-hyperliquid", "toggle-<id>"
  const [confirm, setConfirm] = useState(null); // {title, body, action}
  const [notice] = useState(() => connectNotice(query));
  const [target] = useState(() => browseTarget(query)); // null: no ?browse=; "": Browse with no entry
  const [tab, setTab] = useState(() => (target !== null ? "browse" : "connected"));
  const [browseNote, setBrowseNote] = useState(null);

  const refresh = useCallback(
    () =>
      api
        .listConnectors()
        .then((l) => {
          setList({ available: Boolean(l?.available), connectors: Array.isArray(l?.connectors) ? l.connectors : [], catalog: l?.catalog || {} });
          setError(null);
        })
        .catch(() => {
          setList((cur) => cur || { available: false, connectors: [], catalog: {}, failed: true });
          setError(t("connectorsScreen.errors.load", "Could not load your connectors. Try again."));
        }),
    [api, t],
  );
  useEffect(() => {
    refresh();
  }, [refresh]);

  const dropRows = (pred) => setList((cur) => ({ ...(cur || { available: true, catalog: {} }), connectors: (cur?.connectors || []).filter((c) => !pred(c)) }));
  const putRow = (row, pred) => setList((cur) => ({ ...(cur || { available: true, catalog: {} }), connectors: [...(cur?.connectors || []).filter((c) => !pred(c)), row] }));

  /** Runs one action with a busy key; errors become one plain sentence. */
  async function act(key, fallback, fn) {
    setBusy(key);
    setError(null);
    try {
      const keepBusy = await fn();
      if (!keepBusy) setBusy(null);
      return true;
    } catch (err) {
      setError(friendlyError(err, fallback));
      setBusy(null);
      return false;
    }
  }

  const connectGoogle = () =>
    act("connect-google", t("connectorsScreen.errors.connectGoogle", "Couldn't connect Google. Try again."), async () => {
      const url = await api.startGoogle();
      if (!isGoogleConsentUrl(url)) throw new Error("no url");
      navigate(url);
      return true; // the page is going to Google
    });

  /** GitHub, Base or a custom server: sign in (go to the app) or done (refresh). */
  const startMcp = (key, body, fallback) =>
    act(key, fallback, async () => {
      const out = await api.startMcp(body);
      if (out?.next === "oauth") {
        if (!isAuthorizeUrl(out.url, body.kind)) throw new Error("no url");
        navigate(out.url);
        return true;
      }
      if (out?.next !== "done") throw new Error("bad reply");
      await refresh();
      return false;
    });

  const askThen = (title, body, action) => setConfirm({ title, body, action });

  function confirmed() {
    const c = confirm;
    setConfirm(null);
    c?.action();
  }

  const disconnectGoogle = () =>
    act("disconnect-google", t("connectorsScreen.errors.disconnectGoogle", "Couldn't disconnect Google. Try again."), async () => {
      await api.disconnectGoogle();
      dropRows((c) => c.provider === "google");
    });

  const removeMcp = (row, fallback) =>
    act(`remove-${row.id}`, fallback, async () => {
      await api.removeMcp(row.id);
      dropRows((c) => c.provider === "mcp" && c.id === row.id);
    });

  const toggleActions = (row) =>
    act(`toggle-${row.id}`, t("connectorsScreen.errors.toggle", "Couldn't change that setting. Try again."), async () => {
      const next = await api.setMcpActions(row.id, !row.actions_enabled);
      putRow(next && next.id === row.id ? next : { ...row, actions_enabled: !row.actions_enabled }, (c) => c.provider === "mcp" && c.id === row.id);
    });

  const saveWallet = (entry, address) =>
    act(`save-${entry.provider}`, t("connectorsScreen.errors.saveWallet", "Couldn't save that address. Try again."), async () => {
      const row = await api.saveWallet(entry.provider, address);
      putRow(row && row.provider === entry.provider ? row : { provider: entry.provider, account: address, status: "active", connected_at: null }, (c) => c.provider === entry.provider);
    });

  const removeWallet = (entry) =>
    act(`remove-${entry.provider}`, t("connectorsScreen.errors.removeWallet", "Couldn't remove that address. Try again."), async () => {
      await api.removeWallet(entry.provider);
      dropRows((c) => c.provider === entry.provider);
    });

  const entry = CONNECTOR_ENTRIES.find((e) => e.id === selected) || CONNECTOR_ENTRIES[0];
  const available = entryAvailable(entry, list);
  const rows = entryRows(entry, list);

  let details = null;
  if (list === null) {
    details = <p className="py-6 text-sm text-faint">{t("connectorsScreen.loading", "Loading…")}</p>;
  } else if (!available) {
    details = (
      <div data-testid={entry.type === "google" ? "google-soon" : "connector-soon"}>
        <p className="text-sm text-muted">{entry.what}</p>
        <p className="mt-3 text-sm font-medium text-faint">{list.failed ? t("connectorsScreen.unavailable", "Not available right now.") : t("connectorsScreen.state.soon", "Coming soon")}</p>
      </div>
    );
  } else if (entry.type === "google") {
    details = (
      <GoogleDetails
        entry={entry}
        row={rows[0] || null}
        busy={busy}
        onConnect={connectGoogle}
        onDisconnect={() =>
          askThen(
            t("connectorsScreen.confirm.google.title", "Disconnect Google?"),
            t("connectorsScreen.confirm.google.body", "The assistant will stop using your email, Drive and calendar. Drafts and events it already saved stay in your Google account."),
            disconnectGoogle,
          )
        }
      />
    );
  } else if (entry.type === "mcp") {
    details = (
      <AppDetails
        entry={entry}
        row={rows[0] || null}
        busy={busy}
        onConnect={() => startMcp(`connect-${entry.kind}`, { kind: entry.kind }, t("connectorsScreen.errors.connectApp", "Couldn't connect {{name}}. Try again.", { name: entry.name }))}
        onDisconnect={(row) =>
          askThen(
            t("connectorsScreen.confirm.app.title", "Disconnect {{name}}?", { name: entry.name }),
            t("connectorsScreen.confirm.app.body", "The assistant will stop using {{name}}. Nothing in your {{name}} account changes.", { name: entry.name }),
            () => removeMcp(row, t("connectorsScreen.errors.disconnectApp", "Couldn't disconnect {{name}}. Try again.", { name: entry.name })),
          )
        }
      />
    );
  } else if (entry.type === "wallet") {
    details = <WalletDetails key={entry.id} entry={entry} row={rows[0] || null} busy={busy} onSave={(a) => saveWallet(entry, a)} onRemove={() => removeWallet(entry)} />;
  } else {
    details = (
      <CustomDetails
        entry={entry}
        rows={rows}
        busy={busy}
        onAdd={(form) =>
          startMcp("add-custom", { kind: "custom", name: form.name, server_url: form.url, ...(form.token ? { token: form.token } : {}) }, t("connectorsScreen.errors.addCustom", "Couldn't add that server. Try again."))
        }
        onToggle={toggleActions}
        onRemove={(row) => removeMcp(row, t("connectorsScreen.errors.removeCustom", "Couldn't remove that server. Try again."))}
      />
    );
  }

  return (
    <V2Page title={t("connectorsScreen.title", "Connectors")} subtitle={t("connectorsScreen.subtitle", "Accounts the assistant can use for you.")} skipGates={skipGates} testId="connectors-screen">
      {notice ? (
        <p role={notice.tone === "danger" ? "alert" : "status"} className={`mb-3 rounded-lg px-3 py-2 text-sm ${notice.tone === "danger" ? "bg-danger/10 text-danger" : "bg-success/10 text-success"}`} data-testid="connectors-notice">
          {notice.text}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mb-3 text-sm text-danger" data-testid="connectors-error">
          {error}
        </p>
      ) : null}
      <div className="mb-4 flex gap-1 border-b border-line" role="tablist" aria-label={t("connectorsScreen.tabs.aria", "Connectors view")} data-testid="connectors-tabs">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`connectors-tab-${id}`}
            aria-selected={tab === id ? "true" : "false"}
            aria-controls={`connectors-panel-${id}`}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition ${tab === id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
            data-testid={`connectors-tab-${id}`}
          >
            {tm(t, label)}
          </button>
        ))}
      </div>
      {browseNote ? (
        <p role="status" className="mb-3 rounded-lg bg-success/10 px-3 py-2 text-sm text-success" data-testid="browse-note">
          {browseNote}
        </p>
      ) : null}
      {tab === "connected" && nothingSetUp(list) ? (
        <p role="status" className="mb-3 rounded-lg bg-sunken px-3 py-2 text-sm text-muted" data-testid="connectors-not-set-up">
          {t("connectorsScreen.notSetUp", "Connectors aren't set up yet. They show as Coming soon until they're ready.")}
        </p>
      ) : null}
      {tab === "browse" ? (
        <div role="tabpanel" id="connectors-panel-browse" aria-labelledby="connectors-tab-browse">
          {list?.catalog?.custom === true ? (
            <ConnectorBrowse
              api={api}
              target={target || null}
              navigate={navigate}
              onAdded={(item) => {
                setBrowseNote(t("connectorsScreen.browseAdded", "{{title}} is connected. Ask about it in any saved chat.", { title: item.title }));
                refresh();
              }}
            />
          ) : !list ? (
            <p className="py-4 text-sm text-faint">{t("connectorBrowse.loading", "Loading…")}</p>
          ) : list.failed ? null : (
            <p className="py-6 text-sm text-faint" data-testid="browse-not-set-up">
              {t("connectorsScreen.browseNotSetUp", "Connectors aren't set up yet, so there's nothing to add from here for now.")}
            </p>
          )}
        </div>
      ) : (
        <div role="tabpanel" id="connectors-panel-connected" aria-labelledby="connectors-tab-connected" className="flex flex-col gap-4 md:flex-row md:items-start">
          <ul className="flex w-full flex-col gap-1 md:w-64 md:shrink-0" aria-label={t("connectorsScreen.list.aria", "Connectors")} data-testid="connectors-list">
            {CONNECTOR_ENTRIES.map((e) => {
              const st = rowState(e, list);
              const soon = st === "soon";
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    aria-current={selected === e.id ? "true" : undefined}
                    onClick={() => setSelected(e.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition ${selected === e.id ? "border-line bg-selected" : "border-transparent hover:bg-selected"} ${soon ? "opacity-60" : ""}`}
                    data-testid="connector-row"
                    data-connector={e.id}
                    data-state={st || "loading"}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted">
                      <ToolIcon name={e.icon} className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate font-medium text-ink">
                        {e.name}
                        {e.beta ? <span className="rounded border border-line px-1 text-[10px] font-medium text-faint">{t("connectorsScreen.beta", "Beta")}</span> : null}
                      </span>
                      <span className="block truncate text-xs text-faint">{st ? tm(t, STATE_WORDS[st]) : e.blurb}</span>
                    </span>
                    {st === "on" ? <CircleCheck className="h-4 w-4 shrink-0 text-success" aria-label={t("connectorsScreen.state.on", "Connected")} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>

          <section className="min-w-0 flex-1 rounded-2xl border border-line bg-raised p-4" aria-label={t("connectorsScreen.details.aria", "{{name}} details", { name: entry.name })} data-testid="connector-details">
            <div className="mb-2 flex items-center gap-2">
              <ToolIcon name={entry.icon} className="h-5 w-5 text-muted" />
              <h2 className="font-display text-lg font-medium text-ink">{entry.name}</h2>
              {entry.beta ? <span className="rounded border border-line px-1.5 text-xs font-medium text-faint">{t("connectorsScreen.beta", "Beta")}</span> : null}
            </div>
            {details}
          </section>
        </div>
      )}

      {confirm ? (
        <Modal title={confirm.title} onClose={() => setConfirm(null)} testId="connectors-confirm">
          <p className="mb-3 text-sm text-muted">{confirm.body}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={() => setConfirm(null)}>
              {t("common:actions.cancel", "Cancel")}
            </button>
            <button type="button" className={btnDanger} onClick={confirmed} data-testid="connectors-confirm-disconnect">
              {t("connectorsScreen.disconnect", "Disconnect")}
            </button>
          </div>
        </Modal>
      ) : null}
    </V2Page>
  );
}

function Steps({ steps, testId }) {
  return (
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-ink" data-testid={testId}>
      {steps.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

function GoogleDetails({ entry, row, busy, onConnect, onDisconnect }) {
  const { t } = useTranslation("agents");
  const connected = row?.status === "active";
  const expired = row && !connected;
  return (
    <div data-testid="google-details" data-connected={connected ? "true" : "false"}>
      <p className="text-sm text-muted">{entry.what}</p>
      {connected ? (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-ink" data-testid="google-account">
            <Trans
              t={t}
              i18nKey="connectorsScreen.google.connectedAs"
              defaults="Connected as <b>{{account}}</b>"
              values={{ account: row.account_email || t("connectorsScreen.google.yourAccount", "your Google account") }}
              components={{ b: <span className="font-medium" /> }}
            />
          </p>
          <p className="text-sm text-muted">{entry.note}</p>
          <div>
            <button type="button" className={btnDanger} disabled={Boolean(busy)} onClick={onDisconnect} data-testid="google-disconnect">
              {busy === "disconnect-google" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Unplug className="h-3.5 w-3.5" aria-hidden />}
              {busy === "disconnect-google" ? t("connectorsScreen.disconnecting", "Disconnecting…") : t("connectorsScreen.disconnect", "Disconnect")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {expired ? (
            <p className="text-sm text-danger" data-testid="google-expired">
              {t("connectorsScreen.google.expired", "Your Google connection has expired. Connect it again to keep using it.")}
            </p>
          ) : null}
          <Steps steps={entry.steps} testId="google-steps" />
          <p className="text-sm text-muted">{entry.note}</p>
          <div>
            <button type="button" className={btnPrimary} disabled={Boolean(busy)} onClick={onConnect} data-testid="google-connect">
              {busy === "connect-google" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plug className="h-3.5 w-3.5" aria-hidden />}
              {busy === "connect-google" ? t("connectorsScreen.google.opening", "Opening Google…") : expired ? t("connectorsScreen.google.reconnect", "Reconnect Google") : t("connectorsScreen.google.connect", "Connect Google")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** GitHub or Base: sign in, then read-only tools. */
function AppDetails({ entry, row, busy, onConnect, onDisconnect }) {
  const { t } = useTranslation("agents");
  const connected = row?.status === "active";
  const expired = row && !connected;
  const connecting = busy === `connect-${entry.kind}`;
  const removing = row && busy === `remove-${row.id}`;
  return (
    <div data-testid="app-details" data-kind={entry.kind} data-connected={connected ? "true" : "false"}>
      <p className="text-sm text-muted">{entry.what}</p>
      {connected ? (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm text-ink" data-testid="app-account">
            {row.account ? (
              <Trans
                t={t}
                i18nKey="connectorsScreen.app.connectedAs"
                defaults="Connected as <b>{{account}}</b>"
                values={{ account: row.account }}
                components={{ b: <span className="font-medium" /> }}
              />
            ) : (
              t("connectorsScreen.state.on", "Connected")
            )}
          </p>
          <p className="text-sm text-muted" data-testid="app-note">
            {entry.note}
          </p>
          <div>
            <button type="button" className={btnDanger} disabled={Boolean(busy)} onClick={() => onDisconnect(row)} data-testid="app-disconnect">
              {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Unplug className="h-3.5 w-3.5" aria-hidden />}
              {removing ? t("connectorsScreen.disconnecting", "Disconnecting…") : t("connectorsScreen.disconnect", "Disconnect")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3">
          {expired ? (
            <p className="text-sm text-danger" data-testid="app-expired">
              {t("connectorsScreen.app.expired", "Your {{name}} connection has expired. Connect it again to keep using it.", { name: entry.name })}
            </p>
          ) : null}
          <Steps steps={entry.steps} testId="app-steps" />
          <p className="text-sm text-muted" data-testid="app-note">
            {entry.note}
          </p>
          <div>
            <button type="button" className={btnPrimary} disabled={Boolean(busy)} onClick={onConnect} data-testid="app-connect">
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plug className="h-3.5 w-3.5" aria-hidden />}
              {connecting
                ? t("connectorsScreen.app.opening", "Opening {{name}}…", { name: entry.name })
                : expired
                  ? t("connectorsScreen.app.reconnect", "Reconnect {{name}}", { name: entry.name })
                  : t("connectorsScreen.app.connect", "Connect {{name}}", { name: entry.name })}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Hyperliquid or Robinhood Chain: a public address only. */
function WalletDetails({ entry, row, busy, onSave, onRemove }) {
  const { t } = useTranslation("agents");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState(null);
  const saving = busy === `save-${entry.provider}`;
  const removing = busy === `remove-${entry.provider}`;
  const fieldId = `wallet-${entry.id}`;

  async function submit(e) {
    e.preventDefault();
    const address = value.trim();
    const why = walletProblem(address);
    if (why) {
      // A key or phrase is cleared from the field and never sent anywhere.
      setProblem(why);
      if (why === SECRET_REFUSAL) setValue("");
      return;
    }
    setProblem(null);
    if (await onSave(address)) setValue("");
  }

  return (
    <div data-testid="wallet-details" data-provider={entry.provider} data-saved={row ? "true" : "false"}>
      <p className="text-sm text-muted">{entry.what}</p>
      {row ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink">
            <Trans
              t={t}
              i18nKey="connectorsScreen.wallet.watching"
              defaults="Watching <addr>{{address}}</addr>"
              values={{ address: shortAddress(row.account) }}
              components={{ addr: <span className="font-mono font-medium" data-testid="wallet-address" title={row.account} /> }}
            />
          </p>
          <button type="button" className={btnDanger} disabled={Boolean(busy)} onClick={onRemove} data-testid="wallet-remove">
            {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
            {removing ? t("connectorsScreen.removing", "Removing…") : t("connectorsScreen.remove", "Remove")}
          </button>
        </div>
      ) : (
        <form className="mt-4 flex flex-col gap-2" onSubmit={submit} noValidate data-testid="wallet-form">
          <label htmlFor={fieldId} className="text-xs font-medium text-muted">
            {t("connectorsScreen.wallet.label", "Public wallet address")}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id={fieldId}
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="0x…"
              maxLength={400}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setProblem(null);
              }}
              className={`${input} font-mono`}
              aria-invalid={problem ? "true" : undefined}
              aria-describedby={problem ? `${fieldId}-problem` : undefined}
              data-testid="wallet-input"
            />
            <button type="submit" className={btnPrimary} disabled={Boolean(busy) || !value.trim()} data-testid="wallet-save">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {saving ? t("connectorsScreen.saving", "Saving…") : t("common:actions.save", "Save")}
            </button>
          </div>
          {problem ? (
            <p id={`${fieldId}-problem`} role="alert" className="text-sm text-danger" data-testid="wallet-problem">
              {walletProblemText(problem)}
            </p>
          ) : null}
        </form>
      )}
      <p className="mt-3 text-sm text-muted" data-testid="wallet-note">
        {entry.note}
      </p>
    </div>
  );
}

/** Custom servers (beta): add several; each can allow actions or be removed. */
function CustomDetails({ entry, rows, busy, onAdd, onToggle, onRemove }) {
  const { t } = useTranslation("agents");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState(null);
  const adding = busy === "add-custom";

  async function submit(e) {
    e.preventDefault();
    const why = customProblem({ name, url, token: token.trim() });
    if (why) {
      setProblem(why);
      return;
    }
    setProblem(null);
    const sent = await onAdd({ name: name.trim(), url: url.trim(), token: token.trim() });
    // The token is never kept on the page, whatever happened.
    setToken("");
    if (sent) {
      setName("");
      setUrl("");
    }
  }

  return (
    <div data-testid="custom-details">
      <p className="text-sm text-muted">{entry.what}</p>
      <p className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink" data-testid="custom-warning">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
        {entry.note}
      </p>

      {rows.length ? (
        <ul className="mt-4 flex flex-col gap-2" aria-label={t("connectorsScreen.custom.listAria", "Your servers")} data-testid="custom-list">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3 py-2" data-testid="custom-row" data-id={r.id}>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-sm font-medium text-ink">
                  {r.name}
                  {r.verified ? (
                    <span className="inline-flex items-center gap-0.5 rounded border border-line px-1 text-[10px] font-medium text-success" data-testid="custom-verified">
                      <BadgeCheck className="h-3 w-3" aria-hidden /> {t("connectorsScreen.custom.verified", "Verified")}
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-xs text-faint">
                  {r.status === "active" ? t("connectorsScreen.state.on", "Connected") : t("connectorsScreen.state.expired", "Needs reconnecting")}
                  {r.host ? ` · ${r.host}` : ""}
                </span>
              </span>
              <span className="inline-flex items-center gap-2 text-xs text-muted">
                {t("connectorsScreen.custom.allowActions", "Allow actions")}
                <button
                  type="button"
                  role="switch"
                  aria-checked={r.actions_enabled ? "true" : "false"}
                  aria-label={t("connectorsScreen.custom.allowActionsFor", "Allow actions for {{name}}", { name: r.name })}
                  disabled={Boolean(busy)}
                  onClick={() => onToggle(r)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${r.actions_enabled ? "bg-accent" : "bg-line"}`}
                  data-testid="custom-actions"
                >
                  <span className={`inline-block h-5 w-5 rounded-full bg-canvas shadow transition ${r.actions_enabled ? "translate-x-5" : "translate-x-0.5"}`} />
                </button>
              </span>
              <button type="button" className={btnDanger} disabled={Boolean(busy)} onClick={() => onRemove(r)} data-testid="custom-remove">
                {busy === `remove-${r.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                {t("connectorsScreen.remove", "Remove")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <form className="mt-4 flex flex-col gap-2" onSubmit={submit} noValidate data-testid="custom-form">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          {t("connectorsScreen.custom.name", "Name")}
          <input type="text" autoComplete="off" maxLength={MAX_CONNECTOR_NAME} value={name} onChange={(e) => setName(e.target.value)} className={input} placeholder={t("connectorsScreen.custom.namePlaceholder", "My tools")} data-testid="custom-name" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          {t("connectorsScreen.custom.url", "Server address")}
          {/* eslint-disable-next-line i18n/no-hardcoded-text -- the URL scheme, not prose */}
          <input type="url" inputMode="url" autoComplete="off" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} className={input} placeholder="https://" data-testid="custom-url" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          {t("connectorsScreen.custom.token", "Access token (optional)")}
          <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} className={input} data-testid="custom-token" />
        </label>
        {problem ? (
          <p role="alert" className="text-sm text-danger" data-testid="custom-problem">
            {problem}
          </p>
        ) : null}
        <div>
          <button type="submit" className={btnPrimary} disabled={Boolean(busy)} data-testid="custom-add">
            {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Plus className="h-3.5 w-3.5" aria-hidden />}
            {adding ? t("connectorsScreen.custom.adding", "Adding…") : t("connectorsScreen.custom.add", "Add server")}
          </button>
        </div>
      </form>
    </div>
  );
}
