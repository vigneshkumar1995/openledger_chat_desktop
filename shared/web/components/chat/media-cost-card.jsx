"use client";

/**
 * The price card before a quick-chat image or video (owner request,
 * 2026-12-10): what will be made (prompt, model, size, length), what it
 * costs in credits and what the balance will be after, Generate / Cancel,
 * and an optional "don't ask again under N credits". Nothing is sent
 * until Generate. Enter generates (Generate has focus), Escape cancels.
 *
 * ⚠️ PRICED BY THE GATEWAY ON SEND, AND THE CARD OPENS ONLY ONCE PRICED
 * (user, 2026-12-12, second round). Send asks /api/media/estimate while
 * the ↑ button spins (`checking`); the card then opens with that price,
 * or not at all (under the "don't ask again" limit it sends; short of
 * credits it refuses) — so it never flashes or closes by itself. The
 * gateway is asked because the catalogue prices only some models: 24 of
 * 38 video models publish no per-second price, and pricing from the
 * catalogue alone turned "About 150 credits" into "Price not available
 * yet". A failed, "unknown" or slow (ESTIMATE_WAIT_MS) answer falls back
 * to the catalogue price.
 *
 * ⚠️ AN OPEN CARD SURVIVES A REFRESH IN THIS TAB. It is saved to
 * sessionStorage per account and per chat (a new chat is "new") and
 * restored on that chat until Generate or Cancel. A card raised with an
 * uploaded file is shown but not saved: the browser drops the file on
 * refresh, and replaying without it would generate from the text alone.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Clock, Coins, Image as ImageIcon, Images, Monitor, Play, RectangleHorizontal, Sparkles, Video } from "lucide-react";
import { formatCreditAmount } from "@/lib/agentic-v2/money";
import { friendlyAspect, friendlyModelName } from "@/lib/agentic-v2/media-format";
import { usageStore } from "@/lib/billing/usage-store";
import { getActiveConversationId } from "@/lib/chat/active-conversation";
import { currentScope, waitForScope } from "@/lib/chat/conversation-store-idb";
import {
  autoApproveLimitFor,
  autoApproveUnder,
  catalogEstimate,
  fetchMediaEstimate,
  mediaSendDecision,
  setAutoApproveUnder,
} from "@/lib/chat/media-estimate";
import { mediaSpecs } from "@/lib/chat/media-request-params";
import { ModelIcon } from "./model-icon";
import {
  GEN_BUTTON,
  GEN_CENTER,
  GEN_ON_ART_SOFT,
  GEN_PILL,
  GEN_PRICE_PILL,
  GenerationCard,
  GenerationCardHeader,
  GenerationSwitch,
} from "./generation-card-shell";


/* The generation-card standard (user, 2026-12-12): each setting is a frosted pill. */
function SpecChip({ icon: Icon, children, testId }) {
  return (
    <span className={GEN_PILL} data-media-cost-spec={testId}>
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
      {children}
    </span>
  );
}

export function PricePill({ quote, t }) {
  const price = quote.known ? formatCreditAmount(quote.credits) : null;
  const most = quote.known ? formatCreditAmount(quote.maxCredits) : null;
  const text = !quote.known
    ? t("chat:mediaCost.priceUnknown", "Price not available yet")
    : most && most !== price
      ? t("chat:mediaCost.aboutUpTo", "About {{price}} · up to {{max}}", { price, max: most })
      : t("chat:mediaCost.about", "About {{price}}", { price });
  return (
    <span className={`${GEN_PRICE_PILL} tabular-nums`} data-media-cost-amount>
      <Coins className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      {text}
    </span>
  );
}

function ModelPill({ id, label }) {
  const name = label || friendlyModelName(id);
  return (
    <span className={GEN_PILL} data-media-cost-spec="model" data-media-cost-model={id}>
      <ModelIcon model={{ id, label: name }} size="h-3.5 w-3.5" />
      {name}
    </span>
  );
}

