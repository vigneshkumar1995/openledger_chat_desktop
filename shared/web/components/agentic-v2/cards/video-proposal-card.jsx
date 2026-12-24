"use client";

/**
 * A video the agent proposes but does not start (videos are always
 * approval-gated: they cost real money). Generate → BFF /video (harness
 * /video/create + the Studio video-jobs ledger, so the poll worker can
 * finish it if the tab closes) → poll status → play through the existing
 * /api/video?id=… relay.
 *
 * The card follows the page theme and sits on the app's warm brand artwork
 * (the cream / ember pair the Classic Chat generation cards use, see
 * components/chat/generation-card-shell.jsx), with frosted panels on top.
 * A header row (brand video icon tile, the title, the price or a status
 * pill), then, centred, one plain line of the prompt and the settings as
 * pills ending in Edit, and Cancel / a brand-orange Generate Video. A video
 * never starts without Generate (the auto-start switch was removed 2026-12-15). No preview picture (the
 * user removed it 2026-12-12; the source picture still goes with Generate).
 * While the video is made the arcade loader shows above the settings, and
 * the finished video plays there. Short of the price, Cancel / Generate and
 * give way to a prominent "Not enough credits" panel with Top up. The full prompt is only in the Edit dialog, which renders
 * OUTSIDE the stage so it keeps the page's theme. Edit (R1 M4) changes the prompt,
 * length, shape and quality inside the proposal's `limits`; the model is never
 * the user's pick, it follows the settings (changeVideoSetting). The card and
 * the dialog show one exact price, never a range (owner, 2026-12-14); the most
 * a fallback may cost goes to the harness as a hidden ceiling. An edited create
 * carries `edited: true` so Studio re-checks the values against the limits. Once started, the line goes and
 * the card keeps its chips and progress, and names the model that really made
 * the video, with its price, when the harness fell back to another. A failed
 * job can move on to the next model of the proposal's ladder ("Try another model").
 *
 * The harness starts one job per proposal + start model: a repeat create
 * (reload, second tab) returns the same job (`deduped`), and one still
 * starting elsewhere is 409 video_in_progress, so the card waits
 * ("Already starting…") and asks again instead of failing.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Coins, MonitorPlay, PenLine, Pencil, Play, RectangleHorizontal, Video, Volume2 } from "lucide-react";
import { MediaProgressCard } from "@/components/chat/media-progress-card";
import { FailedVideoNote } from "@/components/chat/failed-video-note";
import {
  GEN_BUTTON,
  GEN_CARD_BODY,
  GEN_CARD_FRAME,
  GEN_CENTER,
  GEN_ON_ART_SOFT,
  GEN_PILL,
  GEN_PRICE_PILL,
  GenerationArtwork,
  GenerationCardHeader,
  GenerationErrorLine,
  GenerationStatusPill,
} from "@/components/chat/generation-card-shell";
import {
  clampVideoEdits,
  ladderOf,
  limitsFor,
  nextModel,
  priceFor,
  proposalIdOf,
  usd,
  VIDEO_LOAD_BUDGET_MS,
  VIDEO_LOAD_MAX_TRIES,
  videoModelName,
  videoFallback,
  videoPrices,
  videoRequest,
  videoRetryDelayMs,
} from "@/lib/agentic-v2/video-proposal";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { changeVideoSetting, videoEditChoices, videoEditError } from "@/lib/agentic-v2/video-edit";
import { driverName } from "@/lib/agentic-v2/answer-meta";
import { mentionsVendor } from "@/lib/chat/redact-vendor";
import { friendlyModelName, videoChips, videoSummary, videoTitle } from "@/lib/agentic-v2/media-format";
import { Dropdown } from "../dropdown";
import { Modal } from "../modal";
import { useCardActions } from "./card-actions";
import { CARD_BUTTON } from "./card-shell";
import { MediaResultActions } from "@/components/chat/media-result-actions";
import { AskAgain } from "./ask-again";
import { Trans, useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { noteSpendUsd, useCreditsRate } from "@/lib/billing/usage-store";
/* Keeps a rendering video on the leave warning (Log out, tab close / reload) after this card unmounts. */
import { endAgenticVideo, releaseAgenticVideo, trackAgenticVideo } from "@/lib/agentic-v2/background-videos";
import { NotEnoughCredits, useShortOfCredits } from "./not-enough-credits";

export const POLL_MS = 5000;
/** Failed status checks in a row (backoff doubles up to a minute) before the card asks Studio's ledger and slows to one check a minute. */
export const MAX_POLL_ERRORS = 6;
export const SLOW_POLL_MS = 60_000;
/** After this the card checks once a minute; after MAX_WATCH_MS it stops and the video finishes in the background (Library). */
export const MAX_POLL_MS = 30 * 60_000;
export const MAX_WATCH_MS = 3 * 3600_000;
/** Waits before each try at finding a started video again after a reload. */
const RESUME_RETRY_MS = [0, 2000, 5000];
const IN_PROGRESS_RETRY_MS = 2000;
const DONE = new Set(["completed", "succeeded"]);
const FAILED = new Set(["failed", "error", "cancelled", "canceled", "expired", "refused"]);
/** A job that ran and ended without a video (not one refused before it started or one that expired). */
const JOB_FAILED = new Set(["failed", "error", "cancelled", "canceled"]);

