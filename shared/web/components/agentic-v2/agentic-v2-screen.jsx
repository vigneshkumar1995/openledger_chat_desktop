"use client";

/**
 * Agentic Chat v2 — /agentic-chat and /agentic-chat/<thread_id>.
 * ------------------------------------------------------------------
 * Rendered instead of the v1 screen when NEXT_PUBLIC_AGENTIC_V2=1 (see
 * app/agentic-chat/[[...id]]/page.js). Runs are DETACHED: they live on the
 * harness, so a reload or a second tab resumes the stream from its last
 * seq, Stop cancels the run itself, and approvals start continuation runs.
 *
 * Gates, in order: the server kill switch (GET /api/agentic/v2/config,
 * falls back to v1 or classic chat) and the plan (every plan since T1; Free
 * runs are limited on the server). The BFF repeats the plan gate; this one
 * only avoids offering what will be refused. A signed-out guest uses the
 * chat too, always on this device (their chats move into their account's
 * device history when they sign in); only the extension's side panel still
 * asks them to sign in. A guest or Free account asking for a video gets the
 * video card (Sign in / Upgrade) instead of a run.
 *
 * Thread ids: a synced thread is a Studio uuid; an on-device thread is a
 * tmp_<ulid> kept in IndexedDB; a temporary chat has no URL of its own.
 *
 * Phase 3: the header has Share (M4), a per-chat "Memory" switch and a way
 * into Settings (Memory, Privacy & data and Usage live there), and shows the
 * chat's assistant (M7) and project (M5). A new chat reads `?project=<id>` (start it in a project),
 * `?assistant=<id>` (run with that assistant) and `?asset=<id>` (Library
 * "Use in chat": the picture is tagged in the composer) — all three need
 * a synced chat, so they switch a new chat to synced.
 *
 * Photo styles gallery: `?asset=<id>&style=<id>` (or `&motion=<id>`)
 * attaches the picture as @img1 with "@img1 restyle: <id>" (or "animate:")
 * and SENDS it only when the gallery armed a one-time nonce in this tab
 * (lib/agentic-v2/style-launch.js); any other link only fills the draft.
 *
 * Phase 5: a notification bell in the header; schedule cards get
 * `scheduled` (one cached task list, update, remove) in synced chats.
 * `surface="extension"` (/agentic-chat?surface=extension, plan §3.5) is the
 * chat inside the browser extension's side panel: no app shell, a compact
 * header, `heyopen:ready` posted to the parent on every mount, and a page
 * sent by an allowed extension (lib/agentic-v2/embed.js) shown as a
 * removable chip and sent with the next message as an attached document.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ExternalLink, Globe, LayoutGrid, Lock, Share2, X } from "lucide-react";
import { AgenticChatIcon } from "@/components/menu-icons";
import { useTranslation } from "react-i18next";
import { tx } from "@/lib/i18n/translate";
import { AppShell } from "@/components/layout/app-shell";
import { ChatImageViewer } from "@/components/chat/chat-image-viewer";
import { useSendGate } from "@/lib/chat/send-gate";
import * as sendGate from "@/lib/chat/send-gate";
import { useUserPlan } from "@/lib/chat/plan-store";
import { useUsage } from "@/lib/billing/usage-store";
import { SUBSCRIPTION_PATH } from "@/lib/billing/plans";
import { AGENTIC_CHAT_PATH } from "@/lib/agentic-chat/constants";
import { canUseAgenticV2 } from "@/lib/agentic-chat/eligibility";
import { rankForPlan } from "@/lib/ai/model-access";
import { mayAutoSend, presetFromSearch, takeToolHandoff } from "@/lib/agentic-v2/tool-handoff";
import { sessionMarker } from "@/lib/auth/cookies";
import { fetchToolPages } from "@/lib/agentic-v2/tool-pages-public";
import { trackToolEvent } from "@/lib/agentic-v2/tool-events";
import { PlansButton, UpgradeSheet, upgradeCopy } from "./plan-sheets";
import { isSoulThreadUpgrade } from "@/lib/agentic-v2/souls";
import { isGuestSignInCode, isVideoRequest, videoNeedsUpgrade, videoSuggestionReply } from "@/lib/agentic-v2/guest-gates";
import { useIsClient } from "@/lib/use-is-client";
import { isTempThreadId } from "@/lib/agentic-v2/ids";
import { isReplayMode } from "@/lib/agentic-v2/flags";
import { createRunClient, API_BASE } from "@/lib/agentic-v2/run-client";
import { controllerNeedsRebuild, createThreadController } from "@/lib/agentic-v2/thread-controller";
import { repositoryFor } from "@/lib/agentic-v2/thread-repository";
import { saveCardState } from "@/lib/agentic-v2/card-state";
import { APPROVAL_USD_DEFAULT, clampApprovalUsd } from "@/lib/agentic-v2/approval-params";
import { labelForCard, threadImages as listThreadImages } from "@/lib/agentic-v2/labels";
import { isFileSettled, pollFile } from "@/lib/agentic-v2/files";
import { createReadAloudPlayer } from "@/lib/agentic-v2/read-aloud";
import { ProjectFiles } from "./project-files";
import { CardActionsContext, CardLiveContext, createCardLive, imageSrcIn } from "./cards/card-actions";
import { Composer } from "./composer";
import { AllowanceNotice } from "./allowance-notice";
import { VoiceModeBar, VoiceModeButton, useVoiceMode } from "./voice-mode";
import { AgenticV2RuntimeProvider, useControllerSelector } from "./runtime-provider";
import { ThreadView } from "./thread-view";
import { invalidateAgenticV2Threads } from "./sidebar-threads";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { isSafeFollowup } from "@/lib/agentic-v2/display-guard";
import { assistantBadge, builtinById, isAssistantId, isBuiltinAssistantId } from "@/lib/agentic-v2/assistants";
import { SOULS_CATALOG_PATH, cachedSoulFaces, clientHasPaidCredits, isSoulId, isSoulSlug, rememberSoulPreview, soulForChatUi, soulThreadHref, takeSoulPreview } from "@/lib/agentic-v2/souls";
import { SoulChatEmpty, SoulGreeting } from "./soul-chat-empty";
import { SoulInfoDialog } from "./soul-info-dialog";
import { useAgentsCatalog } from "@/lib/agentic-v2/catalog-text";
import { isProjectId } from "@/lib/agentic-v2/projects";
import { assetSrc } from "@/lib/agentic-v2/library";
import { AssistantPicker } from "./assistant-picker";
import { ASSISTANTS_ENABLED, PROJECTS_ENABLED, VOICE_MODE_ENABLED } from "@/lib/agentic-v2/chat-features";
import { PlanCheckFailed } from "./plan-check";
import { videoRequest, videoSource } from "@/lib/agentic-v2/video-proposal";
import { ShareDialog } from "./share-dialog";
import { NotificationBell } from "./notification-bell";
import { EMBED_SURFACE, pageChipLabel, postReady, readPageMessage } from "@/lib/agentic-v2/embed";
import { createTaskCache } from "@/lib/agentic-v2/scheduled";
import { friendlyError } from "@/lib/agentic-v2/friendly-error";
import { InfoNotice, InfoNoticeAction } from "@/components/chat/info-notice";
import { toolById } from "@/lib/agentic-v2/tool-catalog";
import { motionById, motionMessage, styleById, styleMessage } from "@/lib/agentic-v2/photo-styles";
import { consumeStyleLaunch } from "@/lib/agentic-v2/style-launch";
import { labelAt } from "@/lib/agentic-v2/labels";
import { AGENTIC_NEW_CHAT_EVENT } from "@/lib/agentic-v2/default-chat";
import { ChatSuggestions, ChatWelcome } from "./chat-welcome";
import { setGeneration, useReportGeneration } from "@/lib/generation/active-generations";
import { agenticGenerationKind } from "@/lib/agentic-v2/generation-kind";
import { trackBackgroundRun } from "@/lib/agentic-v2/background-runs";
import { OFFICE_ASK_PARAM, takeOfficeAsk } from "@/lib/agentic-v2/office-ask";
import { takeHeroPrompt } from "@/lib/agentic-chat/hero-prompt";
import { openSettings } from "@/lib/settings-open";
import { AGENTIC_PREFS_EVENT } from "@/lib/agentic-v2/preferences-events";
import { AgenticCreditsNotice } from "./credits-notice";
import { GuestCreditsLine } from "./guest-credits-line";
import { ChatModeSelect } from "./chat-mode-select";
import { useConnectorSuggestions } from "./connector-suggestion";
import { LongTasksStrip, longTaskLookup } from "./task-panel";
import { GuestCreditsNotice } from "@/components/chat/guest-credits-notice";
import { readGuestLimit, setGuestInsufficient, useGuestLimit } from "@/lib/chat/guest-limit-store";
import { refreshGuestCredits, useGuestCreditsSync } from "@/lib/guest/credits";

const ASSET_RE = /^[0-9a-f-]{36}$/i;

/** `?project=&assistant=&soul=&asset=&tool=&style=&motion=` of a new chat (read once, after mount). */
function readLaunchParams() {
  if (typeof window === "undefined") return {};
  try {
    const p = new URLSearchParams(window.location.search);
    const project = p.get("project");
    const soulRaw = p.get("soul")?.trim() || "";
    const soulKey = soulRaw && (isSoulId(soulRaw) || isSoulSlug(soulRaw)) ? soulRaw : null;
    const starter = p.get("starter")?.trim()?.slice(0, 200) || null;
    const assistant = soulKey ? null : p.get("assistant");
    const asset = p.get("asset");
    const tool = toolById(p.get("tool"));
    const style = styleById(p.get("style"));
    const motion = style ? null : motionById(p.get("motion"));
    return {
      projectId: isProjectId(project) ? project : null,
      soulKey,
      starter,
      assistantId: isAssistantId(assistant) ? assistant : null,
      assetId: asset && ASSET_RE.test(asset) ? asset : null,
      toolId: tool ? tool.id : null,
      styleId: style ? style.id : null,
      motionId: motion ? motion.id : null,
      officeAsk: p.get("ask") === OFFICE_ASK_PARAM,
      // T1: `?preset=<slug>` from a tool page (its hand-off, if any, is in localStorage).
      presetSlug: presetFromSearch(window.location.search),
    };
  } catch {
    return {};
  }
}