/** `modelPill` replaces the model's own pill, for a card that already marks it. */
export function Specs({ quote, t, modelPill = null }) {
  /* A comparison (Compare Mode, user 2026-12-12): one pill per model it
     will ask, and nothing else — Compare sends no size or count. */
  if (quote.items?.length > 1) {
    return (
      <div className="flex flex-wrap items-center justify-center gap-2">
        {quote.items.map((item, i) => (
          <ModelPill key={`${item.model?.id ?? item.request?.model}-${i}`} id={item.model?.id || item.request?.model || ""} label={item.model?.label} />
        ))}
      </div>
    );
  }
  const specs = mediaSpecs(quote.request);
  const modelId = quote.model?.id || quote.request?.model || "";
  const modelName = quote.model?.label || friendlyModelName(modelId);
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {modelPill ?? (modelName ? (
        <span className={GEN_PILL} data-media-cost-spec="model">
          <ModelIcon model={{ id: modelId, label: modelName }} size="h-3.5 w-3.5" />
          {modelName}
        </span>
      ) : null)}
      {specs?.count > 1 ? (
        <SpecChip icon={Images} testId="count">
          {t("chat:mediaCost.images", "{{count}} images", { count: specs.count })}
        </SpecChip>
      ) : null}
      {specs?.seconds ? (
        <SpecChip icon={Clock} testId="seconds">
          {t("chat:mediaCost.seconds", "{{count}}s", { count: specs.seconds })}
        </SpecChip>
      ) : null}
      {specs?.aspect ? (
        <SpecChip icon={RectangleHorizontal} testId="aspect">
          {friendlyAspect(specs.aspect)}
        </SpecChip>
      ) : null}
      {specs?.resolution ? (
        <SpecChip icon={Monitor} testId="resolution">
          {specs.resolution}
        </SpecChip>
      ) : null}
      {specs?.quality ? (
        <SpecChip icon={Sparkles} testId="quality">
          {specs.quality}
        </SpecChip>
      ) : null}
    </div>
  );
}

/**
 * `onRemember(checked)` reports the switch so a saved card comes back with
 * it where it was. Mount one per card (key it): the switch starts from
 * `quote.remember`.
 */
export function MediaCostCard({ quote, onGenerate, onCancel, onRemember }) {
  const { t } = useTranslation("chat");
  const [remember, setRemember] = useState(Boolean(quote?.remember));
  const generateRef = useRef(null);
  const ready = Boolean(quote);
  useEffect(() => {
    if (ready) generateRef.current?.focus({ preventScroll: true });
  }, [ready]);
  if (!quote) return null;
  const toggleRemember = (checked) => {
    setRemember(checked);
    onRemember?.(checked);
  };
  const limit = quote.known ? autoApproveLimitFor(quote.maxCredits) : null;
  const spend = quote.known ? quote.credits ?? quote.maxCredits : null;
  const left = typeof quote.remaining === "number" && spend !== null ? Math.max(0, quote.remaining - spend) : null;
  const video = quote.request?.type === "video";
  const several = quote.items?.length > 1;
  const prompt = typeof quote.prompt === "string" ? quote.prompt.trim() : "";
  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };
  return (
    /* The generation-card standard (user, 2026-12-12): the brand artwork,
       an icon-tile header with the price, the prompt and settings centred,
       Cancel beside a wider brand-orange Generate, and the "don't ask
       again" choice as a switch in the footer. The footer holds only that
       choice since "More control? Open Studio" was removed (2026-12-12),
       so with no limit to offer there is no footer at all. */
    <GenerationCard
      className="mb-2.5 max-w-full"
      data-media-cost="ready"
      data-media-cost-restored={quote.restored ? "" : undefined}
      aria-label={t("mediaCost.title", "Confirm generation")}
      onKeyDown={onKeyDown}
      footer={
        limit !== null ? (
          <GenerationSwitch checked={remember} onChange={toggleRemember} inputProps={{ "data-media-cost-remember": "" }}>
            {t("mediaCost.autoApprove", "Don't ask again for under {{amount}}", { amount: formatCreditAmount(limit) })}
          </GenerationSwitch>
        ) : null
      }
    >
      <GenerationCardHeader
        icon={video ? Video : ImageIcon}
        title={video ? t("generationCard.video", "Video") : t("generationCard.image", "Image")}
        badge={<PricePill quote={quote} t={t} />}
      />
      <div className={GEN_CENTER}>
        {prompt ? (
          <p className="line-clamp-2 max-w-xl break-words text-[15px] leading-relaxed text-ink sm:text-base" data-media-cost-prompt title={prompt}>
            {prompt}
          </p>
        ) : null}
        <Specs quote={quote} t={t} />
        {left !== null ? (
          <p className={`text-xs ${GEN_ON_ART_SOFT}`} data-media-cost-left>
            {t("mediaCost.leftAfter", "{{amount}} left after this", { amount: formatCreditAmount(left) })}
          </p>
        ) : null}
        {!quote.known ? (
          <p className={`text-sm ${GEN_ON_ART_SOFT}`}>{t("mediaCost.unknown", "The price for this isn't available yet. You can still generate it.")}</p>
        ) : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
        <button type="button" onClick={onCancel} data-media-cost-cancel className={GEN_BUTTON.secondary}>
          {t("mediaCost.cancel", "Cancel")}
        </button>
        <button
          ref={generateRef}
          type="button"
          onClick={() => onGenerate(remember ? limit : null)}
          data-media-cost-generate
          className={GEN_BUTTON.primary}
        >
          {video ? <Play className="fill-current" aria-hidden /> : <Sparkles aria-hidden />}
          {video
            ? t("mediaCost.generateVideo", "Generate video")
            : several
              ? t("mediaCost.generateImages", "Generate images")
              : t("mediaCost.generateImage", "Generate image")}
        </button>
      </div>
    </GenerationCard>
  );
}