const librarySrc = (assetId) => (assetId ? `/api/agentic/v2/assets/${encodeURIComponent(assetId)}` : null);
const gatewaySrc = (videoId) => (videoId ? `/api/video?id=${encodeURIComponent(videoId)}` : null);

/** The library copy when Studio saved one (it outlives the provider's file), else the gateway's. */
export function doneVideoSrc(job) {
  return librarySrc(job?.asset_id) || gatewaySrc(job?.video_id);
}

/** A failed job → one plain sentence for the card. */
export function videoFailureText(job) {
  const status = job?.status;
  if (status === "expired") return tx("agents:cards.videoProposal.expired", "The video took too long and expired. Try again.");
  if (status === "cancelled" || status === "canceled") return tx("agents:cards.videoProposal.cancelled", "The video was cancelled.");
  const failed = tx("agents:cards.videoProposal.failed", "The video failed.");
  return job?.error ? friendlyError(job.error, failed) : failed;
}

/** A saved state may be a string or an entry `{state, ...}`. */
const stateName = (state) => (state && typeof state === "object" ? state.state : state);

/** The saved entry: a reloaded card has it as `state_entry` (its `state` is then just the name). */
const savedEntry = (card) => (card.state_entry && typeof card.state_entry === "object" ? card.state_entry : card.state && typeof card.state === "object" ? card.state : {});

/** The length, shape and quality the user picked, saved with the state so a reload shows them (on-device chats; Studio keeps only the state). */
const chosen = ({ seconds, aspect, resolution }) => ({ seconds, aspect, resolution });

/** The picks a saved entry actually carries (a synced one may have none). */
function savedChoice(entry) {
  const { seconds, aspect, resolution } = chosen(entry);
  return {
    ...(Number(seconds) > 0 ? { seconds: Number(seconds) } : {}),
    ...(typeof aspect === "string" && aspect ? { aspect } : {}),
    ...(typeof resolution === "string" && resolution ? { resolution } : {}),
  };
}

const choiceKey = (c) => [c.seconds, c.aspect, c.resolution].join("|");

/**
 * A card already acted on is final: once a video was started (in this or an
 * earlier session) Generate is never offered again — that would bill twice.
 */
function initialPhase(state) {
  const s = stateName(state);
  if (s === "skipped" || s === "dismissed" || s === "rejected") return "skipped";
  if (s === "approved" || s === "done" || s === "started") return "started";
  return "offered";
}

function modelLabel(model) {
  const label = videoModelName(model);
  return mentionsVendor(label) ? driverName(model) : label;
}

/** Length, shape, quality, model (and sound when it is on), in plain words; an edited card says so on its length. */
function chipsFor(values, model, audio, t, edited = false) {
  const name = modelLabel(model);
  const base = videoChips({ seconds: values.seconds, aspect: values.aspect, resolution: values.resolution });
  const marked = edited && base[0]?.key === "seconds" ? [{ ...base[0], value: t("agents:cards.videoProposal.chips.edited", "Edited · {{value}}", { value: base[0].value }) }, ...base.slice(1)] : base;
  return [
    ...(name ? [{ key: "model", value: name }] : []),
    ...(edited && marked === base ? [{ key: "edited", value: t("agents:cards.videoProposal.chips.editedOnly", "Edited") }] : []),
    ...marked,
    ...(audio === true ? [{ key: "audio", value: t("agents:cards.videoProposal.chips.audio", "Audio") }] : []),
  ];
}

/** What the started job says it is making; the card's own values fill anything it leaves out. */
function madeValues(job, values) {
  if (!job) return values;
  return {
    seconds: Number(job.seconds) > 0 ? Number(job.seconds) : values.seconds,
    aspect: typeof job.aspect === "string" && job.aspect ? job.aspect : values.aspect,
    resolution: typeof job.resolution === "string" && job.resolution ? job.resolution : values.resolution,
  };
}

/** The ledger's facts about a job (length, shape, quality, model), only those it actually has. */
function ledgerFacts(found) {
  return Object.fromEntries(["seconds", "aspect", "resolution", "model"].filter((k) => found?.[k] != null && found[k] !== "").map((k) => [k, found[k]]));
}

/** Each setting's icon in the row. */
const CHIP_ICONS = { model: Video, seconds: Clock, aspect: RectangleHorizontal, resolution: MonitorPlay, audio: Volume2, edited: PenLine };

/*
 * This card is the generation-card standard (user, 2026-12-12): its frame,
 * artwork, buttons, pills and switch live in
 * components/chat/generation-card-shell.jsx, shared with every other image
 * and video card. Secondary text on the artwork is ink at 75%.
 */
const ON_ART_SOFT = GEN_ON_ART_SOFT;

/**
 * Download / Share at the end of the finished video's info row. Styled as
 * part of that row, not as buttons on top of it: no fill, the row's soft ink,
 * and 14 px icons like the setting icons beside them (the [&_svg] size beats
 * the h-4 the shared buttons put on their icons). A faint wash on hover.
 */
const VIDEO_ACTION = `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${ON_ART_SOFT} transition hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none [&_svg]:h-3.5 [&_svg]:w-3.5`;

/**
 * The settings, ending with Edit: "pills" while the video is offered (each
 * setting in its own rounded pill, Edit a dashed one), "meta" once it is
 * started or done (a quiet icon + words line under the video).
 */
