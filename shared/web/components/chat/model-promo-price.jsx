"use client";

/**
 * The model promo's two pieces (lib/billing/model-promo.js), shared by the
 * model picker row and the model info hover card so both read the same:
 *
 *   <ModelPromoBadge>  "50% OFF", beside the model's name
 *   <PromoWasPrice>    the struck-through "original" (live price × 2),
 *                      placed right before the live price, which is the
 *                      price actually charged
 *
 * Brand orange (no amber): text-brand on dark, the landing's darker
 * orange on light so 10px text stays readable.
 */

import { useTranslation } from "react-i18next";
import { formatCreditAmount } from "@/lib/agentic-v2/money";

export function ModelPromoBadge({ percent }) {
  const { t } = useTranslation("chat");
  return (
    <span
      data-model-promo-badge
      className="inline-flex shrink-0 items-center rounded-md bg-brand/12 px-1.5 py-px text-[10px] font-bold italic leading-4 whitespace-nowrap text-[#C2560F] dark:text-brand"
    >
      {t("chat:picker.promo.off", "{{percent}}% OFF", { percent })}
    </span>
  );
}

/**
 * "~~16 credits~~ " before the live price, worded as the live price is
 * (formatCreditAmount: "16 credits", "1 credit"). The struck amount is
 * hidden from screen readers, which hear "was 16 credits" instead (a
 * strikethrough is not announced). Nothing when there is no original.
 * `className` goes on the struck amount (the picker row's layout needs it
 * to stay one unbroken item).
 */
export function PromoWasPrice({ credits, className = "" }) {
  const { t } = useTranslation("chat");
  const shown = typeof credits === "number" && credits > 0 ? formatCreditAmount(credits) : null;
  if (!shown) return null;
  return (
    <>
      <s data-model-price-original aria-hidden className={`text-faint ${className}`.trim()}>
        {shown}
      </s>
      <span className="sr-only">
        {t("chat:picker.promo.was", "was {{price}}", { price: shown })}
      </span>{" "}
    </>
  );
}
