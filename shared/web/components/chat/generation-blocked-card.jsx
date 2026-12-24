/**
 * What a reader sees when a model refuses to generate their prompt.
 * ------------------------------------------------------------------
 * A refusal is not a fault to apologise for, it is a dead end with
 * exactly one way out: a different model. "Please try again" — what the
 * generic error notice says — is advice that cannot work here, because
 * the same model will refuse the same prompt every time. So this card
 * names the two models that might not, and hands the original prompt
 * to whichever one the reader picks.
 *
 * ⚠️ IT RENDERS ON A CODE, NOT ON THE SENTENCE. `job.errorCode` comes
 * from the route, which classifies the refusal structurally on the
 * backend's `error.name` — see withErrorCode in app/api/chat/route.js.
 * Matching the copy instead would break the moment anyone rewords it,
 * and that copy has been reworded twice in a day.
 *
 * ⚠️ NOTHING HERE RETRIES BY ITSELF. Both models are offered; neither
 * is used until pressed. One of them is UNFILTERED, which makes an
 * automatic switch not merely surprising but a content decision nobody
 * asked for.
 */

"use client";

import { Image as ImageIcon, MessageSquare, Video } from "lucide-react";

import { FLAVOUR_LABELS } from "@/lib/chat/blocked-fallbacks";
import { CONTENT_BLOCKED, UPSTREAM_UNAVAILABLE } from "@/lib/chat/provider-error";
import { GEN_BUTTON, GEN_CENTER, GEN_ON_ART_SOFT, GenerationCard, GenerationCardHeader, GenerationErrorLine } from "./generation-card-shell";
import { useTranslation } from "react-i18next";
import { msg, tm } from "@/lib/i18n/msg";

/**
 * ⚠️ THE TWO KINDS SAY DIFFERENT THINGS ABOUT MONEY, AND THE
 * DIFFERENCE IS NOT COSMETIC. The video line states that credits HAVE
 * been returned; the image line only promises that they WILL be if they
 * were taken. Both were specified copy (2026-11-20). Nothing in the
 * error response actually tells us whether a refund happened, so the
 * video sentence is a claim this code cannot verify — flagged when it
 * was written, and the reason Phase 2 is to "handle credit refund
 * information accurately based on the actual backend response". If you
 * are here to wire that up, this is the line to make conditional.
 */
/**
 * ⚠️ THE REFUND LINE IS THE SAME FOR EVERY CASE, which is why it sits
 * here rather than in each entry.
 */
const REFUND = msg(
  "chat:blockedCard.refund",
  "Don't worry! If your credits are deducted due to a failed generation, they will be automatically refunded to your account.",
);

/* FLAVOUR_LABELS (lib) stay English for any other reader; this is the
   displayed form. */
const FLAVOUR_LABEL_MSGS = {
  sensored: msg("chat:blockedCard.flavour.sensored", "Sensored"),
  unsensored: msg("chat:blockedCard.flavour.unsensored", "Unsensored"),
};

/**
 * ⚠️ TWO REASONS, NOT ONE, AND THE HEADING MUST NOT LIE ABOUT WHICH.
 * The card now serves a content refusal AND an ordinary provider
 * failure (a 500, an overload, a crash in the provider's pipeline).
 * They want the same card — the way out of both is another model — but
 * NOT the same sentence: telling someone their prompt was "blocked …
 * due to its content restrictions" when wan-3.0-uncensored returned
 * "Wiro task task_postprocess_end" states something that did not
 * happen. Raised and settled on 2026-11-21; it is also what the Phase 2
 * brief asked for in its own words — "ensure different error types
 * display relevant messages rather than incorrectly showing the
 * model-blocked message".
 */
const COPY = {
  content_blocked: {
    video: (t, model) =>
      t(
        "chat:blockedCard.contentBlocked.video",
        "{{model}} blocked this content. This model couldn't generate your video due to its content restrictions.",
        { model },
      ),
    /* ⚠️ THE MODEL NAME IS DYNAMIC. The brief's example read "Qwen
       Image 2 Pro", which is not a model this catalogue carries — it
       was the name on the reporter's screen, not a constant. */
    image: (t, model) =>
      t("chat:blockedCard.contentBlocked.image", "{{model}} couldn't generate this image due to content restrictions.", { model }),
    /* A refused TEXT answer in Quick Chat (user, 2026-12-16). "Generate
       this image" would be untrue for it; only content_blocked has a
       text entry, and only that code is ever drawn for text. */
    text: (t, model) =>
      t("chat:blockedCard.contentBlocked.text", "{{model}} couldn't answer this due to content restrictions.", { model }),
  },
  generation_failed: {
    video: (t, model) =>
      t("chat:blockedCard.failed.video", "{{model}} couldn't generate your video. The model failed to complete this request.", { model }),
    image: (t, model) =>
      t("chat:blockedCard.failed.image", "{{model}} couldn't generate this image. The model failed to complete this request.", { model }),
  },
  /**
   * ⚠️ IT SAYS WHOSE FAULT IT IS NOT, because the reader's first guess
   * is their own account. The classifier's own sentence (see
   * upstreamAuthFailure in lib/chat/provider-error.js) spells that out
   * at length — "This is not your API key, your plan or your credits" —
   * and this is the card's shorter version of the same claim.
   *
   * ⚠️ THE SAME SENTENCE FOR BOTH KINDS, unlike the two above. Nothing
   * about a refused credential differs between a picture and a clip,
   * and the model's own name already carries which it was.
   */
  upstream_unavailable: {
    video: (t, model) =>
      t(
        "chat:blockedCard.upstreamUnavailable",
        "{{model}} is unavailable right now — its provider refused the gateway's credentials. This isn't your account, your plan or your credits.",
        { model },
      ),
    image: (t, model) =>
      t(
        "chat:blockedCard.upstreamUnavailable",
        "{{model}} is unavailable right now — its provider refused the gateway's credentials. This isn't your account, your plan or your credits.",
        { model },
      ),
  },
};