const readRemaining = () => usageStore.get()?.remaining ?? null;

/* ---- The open card, saved for this tab (user, 2026-12-12) ---------- */

const SAVED_KEY = "chat.media_cost_card";
const SAVED_VERSION = 1;

const tabStorage = () => {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
};
const tabOf = (deps) => (deps.tabStore === undefined ? tabStorage() : deps.tabStore);

/**
 * Which chat a card belongs to: the visible conversation's id, or "new"
 * for a chat that has not been created yet (its draft id is not kept
 * across a refresh, so it cannot be the key).
 *
 * ⚠️ READ IN AN EFFECT, NOT DURING RENDER. On the composer's first
 * render the published id can still be the previous chat's; the runtime
 * provider publishes the new one in a sibling effect that runs before
 * the composer's own.
 */
const activePlace = () => getActiveConversationId() || "new";

/** The sessionStorage key of a saved card, per account and per chat. */
export const savedCardKey = (scope, place) => `${SAVED_KEY}:${scope}:${place}`;

function readSavedCard(storage, key) {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const card = JSON.parse(raw);
    return card && card.v === SAVED_VERSION && card.request && typeof card.model?.id === "string" ? card : null;
  } catch {
    return null;
  }
}

function writeSavedCard(storage, key, card) {
  try {
    storage?.setItem(key, JSON.stringify(card));
  } catch {
    /* A full or blocked storage costs only the restore, never the card. */
  }
}

function dropSavedCard(storage, key) {
  try {
    storage?.removeItem(key);
  } catch {
    /* Nothing to drop. */
  }
}

const priced = (estimate, remaining) => ({
  known: estimate.known,
  credits: estimate.credits,
  maxCredits: estimate.maxCredits,
  remaining,
});

/** How long Send waits for the gateway's price before using the catalogue's. */
export const ESTIMATE_WAIT_MS = 10_000;

/**
 * The price for one request: the gateway's estimate when it knows one,
 * the model's catalogue entry otherwise — when the check fails, answers
 * "unknown", or takes longer than `waitMs`. Never rejects.
 */
export async function priceRequest({ request, model, fetchEstimate = fetchMediaEstimate, waitMs = ESTIMATE_WAIT_MS }) {
  let timer;
  const backstop = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs);
  });
  const asked = Promise.resolve()
    .then(() => fetchEstimate(request))
    .catch(() => null);
  const fetched = await Promise.race([asked, backstop]);
  clearTimeout(timer);
  return fetched?.ok && fetched.known ? fetched : catalogEstimate(model, request);
}

/**
 * The price of `request`, for a card that shows it before anything is
 * clicked: null while asking (or with no request), then what
 * priceRequest answers. Re-asked only when the request changes.
 */
