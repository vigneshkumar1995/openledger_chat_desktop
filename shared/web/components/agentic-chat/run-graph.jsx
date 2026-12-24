/**
 * The Agentic Chat run diagram — a pipeline rail.
 * ------------------------------------------------------------------
 *     ●  Routing your question                      ✓
 *     │
 *     ├─●  Web Research                             ✓
 *     ├─●  Latest News                              ⟳
 *     │
 *     │   ⌄ Crypto Market Data not needed
 *     │
 *     ●  Writing the answer                         ⟳
 *
 * ⚠️ NOTHING HERE IS MEASURED, AND THAT IS THE POINT.
 *
 * This replaces a centred hub-and-spoke whose connecting curves were
 * computed from live getBoundingClientRect readings, re-measured on a
 * ResizeObserver and on a 260ms timeout after each tier mounted. Three
 * faults came out of that, all measured before this was written:
 *
 *   - THE CURVES CROSSED THE CARDS, unavoidably. Five specialists in a
 *     centred wrapping row put the fifth on its own line, so every
 *     specialist→synthesizer curve swept across the node beneath it.
 *     Any centred hub-and-spoke whose middle tier wraps does this.
 *   - ON MOBILE IT BECAME A SKEWER. Every node centred means every
 *     bezier collapses to one vertical line through the middle of all
 *     five stacked cards. Measured at 390px: 7 rows, 411px of diagram
 *     on an 844px screen.
 *   - THE LINES LAGGED THE NODES by the length of that timeout.
 *     Measured: 0 edges on the frame the specialist row appeared.
 *
 * A rail with branch stubs has none of those properties. Each connector
 * is a short stub from the rail to its own row, so crossing is
 * impossible by construction; the geometry depends only on where a row
 * sits, so there is nothing to measure, nothing to re-measure on
 * resize, and no frame where the nodes are drawn but the lines are not.
 * The layout model is identical at every width — only the card width
 * changes — which is the whole responsive story.
 *
 * ⚠️ IT MUST SURVIVE IDS AND STATUSES IT HAS NEVER HEARD OF. The graph
 * is driven by NDJSON from the orchestration harness, a separate
 * service that can add a node or a state without this repo changing.
 * An unknown id renders with a fallback icon and its own id as a label;
 * an unknown status renders as pending. Neither throws.
 */

"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Brain,
  Check,
  ChevronDown,
  CircleAlert,
  Coins,
  Globe,
  Loader2,
  Newspaper,
  Route,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { AGENTIC_CHAT_NODES, AGENTIC_CHAT_SPECIALIST_IDS } from "@/lib/agentic-chat/constants";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";

const NODE_ICON = {
  router: Route,
  general: Brain,
  web_research: Globe,
  crypto_research: Coins,
  news: Newspaper,
  market_sentiment: TrendingUp,
  synthesizer: Sparkles,
};
/** An id the harness invented since this file was written. */
const FALLBACK_ICON = Sparkles;

const STARTED = (s) => Boolean(s) && s !== "idle";
const SETTLED = (s) => s === "done" || s === "skipped" || s === "error";

/** Raw status -> the four states the design distinguishes. */
function visualFor(status) {
  if (status === "running") return "running";
  if (status === "done") return "done";
  if (status === "error") return "failed";
  if (status === "skipped") return "skipped";
  return "pending";
}

/* tm() renders a node label whether it is a plain string or a msg() descriptor. */
function labelFor(t, id) {
  return tm(t, AGENTIC_CHAT_NODES.find((n) => n.id === id)?.label) || id;
}

/**
 * The tile a node's icon sits in.
 *
 * ⚠️ THE STATE IS READABLE WITHOUT THE GLYPH. The design this replaces
 * encoded all four states in a 14px mark on the card's right edge, so
 * pending, idle, skipped and done were a squint apart. Here the border,
 * the fill and the icon's own colour carry it, and the glyph only
 * confirms what the tile already said.
 */
const TILE = {
  /**
   * ⚠️ line-STRONG, NOT line. --color-line is #e9e8e4 against a
   * #f5f4f0 light canvas — 1.11:1, measured, which is a dashed border
   * nobody can see. The same token reads fine in dark (1.34:1), so the
   * fault was invisible from one theme. line-strong is 1.65:1 light and
   * 1.91:1 dark: quiet next to a running node's 19:1, but present.
   * Same trap the widget skeletons fell into; see --skeleton-base.
   */
  pending: "border-dashed border-line-strong bg-transparent text-faint",
  running: "border-accent bg-accent/10 text-accent node-live",
  done: "border-accent/40 bg-accent/10 text-accent",
  failed: "border-danger/50 bg-danger/10 text-danger",
  skipped: "border-line-strong bg-transparent text-faint opacity-60",
};