const MODE_KEY = "agentic-v2:mode";

/**
 * Rewrite the address bar without a navigation, and keep Next's router in
 * step with it. ⚠️ Pass no `__NA` state: with Next's own history state the
 * patched replaceState skips the router, its canonical URL stays at the
 * entry URL (e.g. `/agentic-chat?preset=<slug>`), and the next router update
 * (a refresh, a dev hot reload) writes that URL back over `/agentic-chat/<id>`
 * — a reload then opens an empty new chat with the tool's prompt again.
 * Same as the plain chat's `showUrl` (the tree is kept, so nothing remounts).
 */
export function rewriteChatUrl(id, embed, soulSlug) {
  if (typeof window === "undefined") return;
  const href = isSoulSlug(soulSlug)
    ? soulThreadHref(soulSlug, id)
    : `${AGENTIC_CHAT_PATH}${id ? `/${id}` : ""}${embed ? `?surface=${EMBED_SURFACE}` : ""}`;
  try {
    if (window.location.pathname + window.location.search !== href) window.history.replaceState(null, "", href);
  } catch {
    /* ignore */
  }
}

const THREAD_PATH_RE = new RegExp(`^${AGENTIC_CHAT_PATH}/([0-9a-f-]{36}|tmp_[0-9A-Za-z]{1,60})/?$`, "i");

/**
 * The thread id in the router's pathname. A new chat's id reaches the URL
 * through rewriteChatUrl, which updates Next's pathname but not the route
 * params, and Back restores that entry with the params it had before the id
 * (none). The pathname is then the only place the id is.
 */
export function threadIdInPath(pathname) {
  return THREAD_PATH_RE.exec(pathname || "")?.[1] || null;
}

/** Drop a new chat's launch params (?preset=&tool=&ask=&style=…) once used; never over a thread's own URL. */
function dropLaunchParams(embed) {
  if (typeof window === "undefined" || window.location.pathname !== AGENTIC_CHAT_PATH) return;
  rewriteChatUrl(null, embed);
}

const SLICE_KEYS = ["connection", "turns", "threadId", "assistantId", "soulId", "projectId", "files", "error", "loading", "laneNotice", "running", "turnsDone", "generationKind"];
const sameImage = (a, b) => {
  if (a === b) return true;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

/**
 * What the screen reads from the thread: never the runs themselves, so a
 * streamed token (which only changes a run) doesn't re-render the screen,
 * the header and the composer. The answer re-renders through the runtime
 * provider below it.
 */
export function screenSlice(state, controller) {
  return {
    connection: state.connection,
    turns: state.turns,
    threadId: state.threadId,
    assistantId: state.assistantId,
    soulId: state.soulId,
    projectId: state.projectId,
    files: state.files,
    error: state.error,
    loading: state.loading,
    laneNotice: state.laneNotice,
    running: state.connection === "connecting" || Boolean(controller?.isRunning()),
    // F27: turns whose last run has ended (the allowance refreshes on a change).
    turnsDone: state.turns.filter((t) => {
      const last = t.runIds?.[t.runIds.length - 1];
      return last && state.runs[last] && state.runs[last].status !== "running";
    }).length,
    images: listThreadImages(state),
    // A string, so a streamed token (which never changes it) still doesn't re-render the screen.
    generationKind: agenticGenerationKind(state),
  };
}

/**
 * Dispose a controller the screen is done with. A run it was still
 * streaming keeps going on the harness (dispose only stops listening), so
 * it is handed to the background tracker: tab close / refresh / Log out
 * keep warning about it until it ends (lib/agentic-v2/background-runs.js).
 */
export function retireController(controller, client) {
  if (!controller) return;
  const runId = controller.activeRunId?.();
  if (runId) {
    const snap = controller.getSnapshot?.() || {};
    trackBackgroundRun(client, { runId, hv: snap.runMeta?.[runId]?.hv, kind: agenticGenerationKind(snap) });
  }
  /*
   * ⚠️ LEFT WHILE STILL CONNECTING. The message was sent but the harness has
   * not answered with a run id yet, so there was nothing to hand over: the
   * run started anyway and nobody reported it (no close / reload / log-out
   * warning). The controller is still disposed NOW, as before — a reply that
   * lands later must not touch the screen (no URL rewrite, no stream) — and
   * its "moved away while starting" path tells us the run it got, which is
   * then tracked like any other. A placeholder is reported meanwhile.
   */
  if (controller.getSnapshot?.()?.connection === "connecting") {
    const id = `agentic-connecting:${++connectingSeq}`;
    setGeneration(id, "text");
    let done = false;
    const settle = (created) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      setGeneration(id, null);
      if (created?.run_id) trackBackgroundRun(client, { runId: created.run_id, hv: created.harness_version, kind: "text" });
    };
    const timer = setTimeout(() => settle(null), CONNECTING_HANDOFF_MS);
    controller.dispose({ onPendingRun: settle });
    return;
  }
  controller.dispose();
}

let connectingSeq = 0;
/** How long a send left mid-connect is waited for before its placeholder report is dropped. */
export const CONNECTING_HANDOFF_MS = 60_000;

export function sameScreenSlice(a, b) {
  if (!SLICE_KEYS.every((k) => a[k] === b[k])) return false;
  return a.images.length === b.images.length && a.images.every((img, i) => sameImage(img, b.images[i]));
}

/** Poll every thread file that is still uploading/processing until it settles (F10–F13). */
function useFilePolling(controller, repo, files) {
  const polling = useRef(new Map()); // id -> AbortController
  const pending = (files || []).filter((f) => !isFileSettled(f.status)).map((f) => f.id);
  const key = pending.join(",");
  useEffect(() => {
    if (!controller || !repo?.getFile) return;
    for (const id of key ? key.split(",") : []) {
      if (polling.current.has(id)) continue;
      const ac = new AbortController();
      polling.current.set(id, ac);
      pollFile(id, (fid) => repo.getFile(fid), { signal: ac.signal, onUpdate: (f) => controller.updateFile(f) }).finally(() => polling.current.delete(id));
    }
  }, [controller, repo, key]);
  useEffect(() => {
    const map = polling.current;
    return () => {
      for (const ac of map.values()) ac.abort();
      map.clear();
    };
  }, [controller]);
}

function initialMode(threadId) {
  if (isTempThreadId(threadId)) return "device";
  if (threadId) return "synced";
  try {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === "device" || saved === "temporary" ? saved : "synced";
  } catch {
    return "synced";
  }
}

// A screen that mounts twice in a row (dev double effects, the lazy route
// loading) shares one /config request made within 2 s.
const CONFIG_SHARE_MS = 2_000;
const configSlots = new Map(); // url -> {at, promise}
function loadConfig(url) {
  const slot = configSlots.get(url);
  if (slot && Date.now() - slot.at < CONFIG_SHARE_MS) return slot.promise;
  const promise = fetch(url, { cache: "no-store" }).then((r) => r.json());
  configSlots.set(url, { at: Date.now(), promise });
  promise.catch(() => configSlots.delete(url));
  return promise;
}

function useV2Config(embed) {
  const [config, setConfig] = useState({ enabled: true, loading: true });
  useEffect(() => {
    let alive = true;
    loadConfig(`${API_BASE}/config${embed ? `?surface=${EMBED_SURFACE}` : ""}`)
      .then((c) => alive && setConfig({ ...c, loading: false }))
      .catch(() => alive && setConfig({ enabled: true, loading: false }));
    return () => {
      alive = false;
    };
  }, [embed]);
  return config;
}

/**
 * The extension's page: listen for `heyopen:page` from an allowed parent,
 * and say `heyopen:ready` once the screen can take one (on every mount).
 */
function useEmbedPage(embed, origins, ready) {
  const [page, setPage] = useState(null);
  const key = (origins || []).join(",");
  useEffect(() => {
    if (!embed || !ready || typeof window === "undefined" || window.parent === window) return undefined;
    const allowedOrigins = key ? key.split(",") : [];
    const onMessage = (event) => {
      const doc = readPageMessage(event, { allowedOrigins, parent: window.parent });
      if (doc) setPage(doc);
    };
    window.addEventListener("message", onMessage);
    postReady(window.parent, allowedOrigins);
    return () => window.removeEventListener("message", onMessage);
  }, [embed, ready, key]);
  return [page, setPage];
}

function Gate({ icon: Icon, title, body, action }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center" data-testid="gate">
      <Icon className="h-7 w-7 text-muted" aria-hidden />
      <h2 className="font-display text-xl font-medium text-ink">{title}</h2>
      <p className="text-sm text-muted">{body}</p>
      {action}
    </div>
  );
}

function HeaderButton({ icon: Icon, label, onClick, testId }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:bg-selected hover:text-ink" data-testid={testId}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </button>
  );
}

const linkBtn = "rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent transition hover:bg-accent-hover";
const ghostBtn = "rounded-lg px-3 py-1.5 text-sm font-medium text-muted transition hover:text-ink";

/**
 * The chat header's way back to the catalogue. It matches the Soul's own
 * name pill beside it (same height, edge and glass), and instead of a
 * generic icon it shows a small fan of other Souls' faces: "more of these".
 * The faces come from the catalogue this tab already loaded
 * (cachedSoulFaces); on a direct visit there are none and the grid icon
 * stands in. Hover spreads the fan a little. A client-side route, no reload.
 */
