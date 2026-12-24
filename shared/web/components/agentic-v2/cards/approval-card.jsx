"use client";

/**
 * A staged action waiting for the user (APPROVAL_REQUIRED, P0-4): any tool
 * call estimated over the user's approval threshold, or a plan.
 * Approve/Reject POSTs the decision; the harness then runs a continuation,
 * which streams into the same turn. Expired and decided cards are read-only.
 *
 * F25: the card lists exactly what will run (model, prompt, length,
 * aspect, resolution…) and has an Edit mode for prompt / length / aspect.
 * Approving with edits sends them; if the harness re-prices them to a
 * different cost (409 price_changed) the card shows the new price and asks
 * again. "Don't ask again under $X" raises the user's approval_usd
 * preference (Studio) before approving.
 *
 * Google writes (a Gmail draft, a calendar event) carry
 * `payload.always_ask` — never "don't ask again" — and `payload.editable`,
 * the only fields the editor offers: addresses as one comma-separated
 * input, times as local date and time (sent with the user's offset). Edits
 * the agent can't accept (422 invalid_edits) show as a plain note and the
 * card stays open.
 *
 * `payload.price_estimate` (deep research with no set price): the price is
 * an estimate and the call asks every time, so no "don't ask again".
 *
 * A connected app's action (tool mcp__…, always_ask) shows the app, the
 * action and its inputs as JSON; when "arguments" is editable the editor is
 * a JSON text box, Approve stays off until it parses to an object, and the
 * change goes out as edits.arguments (JSON text).
 */

import { useEffect, useState } from "react";
import { Pencil, ShieldCheck } from "lucide-react";
import { approvalParams, diffEdits, friendlyParams, draftProblem, draftValues, editableFields, isAlwaysAsk, isConnectorAction, isPriceEstimate, nextApprovalStep, parseObject, snapSeconds } from "@/lib/agentic-v2/approval-params";
import { longTaskMinutes } from "@/lib/agentic-v2/sandbox";
import { formatCreditsFromUsd } from "@/lib/agentic-v2/money";
import { useCreditsRate } from "@/lib/billing/usage-store";
import { NotEnoughCredits, useShortOfCredits } from "./not-enough-credits";
import { useCardActions } from "./card-actions";
import { AskAgain } from "./ask-again";
import { CARD_BUTTON, CardActions, CardShell, StatusBadge } from "./card-shell";
import { driverName } from "@/lib/agentic-v2/answer-meta";
import { mentionsVendor } from "@/lib/chat/redact-vendor";
import { useTranslation } from "react-i18next";
import { msgKey } from "@/lib/i18n/msg";
import { tx } from "@/lib/i18n/translate";
import { useIntlLocale } from "@/lib/i18n/use-intl-locale";

export const INVALID_EDITS = "Some of those changes can't be used. Check the email addresses and times, then try again.";
export const INVALID_INPUTS = "The app can't use those inputs. Check them and try again.";

function isExpired(expiresAt, now = Date.now()) {
  const t = expiresAt ? Date.parse(expiresAt) : NaN;
  return Number.isFinite(t) && t < now;
}

/** setTimeout's ceiling (~24.8 days); a later deadline is waited for in steps. */
const MAX_TIMER_MS = 2 ** 31 - 1;

const LABEL = {
  approved: msgKey("agents:cards.approval.status.approved", "Approved"),
  rejected: msgKey("agents:cards.approval.status.rejected", "Rejected"),
  expired: msgKey("agents:cards.approval.status.expired", "Expired"),
};
/** A long task (R3, plan §3.5): "This will take about N minutes" with Start / Not now. */
const TASK_LABEL = {
  approved: msgKey("agents:cards.approval.task.started", "Started"),
  rejected: msgKey("agents:cards.approval.task.notNow", "Not now"),
  expired: msgKey("agents:cards.approval.status.expired", "Expired"),
};
export const longTaskTitle = (minutes) =>
  tx("agents:cards.approval.task.title", { count: minutes, defaultValue_one: "This will take about {{count}} minute", defaultValue_other: "This will take about {{count}} minutes" });
