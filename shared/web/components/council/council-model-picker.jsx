/**
 * The whole Council lineup control: trigger + the chat model popup.
 * ------------------------------------------------------------------
 * Everything about a council's lineup used to live in a bar under the
 * composer — the Text/Image switch, a chip per member, "Add model", and
 * the judge — with a second, plainer model list hanging off it. Five
 * controls in a strip, and the list you actually chose from was the one
 * without tabs, tags, lock badges, favourites or the info card.
 *
 * It is now one popup, opened from the composer beside the Council pill:
 *
 *   ┌──────────────────────────────────────────────┐
 *   │ [◎ Sol ×] [◎ Terra ×]                   2/4  │  what is chosen
 *   │ ( Text | Image )            Judge: None ▾    │  kind + judge
 *   ├──────────────────────────────────────────────┤
 *   │ 🔍 Search models…                     ↕ A–Z  │  the chat panel,
 *   │ ◎ GPT 5.6 Luna   [web]          ★  ⚖  ✓     │  unchanged
 *   └──────────────────────────────────────────────┘
 *
 * ⚠️ THE HEADER IS OUTSIDE THE SCROLLING LIST. What is already chosen is
 * what the reader is deciding against, so it has to stay on screen while
 * they scroll for the next pick.
 *
 * ⚠️ NO TAB STRIP. The panel can show Text / Image / Video, but a council
 * compares like with like and the kind is chosen by the toggle in the
 * header. Passing `tabs={[]}` leaves ONE switcher — two over the same
 * value can disagree, and the disagreement is a lineup send() refuses.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Info, Lock, MessageCircle, Scale, X } from "lucide-react";
import { ModelPickerPanel } from "@/components/chat/model-selector";
import { ModelIcon } from "@/components/chat/model-icon";
import { HoverTooltip } from "@/components/chat/hover-tooltip";
import { useTranslation } from "react-i18next";
import { categoryConflict } from "@/lib/council/model-category";
import { useFavourites } from "@/lib/chat/favourites-store";
import { useUserPlan } from "@/lib/chat/plan-store";
import { isUnfilteredModel } from "@/lib/ai/model-visibility";
import { rankForPlan } from "@/lib/ai/model-access";
import { useSendGate } from "@/lib/chat/send-gate";
import {
  COUNCIL_MAX_MEMBERS,
  COUNCIL_MIN_MEMBERS,
  NO_JUDGE,
} from "@/lib/council/constants";

/**
 * @param {object} props
 * @param {object[]} props.eligible     models that may sit on this council
 * @param {string[]} props.members      selected member ids
 * @param {string|null} props.judge     resolved judge id, or null for none
 * @param {boolean} props.isImage       image council: no judge, image models
 * @param {(ids: string[]) => void} props.onMembersChange
 * @param {(id: string) => void} props.onJudgeChange
 * @param {(kind: string) => void} props.onCouncilKindChange
 * @param {boolean} [props.disabled]
 * @param {(model: object) => void} [props.onBlockedPick] called instead
 *   of silently refusing, when a model outside `selectableIds` is added
 * @param {Set<string>} [props.selectableIds] ids that may actually be
 *   chosen. `eligible` is the DISPLAY list and is wider: it includes the
 *   models this plan does not cover, which render locked.
 */
