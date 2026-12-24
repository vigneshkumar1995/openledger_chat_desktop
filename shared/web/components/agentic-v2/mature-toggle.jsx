"use client";

/**
 * Mature content, in the Agentic Chat top bar (user, 2026-12-14).
 * ------------------------------------------------------------------
 * A quiet pill like Quick Chat's Memory pill, opening a HeroUI Popover
 * with the same switch Settings → Privacy & data has. Both use
 * useMatureSetting, so saving, the age check and the plan lock behave the
 * same in both places, and announcePreferences keeps them in step.
 */

import { useCallback, useRef, useState } from "react";
import { ChevronDown, ShieldAlert } from "lucide-react";
import { Button, Popover } from "@heroui/react";
import { Toggle } from "@/components/modals/memory-modal";
import { useTranslation } from "react-i18next";
import { AGE_URL } from "./plan-sheets";

/**
 * ⚠️ THE 18+ CONFIRMATION IS SENT SILENTLY (owner decision, 2026-12-16).
 * The backend refuses `mature_content: true` (adult_not_allowed) until the
 * account has an 18+ confirmation on record. There used to be a "Confirm
 * your age" popup for that; the owner removed it, knowing the backend then
 * records the confirmation for everyone who turns the switch on. Turning
 * it on now confirms the age itself and saves again — one tap, no popup.
 * A backend refusal (`under_18`, e.g. an account already marked under 18)
 * still turns the switch back off, with its own sentence.
 *
 * @returns {Promise<void>} throws `{ code: "under_18" }` or an Error
 */
export async function confirmAgeSilently(doFetch = (...a) => globalThis.fetch(...a)) {
  const res = await doFetch(AGE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ confirm_18: true }),
  });
  const data = await res.json().catch(() => null);
  if (res.ok && data?.age_confirmed === true) return;
  throw Object.assign(new Error("age not confirmed"), { code: res.status === 422 ? "under_18" : data?.code || null });
}

/**
 * Saving the account's Mature content setting.
 * The value lives with the caller (`value` / `setValue`): the Privacy panel
 * and the chat screen each keep their own copy.
 *
 * - Shows the new value at once, saves, then shows what the server kept.
 * - `adult_not_allowed` while turning on: confirms the age silently
 *   (confirmAgeSilently) and saves once more — no popup.
 * - A failure puts the old value back and sets `status`: "under18" when
 *   the backend refused the age, otherwise "error".
 *
 * @param {object} args
 * @param {{ setPreferences: (patch:object) => Promise<object> }} args.api
 * @param {boolean|undefined} args.value
 * @param {(v:boolean) => void} args.setValue
 * @param {(v:boolean) => void} [args.onChange] told every time the shown value changes
 * @param {() => Promise<void>} [args.confirmAge] the silent 18+ confirmation (tests inject one)
 */
export function useMatureSetting({ api, value, setValue, onChange, confirmAge = confirmAgeSilently }) {
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null); // "saved" | "error" | "under18"
  const inFlight = useRef(false);

  const change = useCallback(
    async (next) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setSaving(true);
      const prev = value;
      setValue(next);
      setStatus(null);
      onChange?.(next);
      try {
        let out;
        try {
          out = await api.setPreferences({ mature_content: next });
        } catch (err) {
          if (!next || err?.code !== "adult_not_allowed") throw err;
          await confirmAge();
          out = await api.setPreferences({ mature_content: true });
        }
        const kept = out?.mature_content === true;
        setValue(kept);
        if (kept !== next) onChange?.(kept);
        setStatus("saved");
      } catch (err) {
        setValue(prev);
        onChange?.(prev === true);
        setStatus(err?.code === "under_18" ? "under18" : "error");
      } finally {
        inFlight.current = false;
        setSaving(false);
      }
    },
    [api, value, setValue, onChange, confirmAge],
  );

  return { saving, status, change };
}

/** The sentence under the switch for a failed save, or null. */
export function matureStatusText(t, status) {
  if (status === "under18") return t("privacyPanel.mature.under18", "Mature content is only for people 18 or older.");
  if (status === "error") return t("privacyPanel.saveFailed", "Could not save. Try again.");
  return null;
}

/**
 * @param {object} props
 * @param {object} props.api the Agentic Chat api (setPreferences)
 * @param {boolean} props.value the screen's current Mature setting
 * @param {(v:boolean) => void} props.setValue
 * @param {(v:boolean) => void} [props.onChange] e.g. announcePreferences
 * @param {boolean} [props.allowed] false: the plan has no Mature content; the switch is locked off
 */
export function MatureToggle({ api, value, setValue, onChange, allowed = true }) {
  const { t } = useTranslation("agents");
  const { saving, status, change } = useMatureSetting({ api, value, setValue, onChange });
  const problem = matureStatusText(t, status);
  const on = allowed && value === true;

  return (
    <>
      <Popover>
        <Button
          variant="ghost"
          aria-label={t("privacyPanel.mature.title", "Mature content")}
          className={`h-7 min-w-0 gap-1.5 rounded-lg px-1.5 text-sm font-normal transition-colors hover:bg-selected hover:text-ink data-[pressed=true]:bg-selected data-[focus-visible=true]:ring-2 data-[focus-visible=true]:ring-accent ${on ? "text-ink" : "text-muted"}`}
          data-testid="mature-pill"
          data-on={on ? "true" : "false"}
        >
          <ShieldAlert className={`size-4 shrink-0 ${on ? "text-accent" : ""}`} aria-hidden />
          <span className="whitespace-nowrap max-sm:sr-only">{t("matureToggle.label", "Mature")}</span>
          <ChevronDown className="size-3 shrink-0 opacity-50 max-sm:hidden" aria-hidden />
        </Button>
        <Popover.Content placement="bottom end" offset={8} className="w-[20rem] max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-0 shadow-2xl">
          <Popover.Dialog className="p-1.5 outline-none" aria-label={t("privacyPanel.mature.title", "Mature content")} data-testid="mature-panel">
            {/* Quick Chat's setting row and its Toggle (memory-toggle.jsx
                SettingRow), so this switch looks and moves exactly like the
                Memory and Privacy ones (user, 2026-12-14). */}
            <div className={`rounded-lg px-2 py-2 transition-opacity ${allowed ? "" : "opacity-55"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[13px] font-medium text-ink">{t("privacyPanel.mature.title", "Mature content")}</h3>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-faint">
                    {allowed ? t("privacyPanel.mature.help", "Allow unfiltered answers, images and videos. Pro plan. Off by default.") : t("matureToggle.proOnly", "Part of the Pro plan")}
                  </p>
                </div>
                <Toggle
                  checked={on}
                  disabled={!allowed || saving}
                  onChange={(next) => change(next)}
                  aria-label={t("privacyPanel.mature.title", "Mature content")}
                  data-testid="mature-switch"
                />
              </div>
              {problem ? (
                <p role="alert" className="mt-1.5 text-[11.5px] text-danger">
                  {problem}
                </p>
              ) : null}
            </div>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </>
  );
}