export const LONG_TASK_NOTE = "It keeps going if you close this page, and you'll get a notification when it's done. You can stop it at any time.";

const INPUT = "rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink outline-none";

/** One editor per field the approval allows (Gmail draft / calendar event). */
function TypedEditor({ name, field, value, onChange }) {
  const { t } = useTranslation("agents");
  const label = field.label;
  const editAria = t("cards.approval.editField", "Edit {{field}}", { field: label.toLowerCase() });
  let control;
  if (field.kind === "json") {
    control = (
      <textarea
        aria-label={editAria}
        rows={8}
        spellCheck={false}
        value={value}
        maxLength={field.max}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} font-mono text-xs`}
      />
    );
  } else if (field.kind === "text") {
    control = <textarea aria-label={editAria} rows={5} value={value} maxLength={field.max} onChange={(e) => onChange(e.target.value)} className={INPUT} />;
  } else if (field.kind === "datetime") {
    control = <input aria-label={editAria} type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} />;
  } else {
    control = (
      <input
        aria-label={editAria}
        type="text"
        inputMode={field.kind === "list" ? "email" : undefined}
        placeholder={field.kind === "list" ? "name@example.com, other@example.com" : undefined}
        value={value}
        maxLength={field.max}
        onChange={(e) => onChange(e.target.value)}
        className={INPUT}
      />
    );
  }
  return (
    <label className="flex flex-col gap-1 text-xs text-muted" data-edit-field={name}>
      {label}
      {control}
    </label>
  );
}

/** Over this much, long text starts clamped to three lines with "Show more". */
const CLAMP_CHARS = 180;
const CLAMP_LINES = 3;

/** A long value (a prompt, a message): three lines, then "Show more". */
function ClampedValue({ param: p }) {
  const { t } = useTranslation("agents");
  const [open, setOpen] = useState(false);
  const text = String(p.value ?? "");
  const long = text.length > CLAMP_CHARS || text.split("\n").length > CLAMP_LINES;
  return (
    <dd className="min-w-0">
      <div className={`break-words whitespace-pre-wrap ${long && !open ? "line-clamp-3" : ""} ${p.edited ? "text-accent" : "text-ink"}`} data-param={p.key}>
        {text}
      </div>
      {long ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-0.5 rounded text-[11px] font-medium text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          data-testid="approval-show-more"
        >
          {open ? t("cards.approval.showLess", "Show less") : t("cards.approval.showMore", "Show more")}
        </button>
      ) : null}
    </dd>
  );
}

export function ApprovalCard({ card, turnId }) {
  const { t } = useTranslation("agents");
  const locale = useIntlLocale();
  const { decide, setApprovalLimit } = useCardActions();
  const rate = useCreditsRate();
  // ⚠️ Not toFixed(2): a $0.004 action read "$0.00", as if it were free (R11).
  const usd = (n) => formatCreditsFromUsd(n, rate);
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [repriced, setRepriced] = useState(null); // {cost_usd} after a 409 price_changed
  const [dontAsk, setDontAsk] = useState(false);
  const [error, setError] = useState(null);
  const [invalid, setInvalid] = useState(null); // the agent refused the edits (422)
  // The agent said this request can't be decided any more: "expired" (410) | "approval_not_found" (404).
  const [lapsed, setLapsed] = useState(null);
  const d = card.data || {};
  const taskMinutes = longTaskMinutes(d);
  const statusLabel = (state) => ((taskMinutes ? TASK_LABEL : LABEL)[state] ? t((taskMinutes ? TASK_LABEL : LABEL)[state]) : null) || state;
  // A long task is always asked about, and has nothing to edit.
  const alwaysAsk = isAlwaysAsk(d) || isConnectorAction(d) || isPriceEstimate(d) || Boolean(taskMinutes);
  const appAction = isConnectorAction(d);
  const decided = d.status === "resolved" || d.status === "deciding" ? d.decision : card.state || null;
  /* ⚠️ "Expired" used to be worked out only when the card rendered, so a card
     left open past its deadline kept a live Approve button, and pressing it
     ended in a 410 shown far from the card. A timer re-renders at the
     deadline, and the agent's own refusal (`lapsed`) counts too. */
  const [tick, setTick] = useState(0);
  const deadline = d.expires_at ? Date.parse(d.expires_at) : NaN;
  useEffect(() => {
    if (decided || !Number.isFinite(deadline)) return undefined;
    const wait = deadline - Date.now();
    if (wait <= 0) return undefined;
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(wait + 250, MAX_TIMER_MS));
    return () => clearTimeout(id);
  }, [deadline, decided, tick]);
  const expired = !decided && (Boolean(lapsed) || isExpired(d.expires_at));
  const costValue = repriced ? repriced.cost_usd : d.cost_usd;
  const cost = usd(costValue);
  const preview = d.payload?.preview || null; // never the internal tool name
  const params = approvalParams(d);
  const fields = taskMinutes ? {} : editableFields(d);
  const canEdit = Object.keys(fields).length > 0;
  const limitStep = setApprovalLimit && !alwaysAsk ? nextApprovalStep(costValue) : null;
  const values = draft || draftValues(fields);
  const typed = Object.keys(fields).filter((k) => fields[k].kind);
  // An edited draft that isn't valid (empty or not-allowed length, empty prompt) can't be approved.
  const problem = draft ? draftProblem(fields, draft) : null;
  const edits = draft && !problem ? diffEdits(fields, draft) : null;
  const snapLength = () => {
    if (!draft || !fields.seconds) return;
    const snapped = snapSeconds(fields.seconds, draft.seconds);
    if (snapped !== null && snapped !== draft.seconds) setDraft({ ...draft, seconds: snapped });
  };
  const editedValue = (key, v) => (fields[key]?.kind === "json" ? JSON.stringify(parseObject(v), null, 2) : key === "seconds" ? `${v}s` : Array.isArray(v) ? v.join(", ") : fields[key]?.kind === "datetime" ? new Date(v).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : String(v));
  const merged = params.map((p) => (edits && edits[p.key] !== undefined ? { ...p, value: editedValue(p.key, edits[p.key]), edited: true } : p));
  for (const key of typed) {
    // A field that was empty and now has a value (a Cc added, say) is shown too.
    if (edits && edits[key] !== undefined && !merged.some((p) => p.key === key)) merged.push({ key, label: fields[key].label, value: editedValue(key, edits[key]), edited: true, multiline: fields[key].kind === "text" });
  }
  // Only meaningful values, in plain words (no "Size 720x720" or "Audio Off").
  const shown = taskMinutes ? [] : friendlyParams(merged).map((p) => (p.key === "model" && mentionsVendor(p.value) ? { ...p, value: driverName(p.value) } : p));
  const shortOfCost = useShortOfCredits(costValue);
  const short = !decided && !expired && shortOfCost;
  const status = decided ? <StatusBadge tone={decided === "approved" ? "success" : "neutral"}>{statusLabel(decided)}</StatusBadge> : expired ? <StatusBadge>{t("cards.approval.status.expired", "Expired")}</StatusBadge> : null;

  async function choose(decision) {
    setBusy(decision);
    setError(null);
    setInvalid(null);
    try {
      if (decision === "approved" && dontAsk && limitStep) {
        try {
          await setApprovalLimit(limitStep);
        } catch {
          setError(t("cards.approval.limitSaveFailed", "Couldn't save that setting; approving this one anyway."));
        }
      }
      const aid = d.approval_id || card.id;
      const opts = {};
      if (decision === "approved" && edits) opts.edits = edits;
      // A re-priced request goes through only when the approve confirms the price shown.
      if (decision === "approved" && repriced) opts.expectedCostUsd = repriced.cost_usd;
      const out = Object.keys(opts).length ? await decide(card.run_id, aid, decision, opts) : await decide(card.run_id, aid, decision);
      if (out?.expired) {
        setLapsed(out.expired);
        setEditing(false);
      } else if (out?.price_changed !== undefined) {
        setRepriced({ cost_usd: out.price_changed });
        setEditing(false);
      } else if (out?.invalid_edits !== undefined) {
        setInvalid(appAction ? INVALID_INPUTS : out.invalid_edits || INVALID_EDITS);
        setEditing(true);
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <CardShell
      kind="approval"
      data-approval-state={decided || (expired ? "expired" : "pending")}
      icon={ShieldCheck}
      title={taskMinutes ? longTaskTitle(taskMinutes) : d.title || t("cards.approval.title", "Approve this step?")}
      subtitle={preview || (taskMinutes && d.title) ? <span className="break-words">{preview || d.title}</span> : null}
      badge={
        cost || status ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {cost ? (
              <span
                data-testid="approval-cost"
                title={repriced ? t("cards.approval.newPrice", "New price") : t("cards.approval.estimatedCost", "Estimated cost")}
                className="inline-flex items-center rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-accent"
              >
                {repriced ? <span className="mr-1 font-medium">{t("cards.approval.newPrice", "New price")}</span> : <span className="sr-only">{t("cards.approval.estimatedCost", "Estimated cost")}</span>}{" "}
                {cost}
              </span>
            ) : null}
            {status}
          </div>
        ) : null
      }
    >
      <div className="pl-7">
        <div className="min-w-0">
          {taskMinutes && !decided && !expired ? (
            <p className="mt-1 text-sm text-muted" data-testid="long-task-note">
              {LONG_TASK_NOTE}
            </p>
          ) : null}
          {repriced && !decided ? (
            <p className="mt-1 text-sm text-accent" data-testid="price-changed" role="status">
              {t("cards.approval.priceChanged", "Your changes changed the price to {{price}}. Approve again?", { price: cost ?? t("cards.approval.newAmount", "a new amount") })}
            </p>
          ) : null}

          {editing && !decided && !expired ? (
            <div className="mt-3 flex flex-col gap-2" data-testid="approval-editor">
              {typed.map((key) => (
                <TypedEditor key={key} name={key} field={fields[key]} value={values[key] ?? ""} onChange={(v) => setDraft({ ...values, [key]: v })} />
              ))}
              {fields.prompt ? (
                <label className="flex flex-col gap-1 text-xs text-muted">
                  {t("cards.approval.prompt", "Prompt")}
                  <textarea
                    aria-label={t("cards.approval.editPrompt", "Edit prompt")}
                    rows={3}
                    value={values.prompt}
                    onChange={(e) => setDraft({ ...values, prompt: e.target.value })}
                    className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink outline-none"
                  />
                </label>
              ) : null}
              <div className="flex flex-wrap gap-3">
                {fields.seconds ? (
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    {t("cards.approval.length", "Length (s)")}
                    <input
                      aria-label={t("cards.approval.editLength", "Edit length")}
                      type="number"
                      min={fields.seconds.min}
                      max={fields.seconds.max}
                      list={fields.seconds.allowed ? `lengths-${card.id}` : undefined}
                      value={values.seconds}
                      onChange={(e) => setDraft({ ...values, seconds: e.target.value === "" ? "" : Math.round(Number(e.target.value)) })}
                      onBlur={snapLength}
                      className="w-16 rounded-lg border border-line bg-canvas px-2 py-1 text-sm text-ink outline-none"
                    />
                    {fields.seconds.allowed ? (
                      <datalist id={`lengths-${card.id}`}>
                        {fields.seconds.allowed.map((n) => (
                          <option key={n} value={n} />
                        ))}
                      </datalist>
                    ) : null}
                  </label>
                ) : null}
                {fields.aspect ? (
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    {t("cards.approval.aspect", "Aspect")}
                    <select aria-label={t("cards.approval.editAspect", "Edit aspect")} value={values.aspect} onChange={(e) => setDraft({ ...values, aspect: e.target.value })} className="rounded-lg border border-line bg-canvas px-1.5 py-1 text-sm text-ink">
                      {fields.aspect.options.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              {problem ? <p className="text-sm text-danger" data-testid="approval-problem">{problem}</p> : null}
            </div>
          ) : shown.length ? (
            <dl className="mt-1 grid grid-cols-[minmax(4.5rem,auto),1fr] gap-x-4 gap-y-1.5 rounded-xl bg-canvas px-3 py-2.5 text-xs" data-testid="approval-params">
              {shown.map((p) => (
                <div key={p.key} className="contents">
                  <dt className="text-faint">{p.label}</dt>
                  {p.clamp ? (
                    <ClampedValue param={p} />
                  ) : (
                    <dd className={`min-w-0 break-words ${p.multiline ? "max-h-40 overflow-y-auto whitespace-pre-wrap" : ""} ${p.mono ? "font-mono" : ""} ${p.edited ? "text-accent" : "text-ink"}`} data-param={p.key}>
                      {p.value}
                    </dd>
                  )}
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
      <CardActions>
        {decided ? (
          <>
            <span className="text-sm font-medium text-muted">
              {statusLabel(decided)}
              {d.status === "deciding" ? "…" : ""}
            </span>
            {decided === "expired" ? <AskAgain turnId={turnId} /> : null}
          </>
        ) : expired ? (
          <>
            <span role="status" className="text-sm font-medium text-faint" data-testid="approval-lapsed">
              {lapsed === "approval_not_found" ? t("cards.approval.gone", "This request is no longer available. Ask again to get a fresh one.") : t("cards.approval.expired", "This request expired. Ask again.")}
            </span>
            <AskAgain turnId={turnId} />
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={Boolean(busy) || Boolean(problem) || short}
              onClick={() => choose("approved")}
              className={CARD_BUTTON.primary}
            >
              {taskMinutes ? (busy === "approved" ? t("cards.approval.task.starting", "Starting…") : t("cards.approval.task.start", "Start")) : busy === "approved" ? t("cards.approval.approving", "Approving…") : edits ? t("cards.approval.approveWithChanges", "Approve with changes") : repriced ? t("cards.approval.approveNewPrice", "Approve new price") : t("cards.approval.approve", "Approve")}
            </button>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => choose("rejected")}
              className={CARD_BUTTON.secondary}
            >
              {taskMinutes ? t("cards.approval.task.notNow", "Not now") : busy === "rejected" ? t("cards.approval.rejecting", "Rejecting…") : t("cards.approval.reject", "Reject")}
            </button>
            {canEdit ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  // "Done" snaps a typed length to one the model allows.
                  if (editing) snapLength();
                  setEditing((v) => !v);
                }}
                aria-pressed={editing}
                className={CARD_BUTTON.ghost}
              >
                <Pencil className="h-3 w-3" aria-hidden /> {editing ? t("common:actions.done", "Done") : t("common:actions.edit", "Edit")}
              </button>
            ) : null}
            {limitStep && !edits && !repriced ? (
              <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted">
                <input type="checkbox" checked={dontAsk} onChange={(e) => setDontAsk(e.target.checked)} aria-label={t("cards.approval.dontAskUnder", "Don't ask again under {{amount}}", { amount: usd(limitStep) })} />
                {t("cards.approval.dontAskUnder", "Don't ask again under {{amount}}", { amount: usd(limitStep) })}
              </label>
            ) : null}
          </>
        )}
      </CardActions>
      {short ? <NotEnoughCredits /> : null}
      {problem && !editing && !decided && !expired ? <p className="mt-3 text-sm text-danger">{problem}</p> : null}
      {invalid && !decided && !expired ? (
        <p className="mt-3 text-sm text-danger" role="alert" data-testid="approval-invalid">
          {invalid === INVALID_INPUTS ? t("cards.approval.invalidInputs", "The app can't use those inputs. Check them and try again.") : invalid === INVALID_EDITS ? t("cards.approval.invalidEdits", "Some of those changes can't be used. Check the email addresses and times, then try again.") : invalid}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
    </CardShell>
  );
}