export function useMediaPrice({ request, model, fetchEstimate = fetchMediaEstimate, waitMs = ESTIMATE_WAIT_MS }) {
  const key = request ? JSON.stringify(request) : null;
  const [answer, setAnswer] = useState(null);
  const live = useRef({ request, model, fetchEstimate, waitMs });
  useEffect(() => {
    live.current = { request, model, fetchEstimate, waitMs };
  });
  useEffect(() => {
    if (!key) return undefined;
    let current = true;
    const asked = live.current;
    void priceRequest(asked).then((estimate) => {
      if (current) setAnswer({ key, estimate });
    });
    return () => {
      current = false;
    };
  }, [key]);
  return answer?.key === key ? answer.estimate : null;
}

const UNKNOWN_PRICE = { ok: true, known: false, credits: null, maxCredits: null };

/**
 * Several prices as one — a comparison asks every model at once. Known
 * only when EVERY part is: a total missing a model would read as the
 * whole comparison's price and be compared to the "don't ask again"
 * limit as if it were.
 */
function totalPrice(prices) {
  if (prices.length === 1) return prices[0];
  if (!prices.every((p) => p?.known)) return UNKNOWN_PRICE;
  const sum = (pick) => prices.reduce((acc, p) => acc + pick(p), 0);
  return { ok: true, known: true, credits: sum((p) => p.credits ?? p.maxCredits), maxCredits: sum((p) => p.maxCredits) };
}

const modelRef = (model) => (model ? { id: model.id, label: model.label } : null);

const credit = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/** The price a saved card was opened with, or null when it carries none (or a broken one). */
function savedPrice(saved) {
  const price = saved?.price;
  if (!price || price.known !== true) return null;
  const maxCredits = credit(price.maxCredits);
  if (maxCredits === null) return null;
  return { ok: true, known: true, credits: credit(price.credits) ?? maxCredits, maxCredits };
}

/**
 * The composer's gate in front of a media send. `gate({request, send,
 * refuse, prompt, model, persist})` asks the gateway what `request` costs
 * (`checking` is true meanwhile; a second Send is ignored) and then calls
 * `send()` (under the "don't ask again" limit), `refuse()` (the balance
 * cannot cover it) or opens the card, which calls `send()` on Generate
 * and nothing on Cancel. Stable across renders, so the composer's submit
 * listener can hold it.
 *
 * `shownPrice`: the reader already saw this known price on the card they
 * clicked, so no second card opens; a balance that cannot cover it is
 * still refused.
 *
 * `persist: {options, mode}` saves the open card for this tab, WITH its
 * price; pass null (an upload is attached) to show it without saving it.
 *
 * A comparison passes `items: [{request, model}, …]` instead of one
 * request/model (Compare Mode, user 2026-12-12): every model is priced at
 * once, the card shows their total and one pill per model, and the total
 * is what the limit and the balance are compared against. `refuse` is
 * told `{credits, remaining}` so a refusal can say how far short it is.
 *
 * Restoring: once `restoreReady` (signed in + catalogue loaded), the
 * card saved for this account and chat is handed to `rebuild(saved)`,
 * which answers `{model, send, refuse}`, `null` (the model is gone: drop
 * it) or `undefined` (not yet: keep it). A restored card shows the price
 * it was saved with — no request — and is re-checked against the
 * balance; it is NEVER sent by itself, not even under the limit.
 *
 * `selectedModelId`: picking another model while the card is open (or
 * being priced) for the one being left ends it, as before. Changes away
 * from any other model (the selection settling after a refresh) do not.
 *
 * `reset()` ends the card AND its saved copy; `hide()` only takes it off
 * screen (Compare, leaving for another conversation: the card belongs to
 * the one being left and comes back with it).
 */
