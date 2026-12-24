"use client";

/**
 * "This response is taking longer than expected."
 * ------------------------------------------------------------------
 * Shown when an in-flight request has gone quiet for three minutes.
 * See lib/chat/slow-response.js — nothing here, or there, stops the
 * request; this is a sentence and nothing else.
 *
 * ⚠️ INFO, NOT WARNING, AND NOT AN ERROR. Nothing has gone wrong and
 * nothing is about to stop working: the request is still running and
 * the reader is being asked to wait. Warning is reserved for the
 * things that ARE about to stop (credits, plan) and red for a turn
 * that actually failed — see the TONES note in info-notice.jsx.
 *
 * ⚠️ NO DISMISS CONTROL. The low-credit notice has one because it is a
 * standing nag; this is a transient status that removes itself the
 * moment anything arrives. A close button on it would be a control
 * whose job the next chunk does anyway.
 */

import { SLOW_RESPONSE_MESSAGE_MSG, useSlowResponse } from "@/lib/chat/slow-response";
import { useTranslation } from "react-i18next";
import { tm } from "@/lib/i18n/msg";
import { InfoNotice } from "./info-notice";

/**
 * @param {object} props
 * @param {string} [props.watch] a single request to watch. Omitted, it
 *   reports on anything in flight in this tab.
 * @param {boolean} [props.compact] narrow-column layout, for the Studio
 *   sidebar — same prop InfoNotice takes everywhere else.
 */
export function SlowResponseNotice({ watch, compact = false }) {
  const { t } = useTranslation("chat");
  const slow = useSlowResponse(watch);
  if (!slow) return null;

  return (
    <InfoNotice tone="info" size="sm" compact={compact} data-slow-response="true">
      {tm(t, SLOW_RESPONSE_MESSAGE_MSG)}
    </InfoNotice>
  );
}