function AllSoulsLink({ soul, label }) {
  const [faces, setFaces] = useState([]);
  const soulId = soul?.id;
  const soulSlug = soul?.slug;
  useEffect(() => setFaces(cachedSoulFaces({ id: soulId, slug: soulSlug }, 3)), [soulId, soulSlug]);
  return (
    <Link
      href={SOULS_CATALOG_PATH}
      className="group/all inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-line bg-surface/70 pl-1.5 pr-3 text-sm text-muted outline-none backdrop-blur-sm transition-colors hover:bg-selected hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
      data-testid="soul-catalog-link"
    >
      {faces.length ? (
        <span aria-hidden className="flex items-center" data-testid="soul-catalog-faces">
          {faces.map((f, i) => (
            <img
              key={f.id || i}
              src={f.src}
              alt=""
              width={20}
              height={20}
              decoding="async"
              className={`size-5 rounded-full object-cover object-[50%_20%] ring-2 ring-[var(--color-canvas)] transition-[margin] duration-200 ease-out motion-reduce:transition-none ${i ? "-ml-2 group-hover/all:-ml-1" : ""}`}
              style={{ zIndex: faces.length - i }}
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ))}
        </span>
      ) : (
        <span aria-hidden className="flex size-5 items-center justify-center">
          <LayoutGrid className="size-3.5" />
        </span>
      )}
      <span className="font-medium max-sm:sr-only">{label}</span>
    </Link>
  );
}

/** Refusals that only mean "wait": shown as the blue info notice, not the grey error row. */
const BUSY_NOTICE_CODES = new Set(["user_busy", "thread_busy"]);