function Tile({ icon: Icon, state }) {
  return (
    <span
      className={`relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-lg border ${TILE[state] || TILE.pending}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </span>
  );
}

function StatusMark({ state }) {
  const { t } = useTranslation("chat");
  if (state === "running") {
    return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" aria-label={t("agentic.graph.status.running", "Running")} />;
  }
  if (state === "done") return <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-label={t("agentic.graph.status.done", "Done")} />;
  if (state === "failed") {
    return <CircleAlert className="h-3.5 w-3.5 shrink-0 text-danger" aria-label={t("agentic.graph.status.failed", "Failed")} />;
  }
  return null;
}

/**
 * The rail itself, drawn inside a row's left column.
 *
 * `x-[13px]` is the centre of a 28px (w-7) column, so the line runs
 * through the middle of every tile that sits in that column — which is
 * what makes hubs read as being ON the rail and agents as branching off
 * it.
 *
 * @param {object} props
 * @param {boolean} props.lit  the run has reached this segment
 * @param {boolean} [props.flowing]  data is moving through it right now
 * @param {string} props.className  which part of the row it spans
 */
function Rail({ lit, flowing = false, className }) {
  return (
    <span
      aria-hidden
      className={`absolute left-[13px] w-px ${className} ${
        lit ? "bg-accent" : "bg-line-strong"
      } ${flowing ? "rail-flow" : ""}`}
    />
  );
}

/**
 * One row of the diagram.
 *
 * A HUB (router, synthesizer) puts its tile on the rail. An AGENT is
 * indented by one column and reaches the rail with a horizontal stub —
 * that offset is the whole "split into parallel work, join back"
 * reading, and it costs one extra 28px column rather than any geometry.
 */
function Row({ id, state, indent, lit, flowing, last, children }) {
  const Icon = NODE_ICON[id] || FALLBACK_ICON;
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }}
      transition={{ duration: 0.22 }}
      className="flex items-stretch"
    >
      {indent ? (
        <div className="relative w-7 shrink-0">
          {/* The main rail runs PAST an agent row — it does not stop at
              one — so this spans the full height whatever the row's
              own state is. */}
          <Rail lit={lit} flowing={flowing} className="top-0 bottom-0" />
          {/* The branch stub, at the tile's vertical centre. Rows are
              items-start with a 28px tile, so that centre is 14px. */}
          <span
            aria-hidden
            className={`absolute left-[13px] top-[14px] h-px w-[15px] ${lit ? "bg-accent" : "bg-line-strong"}`}
          />
        </div>
      ) : null}

      <div className="relative w-7 shrink-0">
        <Tile icon={Icon} state={state} />
        {/*
          ⚠️ HUBS ONLY. A hub sits ON the rail, so it continues the line
          downward from its own tile. An AGENT is indented — the main
          rail is already running past it in the gutter to the left — so
          drawing here too put a second 1px line under every agent tile:
          a 12px tail to nowhere, sitting over the body column. Measured
          at x=41 against a body edge of x=28.
        */}
        {!last && !indent ? <Rail lit={lit} flowing={flowing} className="top-7 bottom-0" /> : null}
      </div>

      <div className={`min-w-0 flex-1 pl-3 ${last ? "pb-0" : "pb-3"}`}>{children}</div>
    </motion.div>
  );
}

/** Label + status mark, shared by hubs and agents. */
function RowBody({ id, state, hub }) {
  const { t } = useTranslation("chat");
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span
        className={`min-w-0 truncate ${hub ? "text-[15px] font-medium" : "text-sm"} ${
          state === "pending" ? "text-muted" : "text-ink"
        }`}
      >
        {labelFor(t, id)}
      </span>
      <StatusMark state={state} />
    </div>
  );
}

/**
 * The agents the router considered and turned down.
 *
 * ⚠️ A REJECTED AGENT IS NOT A STEP, so it does not get a step's space.
 * It used to render as a full card at 40% opacity with a dash on the
 * right — the same size and shape as an agent that did the work. This
 * keeps the information (the harness really does say "skipped", and
 * that is a fact about the routing decision) at the weight it deserves.
 */
function SkippedChip({ ids }) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  if (ids.length === 0) return null;
  return (
    <motion.div layout="position" className="flex items-stretch">
      <div className="relative w-7 shrink-0">
        <Rail lit className="top-0 bottom-0" />
      </div>
      <div className="min-w-0 flex-1 pb-3 pl-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-xs text-muted transition-colors hover:text-ink"
        >
          {t("agentic.graph.skipped", {
            count: ids.length,
            defaultValue_one: "{{count}} agent not needed",
            defaultValue_other: "{{count}} agents not needed",
          })}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
        {open ? (
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {ids.map((id) => (
              <li
                key={id}
                className="rounded-full border border-line px-2 py-0.5 text-xs text-faint"
              >
                {labelFor(t, id)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </motion.div>
  );
}

/**
 * @param {object} props
 * @param {Record<string, string>} props.nodeStatuses
 * @param {boolean} [props.collapsed] the answer has landed, so the
 *   diagram stands down to one line rather than holding its full height
 *   above every finished turn.
 *
 * ⚠️ THE SUMMARY CARRIES NO ELAPSED TIME, AND THAT IS DELIBERATE.
 * It did at first, timed from this component's own mount — which broke
 * in exactly the case it existed for. A thread's first turn ends with
 * router.replace promoting /agentic-chat to /agentic-chat/<id>, the
 * diagram remounts, and the new instance froze a clock that had just
 * started: every finished run reported "0.0s" (measured: frozen 0 while
 * elapsed climbed from 1.56s on the replacement). Timing it in the
 * screen instead moved the same problem up a level — that state does
 * not survive the promotion either, so a FIRST turn would show nothing
 * and a FOLLOW-UP would show a number. A figure that appears on some
 * turns and not others is worse than no figure, so the honest thing is
 * the count, which is read from the statuses and cannot go stale.
 * Restoring it means persisting the duration with the run itself.
 */
export function RunGraph({ nodeStatuses, collapsed = false }) {
  const { t } = useTranslation("chat");
  const statuses = nodeStatuses || {};
  const reduced = useReducedMotion();
  const [expanded, setExpanded] = useState(false);

  const routerState = visualFor(statuses.router);
  const routerSettled = SETTLED(statuses.router);

  /**
   * ⚠️ BEFORE THE ROUTER DECIDES, EVERY AGENT IS A CANDIDATE; AFTER IT
   * DECIDES, ONLY THE CHOSEN ONES ARE STEPS.
   *
   * The roster is shown dimmed while routing, then the ones the router
   * passed over animate away and the chosen ones light up — which turns
   * the routing decision into something the reader watches happen,
   * rather than a static list that looks the same for every question.
   * An id with no event at all was never chosen; "skipped" is an
   * explicit rejection and is reported separately.
   */
  const chosen = AGENTIC_CHAT_SPECIALIST_IDS.filter((id) => STARTED(statuses[id]));
  const skipped = chosen.filter((id) => statuses[id] === "skipped");
  const working = chosen.filter((id) => statuses[id] !== "skipped");
  const agents = routerSettled ? working : AGENTIC_CHAT_SPECIALIST_IDS;

  const synthStarted = STARTED(statuses.synthesizer);
  const synthState = visualFor(statuses.synthesizer);

  const ranCount = working.length;

  if (collapsed && !expanded) {
    return (
      <motion.button
        type="button"
        layout
        onClick={() => setExpanded(true)}
        className="inline-flex items-center gap-2 self-start rounded-lg px-1 py-0.5 text-sm text-muted transition-colors hover:text-ink"
      >
        <Route className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {t("agentic.graph.routedTo", {
          count: ranCount,
          defaultValue_one: "Routed to {{count}} agent",
          defaultValue_other: "Routed to {{count}} agents",
        })}
        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </motion.button>
    );
  }

  return (
    <motion.div
      layout={reduced ? false : "position"}
      className="flex w-full flex-col"
      role="group"
      aria-label={t("agentic.graph.aria", "How this answer was produced")}
    >
      <Row id="router" state={routerState} lit={routerSettled} flowing={routerState === "running"}>
        <RowBody id="router" state={routerState} hub />
      </Row>

      <AnimatePresence initial={false} mode="popLayout">
        {agents.map((id) => {
          const state = visualFor(statuses[id]);
          return (
            <Row
              key={id}
              id={id}
              state={state}
              indent
              lit={routerSettled}
              flowing={state === "running"}
            >
              <RowBody id={id} state={state} />
            </Row>
          );
        })}
      </AnimatePresence>

      <SkippedChip ids={skipped} />

      <AnimatePresence initial={false}>
        {synthStarted ? (
          <Row
            key="synthesizer"
            id="synthesizer"
            state={synthState}
            lit
            flowing={synthState === "running"}
            last
          >
            <RowBody id="synthesizer" state={synthState} hub />
          </Row>
        ) : null}
      </AnimatePresence>

      {collapsed && expanded ? (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="mt-1 self-start rounded-lg px-1 py-0.5 text-xs text-muted transition-colors hover:text-ink"
        >
          {t("agentic.graph.hide", "Hide")}
        </button>
      ) : null}
    </motion.div>
  );
}