function Chips({ chips, onEdit, variant = "meta", align = "center" }) {
  const { t } = useTranslation("agents");
  if (!chips.length && !onEdit) return null;
  const pills = variant === "pills";
  return (
    <ul className={pills ? "flex flex-wrap items-center justify-center gap-2" : `flex min-w-0 flex-wrap items-center ${align === "start" ? "justify-start" : "justify-center"} gap-x-3 gap-y-1 text-xs ${ON_ART_SOFT}`} aria-label={t("cards.videoProposal.chips.aria", "Video settings")} data-testid="video-chips" data-variant={variant}>
      {chips.map((c) => {
        const Icon = CHIP_ICONS[c.key];
        return (
          <li key={c.key} className={pills ? GEN_PILL : "inline-flex items-center gap-1.5"}>
            {Icon ? <Icon className={`h-3.5 w-3.5 shrink-0 ${pills ? "text-muted" : ""}`} aria-hidden /> : null}
            <span data-chip={c.key}>{c.value}</span>
          </li>
        );
      })}
      {onEdit ? (
        <li className="inline-flex items-center">
          {/* Orange edge and pencil, ink words: brand orange text is too faint on the cream artwork. */}
          <button
            type="button"
            onClick={onEdit}
            aria-label={t("cards.videoProposal.editAria", "Edit the video")}
            className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-brand/60 px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none"
            data-testid="video-edit"
          >
            <Pencil className="h-3.5 w-3.5 text-brand" aria-hidden /> {t("common:actions.edit", "Edit")}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/**
 * {price, max} for the values, starting from `model` (null = the ladder's
 * first): `price` is the one the card and the Edit dialog show, `max` only
 * the hidden ceiling. A model outside the ladder (any other model with
 * limits, R1 M4) is priced on its own.
 */
export function pricesFrom(d, values, model) {
  const ladder = ladderOf(d);
  const rung = model ? ladder.indexOf(model) : 0;
  if (rung >= 0) return videoPrices(d, values, rung);
  return { price: priceFor(d, model, clampVideoEdits(d, values, model)), max: null };
}

/** A setting's value in plain words ("30 s", "1080p"). */
const settingText = (t, key, value) => (key === "seconds" ? t("cards.videoProposal.edit.secondsShort", "{{n}} s", { n: value }) : String(value));

/** The sentence for a changeVideoSetting note. */
function editNoteText(t, note) {
  const model = friendlyModelName(note.model) || note.model;
  const value = settingText(t, note.key, note.value);
  if (note.kind === "switched") return t("cards.videoProposal.edit.switched", "Switched to {{model}} for {{value}}", { model, value });
  if (note.max) return t("cards.videoProposal.edit.topsOut", "{{model}} tops out at {{value}}", { model, value });
  return t("cards.videoProposal.edit.notOffered", "{{model}} doesn't offer {{wanted}}, so it's set to {{value}}", { model, value, wanted: settingText(t, note.key, note.wanted) });
}

function EditNote({ note, className, testId }) {
  const { t } = useTranslation("agents");
  if (!note) return null;
  return (
    <p role="status" className={className} data-testid={testId} data-note={note.kind}>
      {editNoteText(t, note)}
    </p>
  );
}

/**
 * Length and quality offer what any model can make. A change moves to the
 * first model in lane priority that makes it exactly, and says so; when none
 * does, the value snaps into the current model, also with a note. There is no
 * model picker (owner, 2026-12-14).
 */
function EditDialog({ data, values, model, rate, onSave, onClose }) {
  const { t } = useTranslation("agents");
  const choices = videoEditChoices(data);
  const [draftModel, setDraftModel] = useState(model);
  const lim = limitsFor(data, draftModel);
  const [draft, setDraft] = useState(values);
  const [note, setNote] = useState(null);
  const [error, setError] = useState(null);
  const putSetting = (key) => (v) => {
    setError(null);
    const next = changeVideoSetting(data, { values: { ...draft, [key]: key === "seconds" ? Number(v) : v }, model: draftModel, key });
    setDraftModel(next.model);
    setDraft(next.values);
    setNote(next.note);
  };
  const putPrompt = (prompt) => {
    setError(null);
    setDraft((d) => ({ ...d, prompt }));
  };
  const { price } = pricesFrom(data, clampVideoEdits(data, draft, draftModel), draftModel === ladderOf(data)[0] ? null : draftModel);
  const save = () => {
    const problem = videoEditError(draft);
    if (problem) return setError(problem);
    onSave(clampVideoEdits(data, draft, draftModel), draftModel, note);
  };
  return (
    <Modal title={t("cards.videoProposal.edit.title", "Edit video")} onClose={onClose} testId="video-edit-dialog">
      <div className="flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">{t("cards.videoProposal.edit.prompt", "Prompt")}</span>
          <textarea
            className="min-h-32 w-full resize-y rounded-xl border border-line bg-canvas px-3.5 py-3 text-sm leading-6 text-ink outline-none transition-colors hover:border-line-strong focus:border-line-strong"
            value={draft.prompt || ""}
            onChange={(e) => putPrompt(e.target.value)}
            aria-label={t("cards.videoProposal.edit.prompt", "Prompt")}
            data-testid="video-edit-prompt"
          />
        </label>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2">
          <Dropdown label={t("cards.videoProposal.edit.duration", "Duration")} value={draft.seconds} options={choices.durations} format={(n) => t("cards.videoProposal.edit.seconds", "{{n}} seconds", { n })} onChange={putSetting("seconds")} testId="video-edit-seconds" />
          <Dropdown label={t("cards.videoProposal.edit.aspect", "Aspect ratio")} value={draft.aspect} options={lim.aspects} onChange={putSetting("aspect")} testId="video-edit-aspect" />
          <Dropdown label={t("cards.videoProposal.edit.resolution", "Resolution")} value={draft.resolution} options={choices.resolutions} onChange={putSetting("resolution")} testId="video-edit-resolution" />
        </div>
        <EditNote note={note} className="-mt-2 text-sm text-ink" testId="video-edit-note" />
        {error ? (
          <p role="alert" className="-mt-2 text-sm text-danger" data-testid="video-edit-error">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          {price !== null ? (
            <p className="inline-flex items-center gap-1.5 text-sm text-muted" data-testid="video-edit-price">
              <Coins className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              <span>
                <Trans t={t} i18nKey="cards.videoProposal.edit.price" defaults="Price: <b>{{price}}</b>" values={{ price: usd(price, rate) }} components={{ b: <span className="font-semibold tabular-nums text-ink" /> }} />
              </span>
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:flex">
            <button type="button" className="h-10 rounded-xl border border-line bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-selected" onClick={onClose}>
              {t("common:actions.cancel", "Cancel")}
            </button>
            <button type="button" className="h-10 rounded-xl bg-accent px-6 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-hover" onClick={save} data-testid="video-edit-save">
              {t("common:actions.save", "Save")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** The model that really made (or is making) the video when the harness fell back from the one asked for, and the job's own price. */
function FallbackNote({ fallback, done, rate }) {
  const { t } = useTranslation("agents");
  const names = { wanted: modelLabel(fallback.wanted), model: modelLabel(fallback.model) };
  const line = done
    ? t("cards.videoProposal.fallback.made", "{{wanted}} was unavailable, so {{model}} made this", names)
    : t("cards.videoProposal.fallback.making", "{{wanted}} was unavailable, so {{model}} is making this", names);
  return (
    <p className={`text-xs ${ON_ART_SOFT}`} role="status" data-testid="video-fallback">
      {line}
      {fallback.priceUsd !== null ? (
        <>
          {" · "}
          <span className="tabular-nums" data-testid="video-fallback-price">
            {usd(fallback.priceUsd, rate)}
          </span>
        </>
      ) : null}
    </p>
  );
}

/* eslint-disable react-hooks/purity -- Date.now() runs only inside the async poll/start/resume handlers, never during render */
export function VideoProposalCard({ card, turnId }) {
  const { t } = useTranslation("agents");
  const { createVideo, videoStatus, videoJob, setCardState } = useCardActions();
  const rate = useCreditsRate();
  // The proposal id may be only the card's own id (a card restored from history): every read below goes through d.
  const data = card.data;
  const proposalId = proposalIdOf(card);
  const d = useMemo(() => {
    const base = data || {};
    return proposalId && base.proposal_id !== proposalId ? { ...base, proposal_id: proposalId } : base;
  }, [data, proposalId]);
  const ladder = ladderOf(d);
  const [job, setJob] = useState(null); // {video_id, status, progress, error, model?, deduped?}
  // offered|starting|running|done|failed|gone|skipped|started|lapsed (started = generated in an earlier session;
  // lapsed = the offer can't be started any more, see `lapse`)
  const [phase, setPhase] = useState(() => initialPhase(card.state));
  // The finished video's source once it plays (DoneVideo reports it): Download / Share sit in the info row.
  const [playableSrc, setPlayableSrc] = useState(null);
  // Why a lapsed card can't start: "expired" (the agent no longer has the proposal) | "missing" (the card has no proposal id).
  const [lapse, setLapse] = useState(null);
  const [values, setValues] = useState(() => clampVideoEdits(d, savedChoice(savedEntry(card)), ladder[0]));
  const [userEdited, setUserEdited] = useState(false);
  const userEditedRef = useRef(false);
  const [startModel, setStartModel] = useState(null);
  // The model the last Edit moved to for its settings; null = the ladder's first.
  const [autoModel, setAutoModel] = useState(null);
  // The last Edit's model switch or snapped value, shown on the card until the next Save.
  const [editNote, setEditNote] = useState(null);
  const [alreadyStarting, setAlreadyStarting] = useState(false);
  const [editing, setEditing] = useState(false);
  const save = (next) => setCardState?.(card, next);
  const timer = useRef(null);
  const alive = useRef(true);
  const errors = useRef(0);
  const startedAt = useRef(0);
  const resumed = useRef(false);
  const watchedId = useRef(null);
  const checking = useRef(false);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  // The price this card showed for the video it started in this page; null = not started here (its charge is not new).
  const quotedUsd = useRef(null);

  // Unmounted: no poll may set state or schedule another one.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      // Left mid-render: the background tracker follows the video from here (a no-op for one that ended).
      if (watchedId.current) releaseAgenticVideo(watchedId.current);
    };
  }, []);

  const later = (fn, ms) => {
    if (alive.current) timer.current = setTimeout(fn, ms);
  };

  // The saved state can arrive after mount (history loaded late): a final one wins.
  const savedPhase = initialPhase(card.state);
  if (savedPhase !== "offered" && phase === "offered") setPhase(savedPhase);
  // So do the picks saved with it, unless the user has edited this card here.
  const saved = savedChoice(savedEntry(card));
  const [seenSaved, setSeenSaved] = useState(() => choiceKey(saved));
  if (choiceKey(saved) !== seenSaved) {
    setSeenSaved(choiceKey(saved));
    if (!userEdited) setValues((v) => clampVideoEdits(d, { ...v, ...saved }, ladder[0]));
  }

  function finish(videoId, facts) {
    endAgenticVideo(videoId);
    save({ state: "done", video_id: videoId, ...chosen(values) });
    const ranAt = typeof facts?.price_usd === "number" && Number.isFinite(facts.price_usd) && facts.price_usd >= 0 ? facts.price_usd : null;
    const startedHere = quotedUsd.current !== null;
    noteSpendUsd(typeof facts?.cost_usd === "number" ? facts.cost_usd : startedHere ? (ranAt ?? quotedUsd.current) : 0);
    setPhase("done");
  }

  /** Studio's ledger, which its own worker completes (with the library copy) even when the card's checks fail. True when it settled the card. */
  async function settledByLedger(videoId) {
    if (!videoJob || !d.proposal_id) return false;
    const found = await videoJob(d.proposal_id).catch(() => null);
    if (!alive.current || !found) return false;
    const current = found.video_id || videoId;
    if (DONE.has(found.status)) {
      setJob((j) => ({ ...j, video_id: current, asset_id: found.asset_id || null, status: found.status }));
      finish(current, found);
      return true;
    }
    if (FAILED.has(found.status)) {
      endAgenticVideo(videoId);
      endAgenticVideo(current);
      setJob((j) => ({ ...j, video_id: current, status: found.status, error: videoFailureText({ status: found.status }) }));
      setPhase("failed");
      return true;
    }
    return false;
  }

  async function poll(videoId) {
    if (!alive.current) return;
    watchedId.current = videoId;
    const watched = startedAt.current ? Date.now() - startedAt.current : 0;
    // A job stuck in one state is left to finish in the background (Library).
    if (watched > MAX_WATCH_MS) return setPhase("started");
    const slow = watched > MAX_POLL_MS;
    if (slow) setPhase("started");
    checking.current = true;
    try {
      const st = await videoStatus(videoId);
      checking.current = false;
      if (!alive.current) return;
      errors.current = 0;
      // A failed render retried on the next model comes back under a new id: follow it from here on.
      const current = typeof st?.video_id === "string" && st.video_id ? st.video_id : videoId;
      if (current !== videoId) {
        save({ state: "approved", video_id: current, ...chosen(values) });
        endAgenticVideo(videoId);
        trackAgenticVideo(current, videoStatus, { watched: true });
      }
      setJob((j) => ({ ...j, ...st, video_id: current }));
      if (DONE.has(st?.status)) return finish(current, st);
      if (FAILED.has(st?.status)) {
        endAgenticVideo(current);
        setJob((j) => ({ ...j, ...st, video_id: current, error: videoFailureText(st) }));
        return setPhase("failed");
      }
      if (!slow) setPhase("running");
      return later(() => poll(current), slow ? SLOW_POLL_MS : POLL_MS);
    } catch (err) {
      checking.current = false;
      if (!alive.current) return;
      // The job is gone (expired on the provider): stop asking, and don't offer to bill again.
      if (err?.status === 404) {
        endAgenticVideo(videoId);
        setJob((j) => ({ ...j, error: t("cards.videoProposal.gone", "This video is no longer available.") }));
        return setPhase("gone");
      }
      errors.current += 1;
      if (errors.current < MAX_POLL_ERRORS && !slow) return later(() => poll(videoId), Math.min(POLL_MS * 2 ** errors.current, SLOW_POLL_MS));
      // The video was started and paid for: never offer Generate again, and keep watching for it.
      setPhase("started");
      if (await settledByLedger(videoId)) return;
      return later(() => poll(videoId), SLOW_POLL_MS);
    }
  }

  const pollRef = useRef(poll);
  useEffect(() => {
    pollRef.current = poll;
  });

  // Back online or back on the tab: check now instead of waiting out the backoff.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === "hidden" || checking.current || !watchedId.current || !startedAt.current) return;
      if (phaseRef.current !== "running" && phaseRef.current !== "started") return;
      clearTimeout(timer.current);
      pollRef.current(watchedId.current);
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);

  async function start(request, edited) {
    try {
      const created = await createVideo(d, { runId: card.run_id, lane: d.lane, request, ...(edited ? { edited: true } : {}) });
      if (!created?.video_id) throw new Error(t("cards.videoProposal.notStarted", "The video could not be started."));
      // Saved before anything else: a reload must never offer Generate (and bill) twice.
      // The video id rides along so an on-device chat can find it again after a reload.
      save({ state: "approved", video_id: created.video_id, ...chosen(values) });
      if (!alive.current) return;
      setAlreadyStarting(false);
      errors.current = 0;
      startedAt.current = Date.now();
      setJob(created);
      setPhase("running");
      trackAgenticVideo(created.video_id, videoStatus, { watched: true });
      poll(created.video_id);
    } catch (err) {
      if (!alive.current) return;
      if (err?.code === "video_in_progress") {
        setAlreadyStarting(true);
        return later(() => start(request, edited), IN_PROGRESS_RETRY_MS);
      }
      setAlreadyStarting(false);
      // Nothing was started (so nothing charged), and pressing Generate again can only fail the same way.
      if (err?.code === "proposal_expired" || err?.code === "proposal_missing") {
        setLapse(err.code === "proposal_expired" ? "expired" : "missing");
        return setPhase("lapsed");
      }
      setJob({ error: friendlyError(err, err?.code === "video_refused" ? t("cards.videoProposal.refused", "This video can't be made from that description. Try changing it.") : t("cards.videoProposal.notStarted", "The video could not be started.")) });
      setPhase("failed");
    }
  }

  // A card started in an earlier session finds its video again: the synced ledger by
  // proposal (it also knows the library copy), else the id this device saved.
  /** The synced ledger's job for this proposal: null when it has none, undefined when Studio couldn't be asked. */
  async function findJob() {
    if (!videoJob || !d.proposal_id) return null;
    for (const wait of RESUME_RETRY_MS) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (!alive.current) return null;
      try {
        return await videoJob(d.proposal_id);
      } catch (err) {
        if (err?.status === 404) return null;
      }
    }
    return undefined;
  }

  async function resume(since = Date.now()) {
    const savedId = typeof savedEntry(card).video_id === "string" ? savedEntry(card).video_id : null;
    const found = await findJob();
    if (!alive.current) return;
    if (found === undefined && !savedId) {
      if (Date.now() - since < MAX_WATCH_MS) later(() => resume(since), SLOW_POLL_MS);
      return;
    }
    const videoId = found?.video_id || savedId;
    // Studio keeps only the state, so a synced card gets its length back from the ledger.
    const ledgerSeconds = Number(found?.seconds);
    if (Number.isFinite(ledgerSeconds) && ledgerSeconds > 0 && !userEditedRef.current && savedChoice(savedEntry(card)).seconds === undefined) {
      setValues((v) => clampVideoEdits(d, { ...v, seconds: ledgerSeconds }, ladder[0]));
    }
    if (!videoId) return;
    const status = found?.status || (stateName(card.state) === "done" ? "completed" : null);
    setJob({ ...ledgerFacts(found), video_id: videoId, asset_id: found?.asset_id || null, status });
    if (DONE.has(status)) return setPhase("done");
    if (FAILED.has(status)) {
      setJob((j) => ({ ...j, error: videoFailureText({ status }) }));
      return setPhase("failed");
    }
    startedAt.current = Date.now();
    setPhase("running");
    trackAgenticVideo(videoId, videoStatus, { watched: true });
    poll(videoId);
  }

  useEffect(() => {
    if (phase !== "started" || resumed.current || startedAt.current) return;
    resumed.current = true;
    resume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Edited = the values or the model differ from the proposal's own (Studio re-checks them, R1 M4).
  const own = clampVideoEdits(d, {}, ladder[0]);
  const edited = autoModel !== null || ["prompt", "seconds", "aspect", "resolution"].some((k) => values[k] !== own[k]);

  /** `model`: the model to start from ("Try another model"); null = the one Edit moved to, else the first. */
  function generate(model) {
    // No proposal to start: say so here rather than send a request the BFF can only refuse.
    if (!d.proposal_id) {
      setLapse("missing");
      return setPhase("lapsed");
    }
    clearTimeout(timer.current);
    const from = model ?? autoModel;
    setStartModel(from ?? ladder[0] ?? null);
    setJob(null);
    errors.current = 0;
    setPhase("starting");
    quotedUsd.current = price;
    // The hidden ceiling: the harness may fall back to a model up to this price.
    return start(videoRequest(d, { edits: values, startModel: from, maxPriceUsd: max ?? price }), edited);
  }

  const { price, max } = pricesFrom(d, values, autoModel);
  // BUG-171: the shown price against the balance; the hidden ceiling never blocks, nor does an unknown price.
  const short = useShortOfCredits(price);

  const next = phase === "failed" ? nextModel(d, job) : null;
  // A card offered without any proposal id is lapsed from the start: Generate could only fail.
  const lapsed = phase === "lapsed" || (phase === "offered" && !d.proposal_id);
  const lapseReason = phase === "lapsed" ? lapse : "missing";
  const offered = phase === "offered" && !lapsed;
  const shownModel = offered ? autoModel || ladder[0] : job?.model || startModel || autoModel || ladder[0];
  const summary = videoSummary({ ...d, prompt: values.prompt });
  const shownValues = offered ? values : madeValues(job, values);
  const chips = chipsFor(shownValues, shownModel, d.audio, t, edited);
  const attempt = Number(job?.attempt);
  const making = phase === "starting" || phase === "running";
  const fallback = making || phase === "done" || phase === "started" ? videoFallback(job, startModel) : null;

  const skip = () => {
    setPhase("skipped");
    save("skipped");
  };
  const badge = phase === "done" ? <GenerationStatusPill tone="success">{t("cards.videoProposal.ready", "Ready")}</GenerationStatusPill> : phase === "skipped" ? <GenerationStatusPill>{t("cards.videoProposal.skipped", "Skipped")}</GenerationStatusPill> : null;
  const priceBadge =
    offered && price !== null ? (
      <span className={GEN_PRICE_PILL} data-testid="video-price-badge">
        <Coins className="h-4 w-4 shrink-0 text-brand" aria-hidden />
        <span className="tabular-nums" data-testid="video-price">
          {usd(price, rate)}
        </span>
      </span>
    ) : null;
  const headerBadge = priceBadge || badge;

  return (
    <>
      {/* Follows the page theme, on the brand artwork (one image per theme; the dark one under a scrim). */}
      <section
        data-card-kind="video_proposal"
        data-card-shell=""
        data-video-phase={lapsed ? "lapsed" : phase}
        aria-label={videoTitle(d) || undefined}
        className={`${GEN_CARD_FRAME} max-w-full`}
      >
        <GenerationArtwork testId="video-artwork" />
        <div className={GEN_CARD_BODY}>
          {/* The header wraps on a narrow card: the price drops to its own line rather than squeezing the title. */}
          <GenerationCardHeader icon={Video} title={videoTitle(d)} badge={headerBadge} testId="video-header" />

          {/* The arcade loader while it is made, the video once done; no preview otherwise (user, 2026-12-12). */}
          {making ? (
            <div className="flex w-full justify-center">
              <MediaProgressCard kind="video" status={job?.status === "queued" ? "queued" : "generating"} progress={job?.progress ?? null} />
            </div>
          ) : phase === "done" && job?.video_id ? (
            <div className="w-full" data-testid="video-done-stage">
              <DoneVideo videoId={job.video_id} assetId={job.asset_id || null} onPlayable={setPlayableSrc} />
            </div>
          ) : null}

          {/* Centred: the prompt, the settings and every message. */}
          <div className={GEN_CENTER} data-testid="video-summary">
            {offered && summary ? (
              <p className="line-clamp-2 max-w-xl break-words text-[15px] leading-relaxed text-ink sm:text-base" data-testid="video-line">
                {summary}
              </p>
            ) : null}
            {phase === "done" && job?.video_id && playableSrc ? (
              // The video's details and its actions as one row, edge to edge with the player: details left, actions right.
              <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2" data-testid="video-info">
                <Chips chips={chips} onEdit={null} variant="meta" align="start" />
                <div className="-my-1 ml-auto flex shrink-0 items-center gap-1" data-testid="video-actions">
                  <MediaResultActions src={playableSrc} kind="video" className={VIDEO_ACTION} />
                </div>
              </div>
            ) : (
              <Chips chips={chips} onEdit={offered ? () => setEditing(true) : null} variant={offered ? "pills" : "meta"} />
            )}
            {offered ? <EditNote note={editNote} className={`text-xs ${ON_ART_SOFT}`} testId="video-card-edit-note" /> : null}
            {fallback ? <FallbackNote fallback={fallback} done={phase === "done"} rate={rate} /> : null}
            {making && attempt > 1 && !fallback ? (
              <p className={`text-xs ${ON_ART_SOFT}`} role="status" data-testid="video-next-model">
                {t("cards.videoProposal.tryingAnother", "Trying another model…")}
              </p>
            ) : null}
            {phase === "starting" && alreadyStarting ? (
              <p className={`text-xs ${ON_ART_SOFT}`} role="status" data-testid="video-already-starting">
                {t("cards.videoProposal.alreadyStarting", "Already starting…")}
              </p>
            ) : null}
            {/* Ink words with a red mark: red text is too faint on the cream artwork. */}
            {phase === "failed" ? (
              <GenerationErrorLine>{job?.error ? friendlyError(job.error, t("cards.videoProposal.failed", "The video failed.")) : t("cards.videoProposal.failed", "The video failed.")}</GenerationErrorLine>
            ) : null}
            {phase === "failed" && job?.video_id && JOB_FAILED.has(job.status) ? <FailedVideoNote billedAtCreate={false} className={`justify-center text-xs leading-relaxed ${ON_ART_SOFT}`} /> : null}
            {phase === "gone" ? (
              <p role="status" className={`text-sm ${ON_ART_SOFT}`}>
                {job?.error || t("cards.videoProposal.gone", "This video is no longer available.")}
              </p>
            ) : null}
            {lapsed ? (
              <p role="status" className={`max-w-md text-sm ${ON_ART_SOFT}`} data-testid="video-lapsed" data-lapse={lapseReason}>
                {lapseReason === "expired"
                  ? t("cards.videoProposal.lapsed.expired", "This video suggestion has expired. Ask again to get a fresh one. You haven't been charged.")
                  : t("cards.videoProposal.lapsed.missing", "This video card can't be started any more. Ask again to get a fresh one. You haven't been charged.")}
              </p>
            ) : null}
            {phase === "started" ? <p className={`text-xs ${ON_ART_SOFT}`}>{t("cards.videoProposal.started", "Video started. It appears in your asset library when it is ready.")}</p> : null}
          </div>

          {/* Short of the price: no Cancel / Generate, only the prominent Top up panel (Edit stays, so a cheaper
              length or quality can bring Generate back; so does a top-up). */}
          {offered && short ? <NotEnoughCredits variant="prominent" /> : null}
          {offered && !short ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
                <button type="button" onClick={skip} className={GEN_BUTTON.secondary} data-testid="video-cancel">
                  {t("common:actions.cancel", "Cancel")}
                </button>
                <button type="button" onClick={() => generate(null)} className={GEN_BUTTON.primary} data-testid="video-generate">
                  <Play className="fill-current" aria-hidden />
                  {t("cards.videoProposal.generateVideo", "Generate Video")}
                </button>
              </div>
            </div>
          ) : null}
          {lapsed ? <AskAgain turnId={turnId} className="flex flex-col items-center" /> : null}
          {phase === "failed" ? (
            <div className="flex justify-center">
              <button type="button" className={CARD_BUTTON.secondary} onClick={() => generate(next)} data-testid="video-retry">
                {next !== null ? t("cards.videoProposal.tryAnotherModel", "Try another model") : t("cards.videoProposal.tryAgain", "Try again")}
              </button>
            </div>
          ) : null}
        </div>
      </section>
      {/* Outside the card: a modal over the page, in the page's theme, never on the artwork. */}
      {editing ? (
        <EditDialog
          data={d}
          values={values}
          model={autoModel || ladder[0]}
          rate={rate}
          onClose={() => setEditing(false)}
          onSave={(v, m, note) => {
            setValues(v);
            setAutoModel(m && m !== ladder[0] ? m : null);
            setEditNote(note);
            setUserEdited(true);
            userEditedRef.current = true;
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}
/* eslint-enable react-hooks/purity */

/** The relay's answer for a video that failed to load: its status and Retry-After, or null when it can't be reached. */
async function probeVideo(src) {
  try {
    const res = await fetch(src, { headers: { Range: "bytes=0-0" }, cache: "no-store" });
    res.body?.cancel().catch(() => {});
    return { status: res.status, retryAfter: res.headers.get("retry-after") };
  } catch {
    return null;
  }
}

/**
 * The finished video. A load error (the gateway's 409 "not ready yet", a
 * blip) is retried with backoff, honouring Retry-After, at most
 * VIDEO_LOAD_MAX_TRIES times within VIDEO_LOAD_BUDGET_MS; then the other
 * copy (library or gateway) is tried; then the user gets a Retry button.
 * The library copy replaces the gateway's only before playback starts:
 * swapping `src` mid-play would restart the video.
 */
export function DoneVideo({ videoId, assetId, onPlayable }) {
  const { t } = useTranslation("agents");
  const initial = librarySrc(assetId) || gatewaySrc(videoId);
  const [src, setSrc] = useState(initial);
  const [load, setLoad] = useState(0);
  const [started, setStarted] = useState(false);
  // Download / Share (in the card's info row) wait for a playable file:
  // offered before that, they would fetch the bytes the player is still retrying for.
  const [ready, setReady] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [seenAsset, setSeenAsset] = useState(assetId);
  const tries = useRef(0);
  const firstError = useRef(0);
  const tried = useRef(new Set());
  // Tell the card which source is playable (null while retrying, failed or gone), so its info row can offer Download / Share.
  const playable = ready && !retrying && !failed ? src : null;
  useEffect(() => {
    onPlayable?.(playable);
  }, [playable, onPlayable]);
  useEffect(() => () => onPlayable?.(null), [onPlayable]);
  const timer = useRef(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  if (assetId !== seenAsset) {
    setSeenAsset(assetId);
    const library = librarySrc(assetId);
    if (library && library !== src && !started) {
      setSrc(library);
      setFailed(false);
    }
  }

  const reset = () => {
    tries.current = 0;
    firstError.current = 0;
  };

  async function onError() {
    if (retrying) return;
    if (!firstError.current) firstError.current = Date.now();
    const failedSrc = src;
    const probe = await probeVideo(failedSrc);
    if (!alive.current) return;
    const gone = probe?.status === 404 || probe?.status === 401 || probe?.status === 403;
    const inBudget = tries.current < VIDEO_LOAD_MAX_TRIES && Date.now() - firstError.current < VIDEO_LOAD_BUDGET_MS;
    if (!gone && inBudget) {
      const delay = videoRetryDelayMs(tries.current, probe?.retryAfter);
      tries.current += 1;
      setRetrying(true);
      timer.current = setTimeout(() => {
        if (!alive.current) return;
        setRetrying(false);
        setLoad((n) => n + 1);
      }, delay);
      return;
    }
    tried.current.add(failedSrc);
    const other = [librarySrc(assetId), gatewaySrc(videoId)].find((s) => s && !tried.current.has(s));
    reset();
    if (other) {
      setSrc(other);
      setLoad((n) => n + 1);
      return;
    }
    setFailed(true);
  }

  function retry() {
    reset();
    tried.current = new Set();
    setFailed(false);
    setSrc(librarySrc(assetId) || gatewaySrc(videoId));
    setLoad((n) => n + 1);
  }

  if (failed) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-3 py-2" role="alert" data-testid="video-load-failed">
        <p className="text-xs text-muted">{t("cards.videoProposal.loadFailed", "The video couldn't be loaded.")}</p>
        <button type="button" className={CARD_BUTTON.secondary} onClick={retry} data-testid="video-load-retry">
          {t("cards.videoProposal.loadRetry", "Retry")}
        </button>
      </div>
    );
  }
  return (
    <>
      {/* Letterboxed on black and capped in height, so a portrait video doesn't run off the screen. */}
      <video key={`${src}#${load}`} src={src} controls playsInline className="block max-h-[min(70vh,32rem)] w-full rounded-xl border border-line bg-black object-contain" onPlay={() => setStarted(true)} onLoadedData={() => setReady(true)} onError={onError} data-testid="video-player" />
      {retrying ? (
        <p className={`mt-1 text-xs ${ON_ART_SOFT}`} role="status" data-testid="video-retrying">
          {t("cards.videoProposal.loadRetrying", "Getting the video ready…")}
        </p>
      ) : null}
    </>
  );
}