export function CouncilModelPicker({
  eligible,
  selectableIds,
  onBlockedPick,
  members,
  judge,
  isImage,
  onMembersChange,
  onJudgeChange,
  onCouncilKindChange,
  disabled,
}) {
  const { t } = useTranslation("compare");
  const [open, setOpen] = useState(false);
  /**
   * Why the last click was refused, or null.
   *
   * ⚠️ CLEARED WHEN THE POPUP CLOSES, not left to persist. The sentence
   * describes one refused click; keeping it would greet the reader with
   * a complaint about something they did a minute ago.
   */
  const [categoryNotice, setCategoryNotice] = useState(null);
  const ref = useRef(null);
  const favs = useFavourites();
  const { plan, displayPlan, subscription } = useUserPlan();
  const { signedIn } = useSendGate();
  /* The gateway refuses uncensored models without Pro and a confirmed age,
     so they are shown locked rather than letting a pick fail at send. */
  const adultAllowed = rankForPlan(displayPlan) >= rankForPlan("pro") && subscription?.ageConfirmed === true;
  const ageLocked = (model) => !adultAllowed && isUnfilteredModel(model);
  const ageReason = t("picker.row.needsAge", "Needs a Pro plan with Mature content on");

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    // Escape lives in ModelPickerPanel now — it has to animate the sheet
    // out before this unmounts it.
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);


  const byId = new Map(eligible.map((m) => [m.id, m]));
  /**
   * ⚠️ THE ROW CLICK IS NOT GATED ON THE DIMMING, so this has to be.
   * ModelPickerPanel dims a locked row and hands `enabled: false` to
   * rowTrailing, but its onClick calls onPick() unconditionally — only
   * its KEYBOARD path checks. Chat gets away with that because its own
   * handler re-tests isSelectable before committing; Council's did not,
   * so once the picker started listing locked models a mouse click would
   * have put one straight into the lineup and the gateway would have
   * refused it at send time.
   *
   * Absent (older callers, tests): everything listed is selectable,
   * which is exactly how this behaved before the display list existed.
   */
  const canSelect = (id) => !selectableIds || selectableIds.has(id);
  const chosen = members.map((id) => byId.get(id) || { id, label: id });
  const full = members.length >= COUNCIL_MAX_MEMBERS;
  const judgeModel = judge ? byId.get(judge) : null;
  /** Below the minimum the council cannot run — see send() in council-screen. */
  const needsMore = members.length < COUNCIL_MIN_MEMBERS;

  /**
   * ⚠️ TOGGLE, AND DO NOT CLOSE. There are up to four to pick, so the
   * popup stays open and the row reflects the change. Chat closes on
   * pick because there it IS the end of the errand — which is why the
   * panel itself never closes and leaves that to the caller.
   */
  const toggleMember = (model) => {
    if (members.includes(model.id)) {
      onMembersChange(members.filter((id) => id !== model.id));
      /* Removing can only ever RESOLVE a clash, never cause one — and
         it may empty the lineup, which clears the category entirely. */
      setCategoryNotice(null);
      return;
    }

    if (ageLocked(model)) {
      setCategoryNotice(ageReason);
      return;
    }

    /**
     * ⚠️ ONE LINEUP, ONE CATEGORY. An uncensored model and a normal one
     * answer under different content policies, so a mixed lineup is not
     * four answers to one question — it is two questions with a judge
     * asked to pick a winner between them.
     *
     * Refused HERE rather than through onBlockedPick: that path closes
     * the popup, which is right for a plan limit (the reader has to go
     * and upgrade) and wrong for this one (the reader has three more
     * slots to fill and the model they want is on screen).
     */
    const clash = categoryConflict(chosen, model);
    if (clash) {
      setCategoryNotice(clash);
      return;
    }
    setCategoryNotice(null);
    // Removing is always allowed (above) — only ADDING is refused, so a
    // plan change can never strand a model in the lineup.
    /**
     * ⚠️ IT NOW SAYS WHY. Premium models are listed and clickable for
     * everyone; refusing in silence would read as a dead row. The
     * caller raises the notice above the composer and closes this
     * popup, which is why the selection still does not change here.
     */
    if (!canSelect(model.id)) {
      onBlockedPick?.(model);
      setOpen(false);
      return;
    }
    if (full) return;
    // A model in Compare cannot also be the judge — clear judge first
    // if the reader adds the current judge to the lineup.
    if (judge === model.id) onJudgeChange(NO_JUDGE);
    onMembersChange([...members, model.id]);
  };

  /**
   * The judge is a separate text model, not one of the Compare members.
   * Clearing the current judge is always allowed; setting a member as
   * judge is refused (the radio is disabled on those rows).
   */
  const toggleJudge = (id) => {
    if (judge === id) {
      onJudgeChange(NO_JUDGE);
      return;
    }
    if (members.includes(id)) return;
    if (ageLocked(byId.get(id) || { id })) {
      setCategoryNotice(ageReason);
      return;
    }
    // A locked model cannot judge either: the judge posts a real call.
    if (!canSelect(id)) {
      onBlockedPick?.(byId.get(id) || { id });
      setOpen(false);
      return;
    }
    onJudgeChange(id);
  };

  const header = (
    <div className="flex flex-col gap-2 p-3">
      {/*
        ⚠️ THE WARNING IS NOT ONLY A SEND-TIME ERROR. Under two models the
        send button is dead, and without this the reason sat outside the
        surface the reader is working in — they would pick one model,
        press send, and only then be told. It states the requirement
        while the choosing is happening.
      */}
      {needsMore ? (
        <p className="flex items-center gap-1.5 rounded-lg border border-info-line bg-info-surface px-2 py-1.5 text-[12.5px] text-ink">
          <Info className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden />
          {t("picker.needsMore", "Select at least {{n}} models to continue.", { n: COUNCIL_MIN_MEMBERS })}
        </p>
      ) : null}

      {/*
        ⚠️ `role="alert"`, BECAUSE NOTHING ELSE ANNOUNCES IT. The refused
        click changes nothing on screen — the toggle stays off and the
        count stays put — so for a screen-reader user the only evidence
        that anything happened is this sentence being read out.
      */}
      {categoryNotice ? (
        <p
          role="alert"
          data-category-notice="true"
          className="flex items-center gap-1.5 rounded-lg border border-info-line bg-info-surface px-2 py-1.5 text-[12.5px] text-ink"
        >
          <Info className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden />
          {categoryNotice}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label={t("picker.kind.aria", "What to compare")}
          className="inline-flex items-center rounded-full border border-line bg-sunken p-0.5"
        >
          {[
            { id: "chat", label: t("picker.kind.text", "Text") },
            { id: "image", label: t("picker.kind.image", "Image") },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                if ((isImage ? "image" : "chat") !== opt.id) onCouncilKindChange(opt.id);
              }}
              disabled={disabled}
              aria-pressed={isImage ? opt.id === "image" : opt.id === "chat"}
              className={`rounded-full px-2.5 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
                (isImage ? opt.id === "image" : opt.id === "chat")
                  ? "bg-raised text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="shrink-0 text-[11.5px] tabular-nums text-faint">
          {t("picker.countOfMax", "{{n}} of {{max}} selected", { n: members.length, max: COUNCIL_MAX_MEMBERS })}
        </span>

        {/*
          No judge on an image council — the reader's eye is the verdict
          (see isCouncilImageEligible). Absent rather than disabled:
          there is nothing to switch on.
        */}
        {isImage ? (
          <span className="ml-auto text-[11.5px] text-faint">
            {t("picker.noJudgeForImage", "A judge isn’t available for image comparisons.")}
          </span>
        ) : null}
        {/*
          The judge readout that used to sit here is gone. It repeated
          the footer's "Judge model" card, which also carries the ✕ that
          clears it, so removing this costs no information and no action.
        */}
      </div>
    </div>
  );

  /**
   * Trailing controls per row: the judge mark (text only) and a switch
   * for membership.
   *
   * ⚠️ A SWITCH, NOT A TICK. A check mark beside a name reads as "this
   * is the one", which is the single-select meaning it carries in chat.
   * Here four can be on at once and the question each row answers is
   * "in or out" — a switch says that, and says it whether the row is on
   * or off, where a tick is only visible in one of the two states.
   */
  /*
   * ⚠️ ONE PAIR OF WIDTHS FOR BOTH THE CAPTIONS AND THE CONTROLS. The
   * header is a separate element from the rows, so the only thing
   * keeping "Judge" over the radios is that both use these classes.
   * Change one and the columns drift apart.
   */
  const JUDGE_COL = "flex w-16 shrink-0 justify-center sm:w-20";
  const COUNCIL_COL = "flex w-14 shrink-0 justify-center sm:w-28";

  const listHeader = (
    <div className="flex items-center gap-2.5 text-[11.5px] font-medium text-muted">
      <span className="min-w-0 flex-1">{t("picker.columns.model", "Model")}</span>
      {!isImage ? (
        <span className={JUDGE_COL}>
          <HoverTooltip content={t("picker.columns.judgeTip", "The judge evaluates each response, identifies the strongest answer, and generates a consolidated summary.")}>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("picker.columns.judge", "Judge")}
              <Info className="h-3 w-3 shrink-0 text-faint" aria-hidden />
            </span>
          </HoverTooltip>
        </span>
      ) : null}
      <span className={COUNCIL_COL}>
        <HoverTooltip content={t("picker.columns.compareTip", "Select up to {{max}} models to answer side by side.", { max: COUNCIL_MAX_MEMBERS })}>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="hidden sm:inline">{t("picker.columns.useInCompare", "Use in Compare")}</span>
            <span className="sm:hidden">{t("picker.columns.compare", "Compare")}</span>
            <Info className="h-3 w-3 shrink-0 text-faint" aria-hidden />
          </span>
        </HoverTooltip>
      </span>
    </div>
  );

  /**
   * The bar under the list: what is chosen, and the way out.
   *
   * ⚠️ "START COUNCIL" CLOSES THE PICKER — IT DOES NOT RUN ANYTHING. A
   * council runs when a prompt is sent; there is no start action to call
   * here, and inventing one would be a second way to begin a turn. It is
   * the panel's confirm affordance wearing the name the design gives it,
   * and it is disabled on the same condition as the warning above.
   */
  const footer = (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      {!isImage ? (
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-sunken px-3 py-2">
          <Scale className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] leading-tight text-faint">{t("picker.footer.judgeModel", "Judge model")}</span>
            <span className="block truncate text-[13px] font-medium text-ink">
              {judgeModel?.label || t("picker.footer.none", "None")}
            </span>
          </span>
          {judge ? (
            <button
              type="button"
              onClick={() => onJudgeChange(NO_JUDGE)}
              aria-label={t("picker.removeJudge", "Remove judge")}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition hover:bg-selected hover:text-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-sunken px-3 py-2">
        <MessageCircle className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] leading-tight text-faint">{t("picker.footer.modelsInCompare", "Models in Compare")}</span>
          <span className="block truncate text-[13px] font-medium text-ink">
            {t("picker.footer.selected", "{{n}} selected", { n: members.length })}
          </span>
        </span>
        <span className="flex shrink-0 -space-x-1">
          {chosen.slice(0, 3).map((m) => (
            <ModelIcon key={m.id} model={m} size="h-5 w-5" />
          ))}
        </span>
      </div>

      <button
        type="button"
        onClick={() => setOpen(false)}
        disabled={needsMore}
        className="flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-on-accent transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40 max-sm:w-full"
      >
        {t("picker.footer.start", "Start Compare")}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );

  const rowTrailing = (model, { enabled } = {}) => {
    const on = members.includes(model.id);
    const locked = ageLocked(model) && !on;
    const toggle = (
      <button
        type="button"
        role="switch"
        aria-checked={on}
        /* The lineup is full: THIS control is what cannot act, which is
           why the row around it is no longer marked disabled. Not the
           native `disabled`, so a locked model still explains itself. */
        aria-disabled={enabled === false || locked}
        data-age-locked={locked || undefined}
        onClick={(e) => {
          e.stopPropagation();
          toggleMember(model);
        }}
        aria-label={
          locked
            ? t("picker.row.needsAgeAria", "{{model}} needs a Pro plan with Mature content on", { model: model.label })
            : on
              ? t("picker.row.remove", "Remove {{model}}", { model: model.label })
              : t("picker.row.add", "Add {{model}} to Compare", { model: model.label })
        }
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
          on ? "bg-accent" : "bg-line-strong"
        } ${enabled === false || locked ? "opacity-40" : ""}`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-surface transition ${
            on ? "translate-x-[1.125rem]" : "translate-x-0.5"
          }`}
        />
      </button>
    );
    return (
      <span className="flex shrink-0 items-center gap-2">
        {/* The judge column. A chip here said the same thing the radio
            now says, so it went with the redesign. */}
        {!isImage ? <span className={JUDGE_COL}>{judgeMark(model)}</span> : null}
        <span className={COUNCIL_COL}>
        {locked ? (
          <HoverTooltip content={ageReason}>
            <span className="inline-flex items-center gap-1">
              <Lock className="h-3.5 w-3.5 shrink-0 text-faint" aria-hidden />
              {toggle}
            </span>
          </HoverTooltip>
        ) : (
          toggle
        )}
        </span>
      </span>
    );
  };

  /**
   * ⚖ on a row: make that model the judge. Text councils only.
   *
   * ⚠️ HoverTooltip, NOT `title`. The native attribute waits about a
   * second before it appears — a delay the browser owns and no code can
   * shorten — and this is a control the reader is hunting for in a long
   * list. The same component already carries the visibility tags in this
   * popup, and it portals to <body>, which is the other half of the
   * reason: this button lives inside a list that scrolls
   * (`overflow-y-auto`) inside a panel that is `overflow-hidden`, and an
   * absolutely-positioned bubble is sliced by that clip whatever its
   * z-index.
   *
   * The ring is what makes an unset judge look like a control rather
   * than a faint glyph; the halo on the set one is so the single chosen
   * judge is findable at a glance among a dozen rows.
   */
  const judgeMark = isImage
    ? null
    : (model) => {
        const isJudge = judge === model.id;
        const inCompare = members.includes(model.id);
        // Members cannot be appointed judge (and vice versa). Clearing the
        // current judge is still allowed so a leftover dual-role can be undone.
        const ageBlocked = ageLocked(model) && !isJudge;
        const blocked = (inCompare && !isJudge) || ageBlocked;
        const tip = isJudge
          ? t("picker.removeJudge", "Remove judge")
          : ageBlocked
            ? ageReason
            : blocked
            ? t("picker.judge.blockedTip", "Already in Compare — pick a different judge")
            : t("picker.judge.setTip", "Set as judge");
        return (
          <HoverTooltip content={tip}>
            {/* ⚠️ aria-pressed, NOT role="radio". It LOOKS like a radio
                because one row at a time is the judge, but clicking the
                chosen one clears it — which a radio cannot do, and which
                aria-pressed describes honestly. */}
            <button
              type="button"
              disabled={blocked}
              onClick={(e) => {
                e.stopPropagation();
                if (blocked) return;
                toggleJudge(model.id);
              }}
              aria-pressed={isJudge}
              aria-disabled={blocked}
              aria-label={
                isJudge
                  ? t("picker.judge.isJudgeAria", "{{model}} is the judge", { model: model.label })
                  : ageBlocked
                    ? t("picker.row.needsAgeAria", "{{model}} needs a Pro plan with Mature content on", { model: model.label })
                    : blocked
                    ? t("picker.judge.blockedAria", "{{model}} is in Compare and cannot be the judge", { model: model.label })
                    : t("picker.judge.setAria", "Set {{model}} as judge", { model: model.label })
              }
              className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 transition ${
                blocked
                  ? "cursor-not-allowed border-line opacity-40"
                  : isJudge
                    ? "border-accent"
                    : "border-line-strong hover:border-accent/60"
              }`}
            >
              {isJudge ? <span className="h-2.5 w-2.5 rounded-full bg-accent" /> : null}
            </button>
          </HoverTooltip>
        );
      };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          /* The sentence describes one refused click. Reopening the
             picker should not greet the reader with a complaint about
             something they did a minute ago. Cleared here rather than
             in an effect, which would be a setState during render. */
          setCategoryNotice(null);
          setOpen((v) => !v);
        }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t("picker.trigger.title", "Choose the models for this comparison")}
        /*
          The same flat trigger the chat composer uses for its model
          (ModelPill in components/chat/model-selector.jsx): no fill and
          no border, so the composer row reads as one strip of controls
          rather than a line of separate pills.
        */
        className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm text-ink transition-colors hover:bg-selected disabled:cursor-not-allowed disabled:opacity-40"
      >
        {chosen.length ? (
          <span className="flex items-center" aria-hidden>
            {chosen.map((m, i) => (
              <span
                key={m.id}
                className={`grid h-5 w-5 place-items-center rounded-full border border-line bg-raised ${i ? "-ml-1.5" : ""}`}
              >
                <ModelIcon model={m} size="h-3 w-3" />
              </span>
            ))}
          </span>
        ) : null}
        <span className="whitespace-nowrap">
          {chosen.length
            ? t("picker.trigger.count", {
                count: chosen.length,
                defaultValue_one: "{{count}} model",
                defaultValue_other: "{{count}} models",
              })
            : t("picker.trigger.empty", "Select Models")}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-muted" />
      </button>

      {open ? (
        <ModelPickerPanel
          /*
            ⚠️ NO `key` HERE. Keying this on the kind rebuilt the whole
            panel on every Text/Image switch — and a rebuilt panel is a
            new element, so on a phone it replayed the bottom sheet's
            slide-in from off-screen and the popup disappeared for about
            150ms each time. The panel follows `initialTabId` on its own
            now (see ModelPickerPanel), so switching kind changes the
            list in place.
          */
          catalog={eligible}
          tabs={[]}
          initialTabId={isImage ? "image" : "text"}
          plan={plan}
          access={{ signedIn }}
          signedIn={signedIn}
          favs={favs}
          selection={{ mode: "multi", value: members, max: COUNCIL_MAX_MEMBERS }}
          /* A full lineup must not grey out the judge, and the judge
             leads the list — see ModelPickerPanel for both. */
          alwaysEnabledIds={judge ? [judge] : null}
          leadIds={judge ? [judge] : null}
          listHeader={listHeader}
          footer={footer}
          compactTags
          onPick={toggleMember}
          /* Only the switch toggles; a stray click on a name while
             reading the list must not change the lineup. */
          rowPicks={false}
          onClose={() => setOpen(false)}
          header={header}
          rowTrailing={rowTrailing}
          /* Favourites are a chat idea; a council lineup is per question. */
          showFavourite={false}
          /* The switch says in/out — a tick beside it would say it twice. */
          showCheck={false}
          /* The switch reads in both positions; a border would repeat it. */
          highlightSelected={false}
          surfaceClass="bg-raised"
        />
      ) : null}
    </div>
  );
}