export function AgenticV2Screen({
  threadId: threadIdProp,
  client: injectedClient,
  repo: injectedRepo,
  api: injectedApi,
  skipGates = false,
  launch: injectedLaunch,
  surface = null,
  getUserId,
}) {
  const { t } = useTranslation("agents");
  const embed = surface === EMBED_SURFACE;
  const pathname = usePathname();
  const routeThreadId = threadIdProp || threadIdInPath(pathname);
  const isClient = useIsClient();
  const replay = isReplayMode();
  const bypass = skipGates || replay;
  const { signedIn, requireSignIn } = useSendGate();
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;
  const requireSignInRef = useRef(requireSignIn);
  requireSignInRef.current = requireSignIn;
  const { displayPlan, status: planStatus, reload: reloadPlan, subscription } = useUserPlan();
  const { usage } = useUsage();
  const hasPaidCredits = clientHasPaidCredits(subscription, usage);
  const config = useV2Config(embed);
  const allowed = bypass || (signedIn && planStatus !== "loading" && canUseAgenticV2(displayPlan));

  // The mode: a saved thread's id decides it (synced uuid / on-device tmp_);
  // a new chat uses the user's last choice. Read only after mount, since
  // localStorage would make the server and client markup disagree.
  const [modeChoice, setModeChoice] = useState(null);
  // `?project=&assistant=&asset=` of a new chat, read once on the client
  // (the screen renders nothing until mounted, so the server markup agrees).
  const [launch] = useState(() => injectedLaunch || (routeThreadId || typeof window === "undefined" ? {} : readLaunchParams()));
  // Bumped when the screen moves to ANOTHER chat (not on this chat's own URL
  // rewrite): per-chat choices and the composer's draft start over, and the
  // launch link (?project=&assistant=&asset=) belonged to the first chat only.
  const [threadEpoch, setThreadEpoch] = useState(0);
  const launchUsed = threadEpoch > 0;
  const launchMode =
    !launchUsed && launch.soulKey && !signedIn
      ? "device"
      : !launchUsed && (launch.projectId || launch.soulKey || launch.assetId || launch.officeAsk || launch.presetSlug)
        ? "synced"
        : null;
  const routeMode = routeThreadId && !injectedRepo ? (isTempThreadId(routeThreadId) ? "device" : "synced") : null;
  // A guest's chats are kept on this device only (nothing reaches Studio without an account).
  const guestMode = isClient && !signedIn ? "device" : null;
  const mode = injectedRepo?.mode || routeMode || guestMode || modeChoice || launchMode || (isClient ? initialMode(null) : "synced");
  const client = useMemo(() => injectedClient || createRunClient(), [injectedClient]);
  const api = useMemo(() => injectedApi || agenticApi(), [injectedApi]);
  const repo = useMemo(() => injectedRepo || repositoryFor(mode), [injectedRepo, mode]);

  const ownThreadId = useRef(null);
  const soulSlugRef = useRef(isSoulSlug(launch.soulKey) ? launch.soulKey : null);
  // The controller on screen and what it was made with (see controllerNeedsRebuild).
  const current = useRef(null);
  const built = useRef({ threadId: undefined, deps: null });
  // T1: the turn started from a tool page, for its `first_result` event.
  const presetTurn = useRef(null); // {slug, turnId}
  const presetDone = useRef(null);
  useEffect(() => {
    presetDone.current = (turn, view) => {
      const p = presetTurn.current;
      if (!p || p.turnId !== turn?.id) return;
      presetTurn.current = null;
      if (view?.status === "finished" && (view.text || view.cards?.length)) trackToolEvent("first_result", p.slug);
    };
  });
  const makeController = useCallback(
    (threadId) => {
      const c = createThreadController({
        client,
        repo,
        mode,
        threadId,
        // A guest's refused send (out of free credits, needs an account) is answered in the thread with Sign in.
        upgradeInThread: (code) => isSoulThreadUpgrade(code) || (!signedInRef.current && isGuestSignInCode(code)),
        onThreadId: (id) => {
          ownThreadId.current = id;
          // The chat on screen now has this id: a later route to another id
          // (or back to /agentic-chat) is compared with it (controllerNeedsRebuild).
          if (current.current === c) built.current = { ...built.current, threadId: id };
          if (mode !== "temporary" && typeof window !== "undefined") {
            rewriteChatUrl(id, embed, soulSlugRef.current);
          }
          invalidateAgenticV2Threads();
        },
        onTurnDone: (turn, view) => {
          invalidateAgenticV2Threads();
          presetDone.current?.(turn, view);
        },
      });
      return c;
    },
    [client, repo, mode, embed],
  );
  // Created in the effect below (it closes over refs, so never during render).
  const [controller, setController] = useState(null);

  // A different thread in the URL (sidebar, back button) gets its own
  // controller; the URL rewrite after this thread got its id does not.
  // ⚠️ Disposal is done here, not in an effect cleanup: a cleanup would
  // also run on that URL rewrite and abort the live stream.
  // Rebuild on what the controller actually uses, not on makeController's
  // identity: React may drop the useCallback cache (a lazy child suspending
  // during mount) and a rebuild then would dispose a controller whose run is
  // still starting, so its answer never streams in.
  useEffect(() => {
    const id = routeThreadId || null;
    const deps = { client, repo, mode, embed };
    if (current.current && !controllerNeedsRebuild(built.current, id, deps)) {
      built.current = { ...built.current, route: id };
      return;
    }
    const switched = built.current.deps !== null && built.current.threadId !== id;
    retireController(current.current, built.current.deps?.client || client);
    // ⚠️ The id a new chat got on the old controller no longer names the chat on screen.
    ownThreadId.current = null;
    const next = makeController(id);
    current.current = next;
    built.current = { threadId: id, route: id, deps };
    setController(next);
    if (switched) setThreadEpoch((n) => n + 1);
    if (id) next.load(id);
  }, [routeThreadId, makeController, client, repo, mode, embed]);
  // On unmount, forget the controller too: React Strict Mode (and a real
  // remount) runs the mount effects again, and keeping a disposed controller
  // would start runs whose answer never streams in.
  useEffect(
    () => () => {
      retireController(current.current, built.current.deps?.client);
      current.current = null;
      built.current = { threadId: undefined, deps: null };
    },
    [],
  );
  // New Chat pressed while this screen is open: the URL may not change (a
  // new chat's id is written with replaceState), so start over here. Also
  // before anything was sent: a draft, a picked assistant (already on the
  // controller's context) or an attached file still belong to the old chat.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onNew = () => {
      const c = current.current;
      if (!c) return;
      retireController(c, client);
      ownThreadId.current = null;
      const next = makeController(null);
      current.current = next;
      built.current = { threadId: null, route: built.current.route, deps: { client, repo, mode, embed } };
      setController(next);
      setThreadEpoch((n) => n + 1);
      rewriteChatUrl(null, embed, soulSlugRef.current);
    };
    window.addEventListener(AGENTIC_NEW_CHAT_EVENT, onNew);
    return () => window.removeEventListener(AGENTIC_NEW_CHAT_EVENT, onNew);
  }, [makeController, client, repo, mode, embed]);

  const state = useControllerSelector(controller, (s) => screenSlice(s, controller), sameScreenSlice);
  const running = state.running;
  // The leave warning (components/generation/leave-warning.jsx) names what is generating.
  useReportGeneration(Boolean(running), state.generationKind);
  const started = state.turns.length > 0 || Boolean(state.threadId);
  const composerRef = useRef(null);
  const images = state.images;
  const player = useMemo(() => (typeof window === "undefined" ? null : createReadAloudPlayer()), []);
  useEffect(() => () => player?.stop(), [player]);
  const [shareOpen, setShareOpen] = useState(false);
  const [mature, setMature] = useState(false);
  const [approvalUsd, setApprovalUsd] = useState(null);
  useEffect(() => {
    if (!allowed || replay || !api.preferences) return undefined;
    let alive = true;
    api
      .preferences()
      .then((p) => {
        if (!alive) return;
        setMature(p?.mature_content === true);
        setApprovalUsd(clampApprovalUsd(p?.approval_usd) ?? APPROVAL_USD_DEFAULT);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, allowed, replay]);
  useEffect(() => {
    const apply = (e) => {
      const patch = e.detail || {};
      if ("mature_content" in patch) setMature(patch.mature_content === true);
      if ("approval_usd" in patch) setApprovalUsd(clampApprovalUsd(patch.approval_usd) ?? APPROVAL_USD_DEFAULT);
    };
    window.addEventListener(AGENTIC_PREFS_EVENT, apply);
    return () => window.removeEventListener(AGENTIC_PREFS_EVENT, apply);
  }, []);

  // ---- Phase 3 context: assistant (M7), project (M5), memory switch (M1)
  // Assistants switched off (chat-features.js): no launch link, tool or picker can pick one.
  const launchBuiltin = ASSISTANTS_ENABLED && launch.assistantId && isBuiltinAssistantId(launch.assistantId);
  const [picked, setPicked] = useState(() => (launchBuiltin ? builtinById(launch.assistantId) : null));
  const [assistantTouched, setAssistantTouched] = useState(Boolean(launchBuiltin));
  const [fetched, setFetched] = useState(null); // {id, assistant} — a Studio assistant looked up by id
  const [soulProfile, setSoulProfile] = useState(null);
  const [projectInfo, setProjectInfo] = useState(null); // {id, name, emoji}
  const pickAssistant = useCallback((a) => {
    if (!ASSISTANTS_ENABLED) return;
    setPicked(a);
    setAssistantTouched(true);
  }, []);
  // Another chat: it uses its own assistant and memory setting, and the
  // launch link's ?project= / ?assistant= belonged to the first chat only.
  const [seenEpoch, setSeenEpoch] = useState(threadEpoch);
  if (seenEpoch !== threadEpoch) {
    setSeenEpoch(threadEpoch);
    setPicked(null);
    setAssistantTouched(false);
    setFetched(null);
    setSoulProfile(null);
  }
  // The launch `?assistant=<uuid>`: the user's own assistant.
  useEffect(() => {
    const id = launch.assistantId;
    if (!ASSISTANTS_ENABLED || !id || isBuiltinAssistantId(id) || launchUsed) return undefined;
    let alive = true;
    api
      .getAssistant(id)
      .then((a) => alive && a?.id && pickAssistant(a))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [launch.assistantId, api, pickAssistant, launchUsed]);
  useEffect(() => {
    const key = launch.soulKey;
    if (!key || launchUsed) return undefined;
    const preview = soulForChatUi(launch.soul) || takeSoulPreview(key);
    let alive = true;
    if (preview) {
      setSoulProfile(preview);
      if (preview.id) controller?.setContext({ soulId: preview.id, assistantId: null });
    }
    if (preview?.id) return undefined;
    api
      .getSoul(key)
      .then((row) => {
        const ui = soulForChatUi(row);
        if (!alive || !ui) return;
        rememberSoulPreview(ui);
        setSoulProfile(ui);
        controller?.setContext({ soulId: ui.id, assistantId: null });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [launch.soul, launch.soulKey, launchUsed, routeThreadId, api, controller]);
  const threadSoulId = state.soulId;
  useEffect(() => {
    if (!threadSoulId || (soulProfile && soulProfile.id === threadSoulId)) return undefined;
    const cached = takeSoulPreview(threadSoulId);
    if (cached?.id === threadSoulId) {
      setSoulProfile(cached);
      return undefined;
    }
    let alive = true;
    api
      .getSoul(threadSoulId)
      .then((row) => {
        const ui = soulForChatUi(row);
        if (!alive || !ui) return;
        rememberSoulPreview(ui);
        setSoulProfile(ui);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [threadSoulId, api, soulProfile]);
  // A saved chat's own assistant (shown while the user hasn't picked one here).
  const threadAssistantId = state.assistantId;
  useEffect(() => {
    if (!ASSISTANTS_ENABLED || assistantTouched || !threadAssistantId || isBuiltinAssistantId(threadAssistantId)) return undefined;
    let alive = true;
    api
      .getAssistant(threadAssistantId)
      .then((a) => alive && a?.id && setFetched({ id: threadAssistantId, assistant: a }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [threadAssistantId, assistantTouched, api]);
  const { displayAssistant } = useAgentsCatalog();
  const soul = soulProfile && (!threadSoulId || soulProfile.id === threadSoulId) ? soulProfile : null;
  const soulComingSoon = Boolean(soul) && soul.available !== true;
  const soulChatOpen = Boolean(soul) && soul.available === true;
  /**
   * A signed-out guest on a live Soul spends the guest's free CREDITS —
   * the same balance as Quick Chat — so the chat stops at the same zero
   * with the same card (2026-12-15). The server refuses too (runs route,
   * 429 guest_limit); this is what keeps the message in the box instead.
   */
  const guestSoulTrial = !signedIn && soulChatOpen;
  /* Every guest chat spends the guest credits since guest Agentic Chat (runs route, guest key), so the
     balance is kept for all of them, for the line above the composer (user, 2026-12-15); not the embed,
     which shows a guest a sign-in screen. Out of credits, every guest chat gets Quick Chat's card and
     its send-blocking, not only a Soul trial (user, 2026-12-15). */
  const guestSpends = isClient && !signedIn && !embed;
  useGuestCreditsSync(guestSpends);
  const guestLimit = useGuestLimit();
  /* Credits spent or unreadable, or the gateway's daily cap (same card). */
  const guestCreditsOut = guestSpends && guestLimit.limited;
  /* The server refused a guest's send (429 guest_limit): the card takes over from the grey error row.
     A balance we already know is spent reads "used all"; otherwise "not enough for this request" until
     the re-read says the balance is 0 (setGuestCredits then switches the card to "used all"). */
  const guestRefused = guestSpends && state.error?.code === "guest_limit";
  useEffect(() => {
    if (!guestRefused) return;
    if (!readGuestLimit().limited) setGuestInsufficient({ remaining: readGuestLimit().credits?.remaining });
    refreshGuestCredits();
  }, [guestRefused, state.error]);
  const guestCreditsOutRef = useRef(guestCreditsOut);
  /* Read by the in-card send at click time, long after this render. */
  useEffect(() => {
    guestCreditsOutRef.current = guestCreditsOut;
  }, [guestCreditsOut]);
  /* The balance moves with every answer: re-read it when a run ends. */
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !state.running && guestSpends) refreshGuestCredits();
    wasRunning.current = state.running;
  }, [state.running, guestSpends]);
  const waitingSoul = Boolean(launch.soulKey) && !launchUsed && !soul;
  soulSlugRef.current = (soul?.slug && isSoulSlug(soul.slug) ? soul.slug : null) || (isSoulSlug(launch.soulKey) ? launch.soulKey : null);
  const [soulInfoOpen, setSoulInfoOpen] = useState(false);
  /* Has the user chatted with this Soul before (another chat than this one)?
     Then a new chat skips the starter taps. Signed-in synced chats only: they
     carry soul_id (as /soul's Continue strip reads them); guest trial chats
     are temporary, so a guest always sees the starters. */
  const soulIdForHistory = soul?.id || null;
  const [soulHistory, setSoulHistory] = useState(null); // { soulId, threadIds }
  useEffect(() => {
    if (!soulIdForHistory || !signedIn || mode !== "synced" || typeof repo.listThreads !== "function") return undefined;
    let alive = true;
    repo
      .listThreads({ limit: 50 })
      .then((body) => {
        if (!alive) return;
        const threads = Array.isArray(body?.threads) ? body.threads : [];
        setSoulHistory({ soulId: soulIdForHistory, threadIds: threads.filter((t) => t?.soul_id === soulIdForHistory && t.id).map((t) => t.id) });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [soulIdForHistory, signedIn, mode, repo]);
  const soulHasHistory =
    Boolean(soulIdForHistory) && soulHistory?.soulId === soulIdForHistory && soulHistory.threadIds.some((id) => id !== state.threadId);
  const starterUsed = useRef(false);
  useEffect(() => {
    const text = launch.starter;
    if (!text || starterUsed.current || launchUsed || !controller || !soul || running) return;
    if (soulComingSoon) return;
    if (guestCreditsOut) {
      if (!composerRef.current?.setText) return;
      starterUsed.current = true;
      composerRef.current.setText(text);
      return;
    }
    if (signedIn && !allowed) return;
    starterUsed.current = true;
    controller.send({ text, engine: "react" });
  }, [launch.starter, launchUsed, controller, soul, soulComingSoon, allowed, running, signedIn, guestCreditsOut]);
  /* Built-ins shown in the reader's language; same id and instructions. */
  const assistant = soul || !ASSISTANTS_ENABLED
    ? null
    : displayAssistant(
        assistantTouched
          ? picked
          : threadAssistantId && isBuiltinAssistantId(threadAssistantId)
            ? builtinById(threadAssistantId)
            : threadAssistantId && fetched?.id === threadAssistantId
              ? fetched.assistant
              : null,
      );
  useEffect(() => {
    if (!controller) return;
    controller.setContext({
      memory: true,
      // Assistants off: every run says "no assistant", a saved chat's own included.
      ...(soul?.id ? { soulId: soul.id, assistantId: null } : !ASSISTANTS_ENABLED ? { assistantId: null } : assistantTouched ? { assistantId: picked?.id ?? null } : {}),
      ...(!routeThreadId && !launchUsed && launch.projectId ? { projectId: launch.projectId } : {}),
    });
  }, [controller, picked, assistantTouched, soul, launch.projectId, routeThreadId, launchUsed]);
  const projectId = state.projectId || null;
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    api
      .getProject(projectId)
      .then((p) => alive && p?.id && setProjectInfo({ id: p.id, name: p.name, emoji: p.emoji }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [projectId, api]);
  const project = projectInfo && projectInfo.id === projectId ? projectInfo : null;
  /* What the screen SHOWS of the project. Projects is hidden (chat-features.js):
     no header chip, no Project files button, no "New chat in …" title. The
     chat itself still belongs to its project — `projectId` above is untouched,
     so runs keep using the project's files. */
  const shownProject = PROJECTS_ENABLED ? project : null;
  // Library "Use in chat": tag the picture once the composer is there.
  const assetUsed = useRef(false);
  useEffect(() => {
    if (!launch.assetId || launch.styleId || launch.motionId || assetUsed.current || launchUsed || !controller || mode !== "synced") return;
    const timer = setTimeout(() => {
      if (!composerRef.current?.pickImage) return;
      assetUsed.current = true;
      composerRef.current.pickImage({ asset_id: launch.assetId, src: assetSrc(launch.assetId) });
    }, 0);
    return () => clearTimeout(timer);
  });
  // Set once voice and the mode switch exist (below).
  const voiceRef = useRef(null);
  const changeModeRef = useRef(null);
  // A tool from the home screen, All tools (?tool=) or a card: fill the
  // message box, pick its assistant, or open Settings at its tab. Never sends.
  const applyTool = useCallback(
    (tool) => {
      if (!tool) return;
      if (tool.action === "memory" || tool.action === "usage") return openSettings(tool.action, { chatType: "agentic" });
      if (tool.action === "privacy") return openSettings("privacy");
      if (tool.action === "temporary") return started ? undefined : changeModeRef.current?.("temporary");
      if (tool.action === "voice") return VOICE_MODE_ENABLED ? voiceRef.current?.start?.() : undefined;
      if (tool.assistant && isBuiltinAssistantId(tool.assistant)) pickAssistant(builtinById(tool.assistant));
      if (tool.prompt) composerRef.current?.fillDraft?.({ text: tool.prompt, deep: Boolean(tool.deep), attach: tool.attach || null });
    },
    [pickAssistant, started],
  );
  const toolUsed = useRef(false);
  useEffect(() => {
    if (!launch.toolId || toolUsed.current || launchUsed || !controller) return undefined;
    const timer = setTimeout(() => {
      if (!composerRef.current?.fillDraft) return;
      toolUsed.current = true;
      applyTool(toolById(launch.toolId));
      dropLaunchParams(embed);
    }, 0);
    return () => clearTimeout(timer);
  });
  // "Ask the agent to address comments" from Docs/Slides (?ask=office): the
  // prepared message goes into the message box once. Never sends.
  const askUsed = useRef(false);
  useEffect(() => {
    if (!launch.officeAsk || askUsed.current || launchUsed || !controller) return undefined;
    const timer = setTimeout(() => {
      if (!composerRef.current?.fillDraft || askUsed.current) return;
      askUsed.current = true;
      const text = takeOfficeAsk();
      if (text) composerRef.current.fillDraft({ text });
      dropLaunchParams(embed);
    }, 0);
    return () => clearTimeout(timer);
  });
  // T1: a tool page's `?preset=<slug>`. With a hand-off (the person pressed
  // Generate there) the run starts at once with their text and file (only
  // for the same signed-in session; otherwise they wait for Send); with
  // none (a tile in All tools) the page's prompt fills the box. A Pro-only
  // page on a lower plan shows the upgrade sheet instead of running.
  const [presetInfo, setPresetInfo] = useState(null); // {slug, title, plan, needs_file}
  const [sheet, setSheet] = useState(null); // {kind:"upgrade", code, details} | {kind:"age"}
  const presetUsed = useRef(false);
  const presetReady = Boolean(launch.presetSlug) && !launchUsed && Boolean(isClient && controller) && allowed && !config.loading && config.enabled && mode === "synced" && !running && planStatus === "ready";
  useEffect(() => {
    if (!presetReady || presetUsed.current) return;
    presetUsed.current = true;
    const slug = launch.presetSlug;
    // Taken once: the param goes now, so no later router update or reload
    // can bring this chat back to the tool's start screen.
    dropLaunchParams(embed);
    (async () => {
      // Only the live pages' public fields reach the browser (never the catalog itself).
      const [pages, handoff] = await Promise.all([fetchToolPages().catch(() => []), takeToolHandoff(slug)]);
      const composer = composerRef.current;
      const page = pages.find((p) => p.slug === slug);
      const info = page ? { slug: page.slug, title: page.title, prompt: page.prompt, needs_file: page.needs_file, plan: page.plan } : null;
      if (!composer) return;
      if (!info) {
        // A page that is gone: keep what they typed, run nothing.
        if (handoff?.text) composer.fillDraft({ text: handoff.text });
        return;
      }
      setPresetInfo(info);
      if (handoff?.signedOut) trackToolEvent("signup_from_tool", slug);
      if (rankForPlan(displayPlan) < rankForPlan(info.plan)) {
        composer.fillDraft({ text: handoff?.text || info.prompt, preset: slug });
        setSheet({ kind: "upgrade", code: "plan_required", details: { min_plan: info.plan } });
        return;
      }
      /* Started at once only for the session that pressed Generate while
         signed in. Left signed out (or by someone else on this browser), the
         text and file wait in the box for this person to press Send. */
      if (handoff?.text) composer.startPreset({ text: handoff.text, file: handoff.file, assetId: handoff.assetId ?? null, assetIds: handoff.assetIds ?? null, preset: slug, send: mayAutoSend(handoff, sessionMarker()) });
      else composer.fillDraft({ text: info.prompt, attach: info.needs_file ? "file" : null, preset: slug });
    })().catch(() => {});
  }, [presetReady, launch.presetSlug, displayPlan, embed]);
  // The home page hero's message (lib/agentic-chat/hero-prompt.js): put in
  // the box and sent once, as if typed and sent here (user, 2026-12-13).
  // Only a plain new chat takes it (no launch link of its own), and only
  // once this person can run one: signed in (or a guest, 2026-12-15), plan
  // read, v2 switched on. A signed-in account below the plan never takes
  // it. Until then the note waits, so a sign-in that finishes later still gets
  // its message. Re-checked every render, like the office ask above, so a
  // composer that mounts a frame late is not missed.
  const heroUsed = useRef(false);
  const plainNewChat =
    !routeThreadId &&
    !launchUsed &&
    !(launch.projectId || launch.soulKey || launch.starter || launch.assistantId || launch.assetId || launch.toolId || launch.styleId || launch.motionId || launch.officeAsk || launch.presetSlug);
  // A guest takes it too (user, 2026-12-15): the landing hero sends signed-out visitors here, and the
  // composer's own guest rules (video card, guest credits, device-only) answer it. Not in the embed.
  const heroGuest = isClient && !signedIn && !embed && !bypass;
  const heroReady = plainNewChat && Boolean(isClient && controller) && (allowed || heroGuest) && !config.loading && config.enabled && !running && planStatus === "ready";
  useEffect(() => {
    if (!heroReady || heroUsed.current) return undefined;
    const timer = setTimeout(() => {
      const composer = composerRef.current;
      if (!composer?.startPreset || heroUsed.current) return;
      heroUsed.current = true;
      const text = takeHeroPrompt();
      if (text) composer.startPreset({ text, send: true });
    }, 0);
    return () => clearTimeout(timer);
  });
  const refusal = state.error && isSoulThreadUpgrade(state.error.code) ? null : state.error && (upgradeCopy({ code: state.error.code }) ? "upgrade" : null);
  const closeSheet = useCallback(() => {
    setSheet(null);
    if (refusal) controller?.clearError();
  }, [refusal, controller]);
  const shownSheet = sheet || (refusal === "upgrade" ? { kind: "upgrade", code: state.error.code, details: state.error.details } : null);
  // F27: today's allowance, refreshed after every finished turn.
  const [allowance, setAllowance] = useState(null);
  const turnsDone = state.turnsDone;
  useEffect(() => {
    if (!client.allowance || replay) return undefined;
    let alive = true;
    client
      .allowance()
      .then((a) => alive && setAllowance(a))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [client, replay, turnsDone]);
  const voice = useVoiceMode(controller);
  const [page, setPage] = useEmbedPage(embed, config.extension_origins, Boolean(controller) && !config.loading);
  const taskCache = useMemo(() => (api.listTasks ? createTaskCache(api) : null), [api]);
  useFilePolling(controller, repo, state.files);
  const lastTurnId = state.turns[state.turns.length - 1]?.id || null;
  // F18: one request per turn, kept for the screen's life (the BFF caches per run for 1 h too).
  const followupCache = useRef(new Map());
  const soulChat = Boolean(soul || waitingSoul);
  const videoGated = !soulChat && videoNeedsUpgrade({ signedIn, plan: displayPlan, planStatus });
  const guestSoulThreadGone =
    soulChat && !signedIn && isTempThreadId(routeThreadId) && state.error?.code === "thread_not_found";
  useEffect(() => {
    if (!guestSoulThreadGone || !controller) return;
    const slug = soulSlugRef.current;
    if (isSoulSlug(slug)) rewriteChatUrl(undefined, embed, slug);
    controller.clearError();
  }, [guestSoulThreadGone, controller, embed]);
  useEffect(() => {
    if (!signedIn || !controller || !soulChat || running || soulComingSoon) return undefined;
    let pending;
    let lock;
    let clear;
    try {
      pending = sendGate.readPendingSend?.();
      lock = sendGate.pendingSendLock;
      clear = sendGate.clearPendingSend;
    } catch {
      return undefined;
    }
    if (!pending || typeof lock?.take !== "function" || !lock.take()) return undefined;
    const timer = setTimeout(() => {
      controller.send({ text: pending, engine: "react" });
      try {
        clear?.();
      } catch {
        /* tests mock send-gate without this helper */
      }
      lock.release();
    }, 0);
    return () => {
      clearTimeout(timer);
      try {
        lock.release();
      } catch {
        /* ignore */
      }
    };
  }, [signedIn, controller, soulChat, running, soulComingSoon]);
  const loadFollowups = useCallback(
    (turnId) => {
      if (soulChat || !controller || !client.followups) return Promise.resolve([]);
      const run = controller.runOfTurn(turnId);
      if (!run?.runId) return Promise.resolve([]);
      if (!followupCache.current.has(run.runId)) {
        followupCache.current.set(
          run.runId,
          client
            .followups(run.runId, { hv: run.hv, question: run.question })
            .then((r) => (Array.isArray(r?.followups) ? r.followups.filter((f) => typeof f === "string" && isSafeFollowup(f)) : []))
            .catch(() => []),
        );
      }
      return followupCache.current.get(run.runId);
    },
    [controller, client, soulChat],
  );
  const threadLane = [...state.turns].reverse().find((turn) => turn.lane)?.lane || "standard";
  // Connector suggestions: synced chats in the app only (never temporary,
  // on-device, the extension's panel or a replay). Only turns sent on this
  // screen get a chip, never a saved chat's older questions.
  const suggestions = useConnectorSuggestions({ api, enabled: mode === "synced" && !embed && !replay && allowed && !soulChat, ...(getUserId ? { getUserId } : {}) });
  const [screenSince] = useState(() => Date.now());
  const suggestionFor = useCallback(
    (turnId) => {
      if (!suggestions) return null;
      const turn = state.turns.find((x) => x.id === turnId);
      if (!turn || !(turn.createdAt >= screenSince)) return null;
      return suggestions.match(turn.user?.text || "");
    },
    [suggestions, state.turns, screenSince],
  );

  const changeMode = (m) => {
    setModeChoice(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    voiceRef.current = voice;
    changeModeRef.current = changeMode;
  });

  // R3: one shared lookup of the chat's long tasks (panels whose run ended ask whether their task still runs).
  const longTaskStatus = useMemo(
    () => (mode === "synced" && api.longTasks && state.threadId ? longTaskLookup(api, state.threadId) : null),
    [mode, api, state.threadId],
  );

  const saveApprovalUsd = useMemo(
    () =>
      client.setPreferences
        ? async (usd) => {
            const out = await client.setPreferences({ approval_usd: usd });
            setApprovalUsd(clampApprovalUsd(out?.approval_usd) ?? usd);
            return out;
          }
        : null,
    [client],
  );

  // A9: what changes at each run start/end goes to the cards through this
  // store (card-actions.jsx), so `actions` below keeps its identity and the
  // cards don't all re-render; the callbacks read it when they are called.
  const [cardLive] = useState(() => createCardLive({ running, lastTurnId, images, turns: state.turns, suggestionFor }));
  useLayoutEffect(() => {
    cardLive.set({ running, lastTurnId, images, turns: state.turns, suggestionFor });
  }, [cardLive, running, lastTurnId, images, state.turns, suggestionFor]);

  const actions = useMemo(
    () => ({
      decide: (runId, approvalId, decision, opts) => controller?.decide(runId, approvalId, decision, opts),
      setApprovalLimit: saveApprovalUsd,
      approvalUsd,
      continueRun: (turnId) => controller?.continueTurn(turnId),
      // R3 task panel: Stop a long task (its own route), or the chat's live run.
      stopTask: mode === "synced" && api.stopLongTask ? (taskId) => api.stopLongTask(taskId) : null,
      stopRun: () => controller?.cancel(),
      longTaskStatus,
      retry: (turnId) => {
        if (mode === "synced" && client.imageFeedback) {
          for (const id of controller?.imageAssetsOfTurn?.(turnId) || []) client.imageFeedback(id, "regenerate").catch(() => {});
        }
        return controller?.retry(turnId);
      },
      imageFeedback: mode === "synced" && client.imageFeedback ? (id, event) => client.imageFeedback(id, event) : null,
      createVideo: (proposal, { runId, lane, request, edited } = {}) => {
        const source = videoSource(proposal.source_id, cardLive.get().images);
        if (!source) return Promise.reject(new Error(tx("agents:screen.video.sourceGone", "The picture for this video isn't available any more. Attach it again and ask for the video.")));
        return client.createVideo({
          action: "create",
          ...(request || videoRequest(proposal)),
          ...source,
          // The harness may know the start model as `model` (R1 M4's name) or `start_model`: both say where the ladder starts.
          ...((request || {}).start_model ? { model: request.start_model } : {}),
          // The card's Edit dialog changed something (R1 M4): Studio re-checks the values against the proposal's limits.
          ...(edited ? { edited: true } : {}),
          lane: lane || proposal.lane,
          run_id: runId,
          // Studio keeps a video-job row (with the prompt) only for a
          // synced chat; a temporary/device chat never reaches Studio.
          mode,
          ...(mode === "synced" && state.threadId ? { thread_id: state.threadId } : {}),
        });
      },
      videoStatus: (videoId) => client.createVideo({ action: "status", video_id: videoId }),
      videoJob: mode === "synced" ? (proposalId) => client.createVideo({ action: "job", proposal_id: proposalId }) : null,
      // Persist skipped / started so a reload or another device doesn't offer the card again.
      setCardState: (card, next) => saveCardState({ repo, threadId: state.threadId, turns: cardLive.get().turns, card, next }),
      // Read when called; a card that shows a label or a picture uses useImageLabeler / useImageSrcResolver to follow changes.
      imageLabel: (card) => labelForCard(cardLive.get().images, card),
      imageSrc: (ref) => imageSrcIn(cardLive.get().images, ref),
      tagImage: (img, opts) => composerRef.current?.tagImage(img, opts),
      send: (text, opts) => {
        if (soulComingSoon) {
          setSheet({ kind: "upgrade", code: "soul_coming_soon", details: {} });
          return null;
        }
        if (guestCreditsOutRef.current) return null;
        if (videoGated && isVideoRequest(text)) return controller?.addLocalTurn({ text, reply: videoSuggestionReply(text) });
        return controller?.send({ text, ...(Array.isArray(opts?.attachments) ? { attachments: opts.attachments } : {}) });
      },
      getDocument: mode === "synced" && client.getDocument ? (id) => client.getDocument(id) : null,
      readAloud: player,
      isLastTurn: (turnId) => turnId === cardLive.get().lastTurnId && !cardLive.get().running,
      followups: soulChat ? null : loadFollowups,
      soulChat,
      // Cards that answer a guest or a Free account differently (the error card, the video card's hand-off).
      signedIn,
      // A guest's Mature-content refusal card offers Sign in (cards/mature-blocked-card.jsx).
      requireSignIn: (text) => requireSignInRef.current(text),
      // Mature content needs a confirmed age on any plan, which Privacy settings confirms when the switch is turned on.
      // null while the plan is unknown, so the refusal card never offers an upgrade during a load (user, 2026-12-15).
      matureAllowed: bypass || planStatus === "ready" ? true : null,
      videoGated,
      soulName: soul?.name || "",
      rerun: soulChat
        ? null
        : (turnId, driver) => {
        if (cardLive.get().running) return null;
        if (mode === "synced" && client.imageFeedback) {
          for (const id of controller?.imageAssetsOfTurn?.(turnId) || []) client.imageFeedback(id, "regenerate").catch(() => {});
        }
        return controller?.retry(turnId, { driver });
      },
      retryUnfiltered: mature ? (turnId) => (cardLive.get().running ? null : controller?.retry(turnId, { lane: "uncensored" })) : null,
      /* Edit the latest request (user, 2026-12-17): a retry of that turn with new words.
         Not in Soul chats, the extension embed, or a replay. */
      editTurn:
        soulChat || embed || replay
          ? null
          : (turnId, text) => {
              if (cardLive.get().running) return null;
              if (mode === "synced" && client.imageFeedback) {
                for (const id of controller?.imageAssetsOfTurn?.(turnId) || []) client.imageFeedback(id, "regenerate").catch(() => {});
              }
              return controller?.editTurn(turnId, text);
            },
      openPrivacy: embed ? null : () => openSettings("privacy"),
      drivers: config.drivers || null,
      mode,
      memory: mode === "synced" ? { accept: (body) => api.acceptMemory(body), undo: (id) => api.undoMemory(id) } : null,
      threadId: state.threadId,
      scheduled: mode === "synced" ? taskCache : null,
      surface: embed ? EMBED_SURFACE : null,
      connectorSuggestion: suggestions ? (turnId) => cardLive.get().suggestionFor?.(turnId) || null : null,
      dismissConnectorSuggestion: suggestions ? suggestions.dismiss : null,
      // R1 media cards: job progress, own-confirm price, image versions (stored chats only).
      media: mode === "synced" ? api : null,
    }),
    [controller, client, mode, player, loadFollowups, config.drivers, repo, state.threadId, api, taskCache, embed, replay, mature, approvalUsd, saveApprovalUsd, suggestions, longTaskStatus, cardLive, soulChat, soul?.name, soulComingSoon, videoGated, signedIn, bypass, planStatus],
  );

  // First paint: the chat itself while /config and the plan load, instead
  // of a blank screen; the draft is typeable and Send waits for both
  // (Composer `sendPending`). Signed-out visitors and a server kill switch
  // still get their gate once config answers; the Pro gate only shows on a
  // settled plan (never while a Pro user's plan is loading).
  const planPending = !bypass && signedIn && (planStatus === "loading" || planStatus === "idle");
  const soulSurface = Boolean(soul || waitingSoul || launch.soulKey);
  // The extension's side panel still asks a guest to sign in (it opens the app to do it).
  const guestChat = !signedIn && !embed;
  const mayBeAllowed = bypass || soulSurface || guestChat || (signedIn && (planPending || canUseAgenticV2(displayPlan)));
  const shell = Boolean(isClient && controller) && mayBeAllowed && (config.loading || (config.enabled && planPending));
  // Photo styles gallery (?asset=&style= / &motion=): once the chat can
  // send, the picture goes in as the next @imgN with its message. Sent
  // straight away only when the gallery armed the one-time nonce in this
  // tab; otherwise (anyone's link) it waits in the composer for Send.
  const styleLaunchUsed = useRef(false);
  const launchReady = Boolean(isClient && controller) && allowed && !config.loading && config.enabled && !shell && mode === "synced" && !running;
  useEffect(() => {
    const kind = launch.styleId ? "style" : launch.motionId ? "motion" : null;
    if (!kind || !launch.assetId || styleLaunchUsed.current || launchUsed || !launchReady) return undefined;
    const timer = setTimeout(() => {
      const composer = composerRef.current;
      if (!composer?.pickImage || styleLaunchUsed.current) return;
      styleLaunchUsed.current = true;
      const id = kind === "style" ? launch.styleId : launch.motionId;
      const label = labelAt((images?.length || 0) + 1);
      const text = kind === "style" ? styleMessage(label, id) : motionMessage(label, id);
      const src = assetSrc(launch.assetId);
      dropLaunchParams(embed);
      if (!text) return;
      if (consumeStyleLaunch({ assetId: launch.assetId, kind, id })) {
        controller.send({ text, attachments: [{ asset_id: launch.assetId, label, preview: src, name: `@${label}` }] });
        return;
      }
      composer.pickImage({ asset_id: launch.assetId, src });
      composer.setText(text);
      composer.focus?.();
    }, 0);
    return () => clearTimeout(timer);
  });
  let body;
  if (!isClient || !controller || (config.loading && !shell)) {
    body = <div className="flex-1" />;
  } else if (!config.loading && !config.enabled) {
    const href = config.fallback === "classic" ? "/chat" : AGENTIC_CHAT_PATH;
    body = (
      <Gate
        icon={AgenticChatIcon}
        title={t("screen.off.title", "Agentic Chat is taking a break")}
        body={config.message || t("screen.off.body", "The new Agentic Chat is switched off right now.")}
        action={
          <a href={config.fallback === "classic" ? href : `${href}?v=1`} className={linkBtn}>
            {config.fallback === "classic" ? t("screen.off.openChat", "Open chat") : t("screen.off.classic", "Use the classic Agentic Chat")}
          </a>
        }
      />
    );
  } else if (!bypass && soulComingSoon && !shell) {
    body = (
      <Gate
        icon={Lock}
        title={t("screen.soulSoon.title", "Coming soon")}
        body={soul?.name ? t("screen.soulSoon.bodyNamed", "{{name}} isn't available to chat yet.", { name: soul.name }) : t("screen.soulSoon.body", "This Soul isn't available to chat yet.")}
        action={
          <a href={SOULS_CATALOG_PATH} className={linkBtn} data-testid="soul-coming-soon-catalog">
            {t("screen.soulSoon.browse", "Browse Souls")}
          </a>
        }
      />
    );
  } else if (!bypass && !signedIn && !soulSurface && !shell && embed) {
    body = (
      <Gate
        icon={Lock}
        title={t("screen.signIn.title", "Sign in to use Agentic Chat")}
        body={t("screen.signIn.body", "Sign in or create a free account to use Agentic Chat.")}
        action={
          <a href={AGENTIC_CHAT_PATH} target="_blank" rel="noopener noreferrer" className={linkBtn}>
            {t("screen.signIn.openApp", "Open heyOpen to sign in")}
          </a>
        }
      />
    );
  } else if (!bypass && signedIn && planStatus === "error" && !shell) {
    // A failed lookup (e.g. the API restarting) is not "not on Pro".
    body = <PlanCheckFailed reload={reloadPlan} />;
  } else if (!allowed && !shell && signedIn && !soulChatOpen) {
    body = (
      <Gate
        icon={Lock}
        title={t("screen.pro.title", "Agentic Chat is a Pro feature")}
        body={t("screen.pro.body", "Agentic Chat is available to members on the Pro plan and above.")}
        action={
          <a href={SUBSCRIPTION_PATH} className={linkBtn}>
            {t("screen.pro.viewPlans", "View Plans")}
          </a>
        }
      />
    );
  } else {
    body = (
      <AgenticV2RuntimeProvider controller={controller}>
        {/* Quick Chat's top bar (app-header.jsx HeaderBar): the same padding
            and the split line under it (user, 2026-12-14). With nothing in
            either side (a replay, say) the bar and its line are not drawn. */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5 [&:not(:has(>*>*))]:hidden" data-testid="chat-header">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {soul ? (
              <>
                {/* Who the Soul is: avatar and a name pill that opens the info pop-up. */}
                <button
                  type="button"
                  onClick={() => setSoulInfoOpen(true)}
                  className="group inline-flex min-w-0 items-center gap-2 rounded-full py-0.5 pl-0.5 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  aria-haspopup="dialog"
                  aria-label={t("screen.soul.about", "About {{name}}", { name: soul.name })}
                  data-testid="header-soul"
                >
                  {soul.image_url ? (
                    <img src={soul.image_url} alt="" className="size-8 shrink-0 rounded-full object-cover object-[50%_20%]" width={32} height={32} decoding="async" />
                  ) : (
                    <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-sm font-semibold text-ink">
                      {soul.name?.slice(0, 1) || "S"}
                    </span>
                  )}
                  <span className="inline-flex h-8 min-w-0 max-w-[18rem] items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3 text-sm backdrop-blur-sm transition-colors group-hover:bg-selected">
                    <span className="truncate font-medium text-ink">{soul.name}</span>
                    {soul.role ? <span className="truncate text-muted max-sm:hidden">{soul.role}</span> : null}
                    <ChevronDown className="size-3.5 shrink-0 text-muted" aria-hidden />
                  </span>
                </button>
                <AllSoulsLink soul={soul} label={t("screen.soul.allSouls", "All Souls")} />
                <SoulInfoDialog soul={soul} open={soulInfoOpen} onClose={() => setSoulInfoOpen(false)} />
              </>
            ) : null}
            {assistant ? (
              <span className="inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-ink" title={assistant.description || assistant.name} data-testid="header-assistant">
                <span aria-hidden>{assistantBadge(assistant).emoji}</span>
                <span className="truncate">{assistantBadge(assistant).name}</span>
              </span>
            ) : null}
            {shownProject ? (
              <a href={`${AGENTIC_CHAT_PATH}/projects?id=${encodeURIComponent(shownProject.id)}`} className="inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs text-muted hover:text-ink" data-testid="header-project">
                <span aria-hidden>{shownProject.emoji || "📁"}</span>
                <span className="truncate">{shownProject.name}</span>
              </a>
            ) : null}
            {shownProject && mode === "synced" && api.projectFiles && api.deleteFile ? <ProjectFiles projectId={shownProject.id} api={api} /> : null}
          </div>
          <div className="flex items-center gap-0.5">
            {/* {!replay && api.unreadCount ? <NotificationBell api={api} newTab={embed} /> : null} */}
            {/* Where the chat is kept, top right like Quick Chat's Memory
                (user, 2026-12-14). Not in the extension's side panel, a replay
                or a Soul chat. The mode is picked before the first message;
                after that it only shows. The Mature pill was removed from here
                (user, 2026-12-15): Mature content is set in Settings → Privacy. */}
            {!embed && !replay && !soulChat ? <ChatModeSelect mode={mode} onChange={started || !signedIn ? undefined : changeMode} /> : null}
            {embed ? (
              <a
                href={mode === "synced" && state.threadId ? `${AGENTIC_CHAT_PATH}/${state.threadId}` : AGENTIC_CHAT_PATH}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:bg-selected hover:text-ink"
                data-testid="embed-open-tab"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {t("screen.header.openTab", "Open in a tab")}
              </a>
            ) : null}
            {mode === "synced" && state.threadId ? <HeaderButton icon={Share2} label={t("common:actions.share", "Share")} onClick={() => setShareOpen(true)} testId="share-link" /> : null}
          </div>
        </div>
        {shownSheet?.kind === "upgrade" ? <UpgradeSheet code={shownSheet.code} details={shownSheet.details} toolTitle={presetInfo?.title || null} onClose={closeSheet} /> : null}
        {shareOpen ? <ShareDialog api={api} threadId={state.threadId} mode={mode} lane={threadLane} onClose={() => setShareOpen(false)} /> : null}
        <CardActionsContext.Provider value={actions}>
        <CardLiveContext.Provider value={cardLive}>
          {/* Until the first message, the welcome, the message box and the
              pills sit together in the middle of the screen, as in Quick Chat.
              The same elements stay mounted after the first send and only
              their classes change, so the box keeps its draft, files and
              uploads. The spacers centre the group; when it is taller than
              the screen they shrink to nothing and the group scrolls. */}
          <div className={`flex min-h-0 flex-1 flex-col ${started ? "" : "overflow-y-auto"}`} data-testid="chat-stage" data-centred={started ? undefined : ""}>
          {started ? null : <div className="min-h-0 flex-1" aria-hidden />}
          <ThreadView
            fill={started}
            lead={soul?.opening_message && state.turns.length ? <SoulGreeting soul={soul} /> : null}
            empty={
              soul || waitingSoul ? (
                <SoulChatEmpty
                  soul={soul}
                  showStarters={!soulHasHistory}
                  startersDisabled={shell}
                  onStarter={(text) => {
                    if (soulComingSoon) {
                      setSheet({ kind: "upgrade", code: "soul_coming_soon", details: {} });
                      return;
                    }
                    if (guestCreditsOut) return;
                    controller.send({ text, engine: "react" });
                  }}
                />
              ) : assistant ? (
                <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 px-4 py-20 text-center" data-testid="assistant-empty">
                  <span className="text-4xl" aria-hidden>
                    {assistant.emoji || "🤖"}
                  </span>
                  <h1 className="font-display text-3xl font-medium tracking-tight text-ink">{assistant.name}</h1>
                  {assistant.description ? <p className="text-sm text-muted">{assistant.description}</p> : null}
                  {Array.isArray(assistant.starters) && assistant.starters.length ? (
                    <div className="mt-2 flex flex-wrap justify-center gap-2">
                      {assistant.starters.slice(0, 4).map((st) => (
                        <button key={st} type="button" disabled={shell} onClick={() => controller.send({ text: st, engine: assistant.deep ? "planner" : "react" })} className="rounded-xl border border-line px-3 py-1.5 text-sm text-ink hover:bg-selected" data-testid="assistant-starter">
                          {st}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <ChatWelcome
                  title={shownProject ? t("screen.home.projectTitle", "New chat in {{project}}", { project: shownProject.name }) : undefined}
                  subtitle={mode === "temporary" ? t("screen.home.temporary", "Temporary chat: nothing is saved.") : undefined}
                />
              )
            }
          />
          {state.loading ? <p className="text-center text-xs text-faint">{t("screen.loading", "Loading…")}</p> : null}
          {/* Out of credits, signed in: Quick Chat's blue upgrade / top-up notice (user, 2026-12-15), not the generic banner. */}
          {state.error && !refusal && !guestSoulThreadGone && signedIn && state.error.code === "no_credits" ? (
            <AgenticCreditsNotice onDismiss={() => controller.clearError()} />
          ) : state.error && !refusal && !guestSoulThreadGone && BUSY_NOTICE_CODES.has(state.error.code) ? (
            /* "Answers in progress, wait": Quick Chat's blue notice with its own ×, lined up with the composer
               card (px-4 = the composer's gutter), not the grey row (user, 2026-12-15). Same sentence. */
            <div className="mx-auto mb-2 w-full max-w-3xl px-4" data-testid="busy-notice" data-code={state.error.code}>
              <InfoNotice tone="info" onDismiss={() => controller.clearError()}>
                {friendlyError(state.error)}
              </InfoNotice>
            </div>
          ) : state.error && !refusal && !guestSoulThreadGone && !guestRefused ? (
            <div role="alert" className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-2 text-sm" data-testid="thread-error">
              <span className="text-ink">
                {state.error.code === "driver_not_allowed" ? t("screen.error.driverNotAllowed", "That model can't answer in this conversation. Pick another one.") : friendlyError(state.error)}
                {(state.error.code === "mature_off" || state.error.code === "adult_not_allowed") && !embed ? (
                  <>
                    {" "}
                    <button type="button" className="underline" onClick={() => openSettings("privacy")} data-testid="mature-off-open-privacy">
                      {t("screen.error.matureOn", "Turn on Mature content")}
                    </button>
                  </>
                ) : null}
                {state.error.code === "upgrade_required" ? (
                  <>
                    {" "}
                    <a href={SUBSCRIPTION_PATH} className="underline">
                      {t("screen.error.viewPlans", "View plans")}
                    </a>
                  </>
                ) : null}
                {!signedIn && isGuestSignInCode(state.error.code) && !embed ? (
                  <>
                    {" "}
                    <button type="button" className="underline" onClick={() => requireSignIn()} data-testid="thread-error-signin">
                      {t("screen.signIn.button", "Sign in")}
                    </button>
                  </>
                ) : null}
              </span>
              <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => controller.clearError()}>
                {t("screen.error.dismiss", "Dismiss")}
              </button>
            </div>
          ) : null}
          {state.laneNotice === "mature_off_thread" && !mature && !embed ? (
            /* The top-up card's frame (credits-notice.jsx): the blue InfoNotice,
               the action as its button, and a close icon (user, 2026-12-16). */
            <div className="mx-auto mb-2 w-full max-w-3xl px-4" data-testid="lane-notice">
              <InfoNotice
                tone="info"
                onDismiss={() => controller.clearLaneNotice()}
                action={
                  <InfoNoticeAction onClick={() => openSettings("privacy")} data-testid="lane-notice-open-privacy">
                    {t("screen.laneNoticeOpen", "Open Privacy")}
                  </InfoNoticeAction>
                }
              >
                {t("screen.laneNoticeText", "This chat was Unfiltered. Turn on Mature content in Privacy to continue it unfiltered.")}
              </InfoNotice>
            </div>
          ) : null}
          <AllowanceNotice allowance={allowance} />
          {guestCreditsOut ? (
            <div className="mx-auto mb-2 w-full max-w-3xl px-4" data-testid="guest-credits-notice">
              <GuestCreditsNotice onSignIn={() => requireSignIn()} />
            </div>
          ) : null}
          {mode === "synced" && state.threadId && !embed && !soulChat ? <LongTasksStrip threadId={state.threadId} api={api} running={running} /> : null}
          {VOICE_MODE_ENABLED ? <VoiceModeBar voice={voice} /> : null}
          {guestSpends ? <GuestCreditsLine signedIn={signedIn} /> : null}
          <Composer
            // One composer per chat: a draft or tagged picture never moves to another chat.
            key={threadEpoch}
            ref={composerRef}
            running={running}
            sendPending={shell}
            mode={mode}
            soulChat={soulChat}
            onSend={async (msg) => {
              if (soulComingSoon) {
                setSheet({ kind: "upgrade", code: "soul_coming_soon", details: {} });
                return null;
              }
              /* Out of guest credits: nothing is sent, the text stays in the
                 box, and the card above says why. */
              if (guestCreditsOut) return null;
              if (videoGated && isVideoRequest(msg?.text)) return controller.addLocalTurn({ text: msg.text, reply: videoSuggestionReply(msg.text) });
              const payload = soulChat ? { ...msg, engine: "react", documents: undefined, preset: undefined, template_id: undefined } : msg;
              if (payload.preset) {
                const created = await controller.send(payload);
                if (created?.turn_id) presetTurn.current = { slug: payload.preset, turnId: created.turn_id };
                return created;
              }
              if (soulChat || !page) {
                const sent = await controller.send(payload);
                /* Refused at start (e.g. the server's 429 guest_limit): re-read
                   the balance so the card can take over. */
                if (!sent && guestSpends) refreshGuestCredits();
                return sent;
              }
              const started = await controller.send({ ...payload, documents: [page, ...(payload.documents || [])] });
              if (started) setPage(null);
              return started;
            }}
            placeholder={
              guestCreditsOut
                ? guestLimit.reason === "insufficient"
                  ? t("chat:composer.placeholder.guestInsufficient", "Not enough free credits for this request")
                  : t("chat:composer.placeholder.guestCredits", "You\u2019ve used your free credits")
                : page
                ? page.mode === "selection"
                  ? t("screen.page.askSelection", "Ask about the selected text…")
                  : t("screen.page.askPage", "Ask about this page…")
                : soul
                  ? t("screen.soul.placeholder", "Message {{name}}…", { name: soul.name })
                  : undefined
            }
            extraChips={
              soulChat ? null : page ? (
                <span className="inline-flex h-8 max-w-full items-center gap-1.5 rounded-lg border border-line bg-raised px-2 text-xs text-ink" data-testid="page-chip" title={page.url}>
                  <Globe className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                  <span className="truncate">{pageChipLabel(page)}</span>
                  <button type="button" aria-label={t("screen.page.remove", "Remove the page")} className="text-muted hover:text-ink" onClick={() => setPage(null)} data-testid="page-chip-remove">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ) : null
            }
            onStop={() => controller.cancel()}
            uploadImage={repo.uploadImage ? (file, info) => repo.uploadImage(file, { threadId: state.threadId, mime: info?.mime }) : undefined}
            threadImages={images}
            listLibrary={mode === "synced" && repo.listLibraryImages ? () => repo.listLibraryImages({ includeUncensored: mature }) : undefined}
            uploadFile={soulChat ? undefined : mode === "synced" && repo.uploadFile ? (file, info) => repo.uploadFile(file, { threadId: state.threadId, lane: threadLane, mime: info?.mime }) : undefined}
            files={soulChat ? [] : state.files || []}
            onFileAdded={soulChat ? undefined : (f) => controller.addFile(f)}
            onFileRemove={soulChat ? undefined : (id) => controller.detachFile(id)}
            extraActions={VOICE_MODE_ENABLED ? <VoiceModeButton voice={voice} disabled={running || shell} /> : null}
            leftActions={soulChat || !ASSISTANTS_ENABLED ? null : <AssistantPicker api={api} value={assistant} onChange={pickAssistant} disabled={running || shell} />}
            deepDefault={soulChat ? false : assistant ? Boolean(assistant.deep) : undefined}
            footnote={soulChat ? t("screen.footnote.souls", "Souls are AI characters, not real people.") : started ? undefined : t("screen.footnote.hostedModels", "Agentic Chat uses hosted models, so your privacy level setting doesn't apply here.")}
            onOptimize={soulChat ? undefined : client.optimizePrompt ? (text) => client.optimizePrompt(text, { lane: threadLane }).then((r) => r?.text || "") : undefined}
            // Quick Chat's starter pills, on an empty chat only. A Soul or an
            // assistant brings its own starters, so they get none (as Quick
            // Chat hides them for an agent chat).
            belowBox={started || soul || waitingSoul || assistant ? null : <ChatSuggestions onPick={(text) => composerRef.current?.fillDraft?.({ text })} />}
          />
          {started ? null : <div className="min-h-0 flex-1" aria-hidden />}
          </div>
          <ChatImageViewer />
        </CardLiveContext.Provider>
        </CardActionsContext.Provider>
      </AgenticV2RuntimeProvider>
    );
  }

  const screen = (
    <div className={`relative flex min-h-0 flex-col bg-canvas ${embed ? "h-dvh" : "h-full"}`} data-testid="agentic-v2-screen" data-mode={mode} data-surface={embed ? EMBED_SURFACE : undefined}>
      {soul?.image_url || soul?.cover_url ? (
        /* The Soul's portrait, slightly visible and not blurred (user, 2026-12-14):
           faint behind the top of the page, under a canvas wash
           so the text stays readable, and faded out before the chat box.
           The portrait, not the banner: banners often 404. */
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_bottom,#000_0%,#000_30%,transparent_78%)]">
          <img src={soul.image_url || soul.cover_url} alt="" className="h-full w-full object-cover object-[50%_22%] opacity-20 dark:opacity-[0.22]" data-testid="soul-cover" decoding="async" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_30%,transparent_0%,var(--color-canvas)_85%)] opacity-70" />
        </div>
      ) : null}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">{body}</div>
    </div>
  );
  // The extension's side panel is narrow and has its own frame: no app shell.
  return embed ? screen : <AppShell>{screen}</AppShell>;
}