/**
 * @param {object} props
 * @param {"image"|"video"|"text"} props.kind  "text" only with CONTENT_BLOCKED and no fallbacks
 * @param {string} props.blockedModelLabel  the model that failed
 * @param {string} [props.reason]  CONTENT_BLOCKED or GENERATION_FAILED
 * @param {{flavour: string, model: object}[]} props.fallbacks
 * @param {(model: object) => void} props.onRetry
 */
export function GenerationBlockedCard({
  kind,
  blockedModelLabel,
  reason = CONTENT_BLOCKED,
  fallbacks = [],
  onRetry,
}) {
  const { t } = useTranslation("chat");
  /* ⚠️ THE REFUSAL WORDING IS THE FALLBACK FOR AN UNKNOWN REASON ONLY
     BECAUSE IT WAS THE FIRST ONE; an unrecognised code should never
     reach here, since the callers test for a known code before
     rendering at all. */
  const copy = COPY[reason] || COPY[CONTENT_BLOCKED];
  const heading = (kind === "text" && copy.text) || copy[kind === "video" ? "video" : "image"];

  /**
   * ⚠️ NO REFUND LINE WHEN THE CREDENTIALS WERE REFUSED. Nothing was
   * generated and nothing was attempted — the request never reached a
   * model — so promising a refund raises a question ("was I charged?")
   * that the failure itself does not raise. The line stays for the two
   * codes where a generation really was started and may have been
   * billed.
   */
  const showRefund = reason !== UPSTREAM_UNAVAILABLE;

  const video = kind === "video";
  const text = kind === "text";

  return (
    /* The generation-card standard (user, 2026-12-12): the brand artwork,
       an icon-tile header, the reason centred with a red mark, and the
       fallback models as frosted buttons. This REPLACES the November look
       (big monochrome triangle, near-black pill buttons). */
    <GenerationCard className="mt-1 max-w-xl" role="alert" data-generation-blocked={reason}>
      <GenerationCardHeader
        icon={video ? Video : text ? MessageSquare : ImageIcon}
        title={
          video
            ? t("chat:generationCard.video", "Video")
            : text
              ? t("chat:generationCard.chat", "Chat")
              : t("chat:generationCard.image", "Image")
        }
      />
      <div className={GEN_CENTER}>
        {/* The card is the alert; the line only carries the red mark. */}
        <GenerationErrorLine role={null} className="max-w-md text-[15px] font-medium leading-relaxed">
          {heading(t, blockedModelLabel)}
        </GenerationErrorLine>
        {showRefund ? (
          <p className={`max-w-md text-xs leading-relaxed ${GEN_ON_ART_SOFT}`}>
            {tm(t, REFUND)}
          </p>
        ) : null}
      </div>

      {fallbacks.length > 0 ? (
        /* ⚠️ EQUAL FROSTED BUTTONS, NEITHER ONE ORANGE. One fallback is an
           UNFILTERED model: making it the highlighted choice would nudge a
           content decision nobody asked for. */
        <div className={`grid w-full gap-3 ${fallbacks.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {fallbacks.map(({ flavour, model }) => (
            <button
              /* ⚠️ KEYED BY MODEL, NOT BY FLAVOUR. The image-input
                 directions return flavour: null (no category label),
                 so a flavour key would be `null` for the only entry —
                 fine today, and a duplicate the moment anything
                 returns two unlabelled ones. */
              key={model.id}
              type="button"
              onClick={() => onRetry?.(model)}
              className={GEN_BUTTON.secondaryTall}
              data-blocked-fallback={model.id}
            >
              <span className={`block text-[11px] uppercase tracking-wide ${GEN_ON_ART_SOFT}`}>
                {flavour
                  ? t("chat:blockedCard.tryFor", "for {{flavour}} content try", {
                    flavour: FLAVOUR_LABEL_MSGS[flavour] ? tm(t, FLAVOUR_LABEL_MSGS[flavour]) : FLAVOUR_LABELS[flavour],
                  })
                  : t("chat:blockedCard.tryInstead", "try instead")}
              </span>
              <span className="block break-words text-sm font-medium">
                {model.label || model.id}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </GenerationCard>
  );
}