export function useMediaCostGate({
  signedIn,
  fetchEstimate = fetchMediaEstimate,
  waitMs = ESTIMATE_WAIT_MS,
  remaining = readRemaining,
  scope = currentScope,
  waitScope = waitForScope,
  storage,
  tabStore,
  place = activePlace,
  placeKey = null,
  selectedModelId = null,
  restoreReady = false,
  rebuild = null,
} = {}) {
  const [quote, setQuote] = useState(null);
  const [checking, setChecking] = useState(false);
  const live = useRef({ signedIn, fetchEstimate, waitMs, remaining, scope, waitScope, storage, tabStore, place, rebuild });
  useEffect(() => {
    live.current = { signedIn, fetchEstimate, waitMs, remaining, scope, waitScope, storage, tabStore, place, rebuild };
  });
  const pending = useRef(null);
  /* The price check in flight, if any. Replaced or cleared = its answer is ignored. */
  const check = useRef(null);
  const seq = useRef(0);

  const open = useCallback((view, ticket) => {
    pending.current = ticket;
    seq.current += 1;
    setQuote({ ...view, id: seq.current });
  }, []);

  const stopChecking = useCallback(() => {
    if (!check.current) return;
    check.current = null;
    setChecking(false);
  }, []);

  /* Cancel, Escape, Generate and a model switch all end the card, saved copy included. */
  const close = useCallback(() => {
    stopChecking();
    const ticket = pending.current;
    pending.current = null;
    if (ticket?.key) dropSavedCard(ticket.store, ticket.key);
    setQuote(null);
  }, [stopChecking]);

  const hide = useCallback(() => {
    stopChecking();
    pending.current = null;
    setQuote(null);
  }, [stopChecking]);

  /* An answer arriving after the composer has gone is dropped, never acted on. */
  useEffect(() => () => {
    check.current = null;
  }, []);

  const gate = useCallback(
    ({ request, send, refuse, prompt, model, items = null, persist = null, shownPrice = null }) => {
      if (pending.current || check.current) return;
      const deps = live.current;
      const asked = items?.length ? items : request ? [{ request, model }] : [];
      if (!deps.signedIn || !asked.length) {
        send();
        return;
      }
      if (shownPrice?.known) {
        const remainingNow = deps.remaining();
        if (mediaSendDecision({ estimate: shownPrice, remaining: remainingNow }) === "short") {
          refuse({ credits: shownPrice.maxCredits, remaining: remainingNow });
          return;
        }
        send();
        return;
      }
      const parts = asked.map((item) => ({ request: item.request, model: modelRef(item.model) }));
      const details = { request: parts[0].request, prompt, model: parts[0].model, ...(parts.length > 1 ? { items: parts } : null) };
      /* Where the card would be saved is fixed at Send, not when the price comes back. */
      const scopeAtSend = deps.scope();
      const placeAtSend = deps.place();
      /* A comparison is ended by its lineup changing (the screen calls reset), not by this rule. */
      const ticket = { modelId: parts.length > 1 ? null : details.model?.id ?? null };
      check.current = ticket;
      setChecking(true);
      const pricing = asked.map((item) =>
        priceRequest({ request: item.request, model: item.model, fetchEstimate: deps.fetchEstimate, waitMs: deps.waitMs }),
      );
      void Promise.all(pricing).then((prices) => {
        const estimate = totalPrice(prices);
        if (check.current !== ticket) return;
        check.current = null;
        setChecking(false);
        const now = live.current;
        if (!now.signedIn) return;
        const remainingNow = now.remaining();
        const decision = mediaSendDecision({ estimate, remaining: remainingNow, autoUnder: autoApproveUnder(scopeAtSend, now.storage) });
        if (decision === "short") {
          refuse({ credits: estimate.maxCredits, remaining: remainingNow });
          return;
        }
        if (decision !== "confirm") {
          send();
          return;
        }
        const opened = { send, key: null, store: null, modelId: ticket.modelId };
        if (persist && scopeAtSend && details.model) {
          opened.key = savedCardKey(scopeAtSend, placeAtSend);
          opened.store = tabOf(now);
          writeSavedCard(opened.store, opened.key, {
            v: SAVED_VERSION,
            ...details,
            price: { known: estimate.known, credits: estimate.credits, maxCredits: estimate.maxCredits },
            options: persist.options ?? null,
            mode: persist.mode ?? null,
            remember: false,
            at: Date.now(),
          });
        }
        open({ ...details, ...priced(estimate, remainingNow) }, opened);
      });
    },
    [open],
  );

  const remember = useCallback((checked) => {
    const ticket = pending.current;
    if (!ticket?.key) return;
    const saved = readSavedCard(ticket.store, ticket.key);
    if (saved) writeSavedCard(ticket.store, ticket.key, { ...saved, remember: Boolean(checked) });
  }, []);

  const generate = useCallback(
    (limit) => {
      const ticket = pending.current;
      if (!ticket) return;
      if (limit !== null) setAutoApproveUnder(live.current.scope(), limit, live.current.storage);
      /* Closed — saved copy dropped — BEFORE the send, so a second click
         or a refresh mid-send finds nothing to send again. */
      close();
      ticket.send();
    },
    [close],
  );

  const lastModel = useRef(null);
  useEffect(() => {
    if (!selectedModelId) return;
    const before = lastModel.current;
    lastModel.current = selectedModelId;
    if (!before || before === selectedModelId) return;
    if (pending.current?.modelId === before) close();
    if (check.current?.modelId === before) stopChecking();
  }, [selectedModelId, close, stopChecking]);

  useEffect(() => {
    if (!restoreReady) return undefined;
    let cancelled = false;
    const deps = live.current;
    Promise.resolve()
      .then(() => deps.scope() ?? deps.waitScope())
      .catch(() => null)
      .then((scopeNow) => {
        if (cancelled || !scopeNow || pending.current || check.current) return;
        const now = live.current;
        if (!now.signedIn || typeof now.rebuild !== "function") return;
        const store = tabOf(now);
        const key = savedCardKey(scopeNow, now.place());
        const saved = readSavedCard(store, key);
        if (!saved) return;
        const built = now.rebuild(saved);
        if (built === undefined) return;
        /* One model (Quick Chat) or the comparison's lineup, in the saved order. */
        const models = built?.models ?? (built?.model ? [built.model] : null);
        const savedParts = saved.items?.length > 1 ? saved.items : [{ request: saved.request, model: saved.model }];
        if (!models?.length || models.length !== savedParts.length) {
          dropSavedCard(store, key);
          return;
        }
        /* The price it was opened with — asking again on a refresh is the
           request the brief rules out. A card saved without one (or as
           "unknown") is priced from the catalogue, which may know it now. */
        const estimate =
          savedPrice(saved) ?? totalPrice(savedParts.map((part, i) => catalogEstimate(models[i], part.request)));
        const remainingNow = now.remaining();
        if (mediaSendDecision({ estimate, remaining: remainingNow }) === "short") {
          dropSavedCard(store, key);
          built.refuse({ credits: estimate.maxCredits, remaining: remainingNow });
          return;
        }
        const parts = savedParts.map((part, i) => ({
          request: part.request,
          model: { id: models[i].id, label: models[i].label ?? part.model?.label },
        }));
        open(
          {
            request: saved.request,
            prompt: saved.prompt,
            model: parts[0].model,
            ...(parts.length > 1 ? { items: parts } : null),
            ...priced(estimate, remainingNow),
            remember: Boolean(saved.remember),
            restored: true,
          },
          { send: built.send, key, store, modelId: parts.length > 1 ? null : models[0].id },
        );
      });
    return () => {
      cancelled = true;
    };
  }, [restoreReady, placeKey, open]);

  const card = <MediaCostCard key={quote?.id ?? "none"} quote={quote} onGenerate={generate} onCancel={close} onRemember={remember} />;
  return { gate, card, checking, showing: quote !== null, reset: close, hide };
}

/**
 * The composer's price check, for a paid generation started from inside the
 * thread (the Auto video suggestion card). The card renders above the
 * composer, so the composer owns it and publishes `ask` here; anything in
 * the thread can then ask for the same price, credit refusal and
 * "don't ask again" limit as a normal send.
 */
const MediaSendGateSlot = createContext(null);

export function MediaSendGateProvider({ children }) {
  const [entry, setEntry] = useState(null);
  const value = useMemo(() => ({ ask: entry?.ask ?? null, setEntry }), [entry]);
  return <MediaSendGateSlot.Provider value={value}>{children}</MediaSendGateSlot.Provider>;
}

export function usePublishMediaSendGate(ask) {
  const setEntry = useContext(MediaSendGateSlot)?.setEntry;
  useEffect(() => {
    if (!setEntry) return undefined;
    const entry = { ask };
    setEntry(entry);
    return () => setEntry((current) => (current === entry ? null : current));
  }, [setEntry, ask]);
}

/** `ask({prompt, model, options, mode, conversationId, send, shownPrice})`, or null when no composer is mounted. */
export function useMediaSendGate() {
  return useContext(MediaSendGateSlot)?.ask ?? null;
}
