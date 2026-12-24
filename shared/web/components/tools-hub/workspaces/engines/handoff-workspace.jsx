"use client";

import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { openLoginModal } from "@/lib/auth/login-modal";
import { holdSignInReturn } from "@/lib/auth/return-here";
import { useIsClient } from "@/lib/use-is-client";
import { handoffOwner, peekToolHandoff, presetChatHref, putToolHandoff } from "@/lib/agentic-v2/tool-handoff";
import { FILE_FIELD_TYPES } from "@/lib/tools-hub/client/request";
import { saveInputs } from "@/lib/tools-hub/client/persist";
import { messageField } from "@/lib/tools-hub/client/agent";
import { useDeps } from "../deps";
import { FormFields } from "../form/form-fields";
import { useToolForm } from "../form/use-tool-form";
import { BelowRow } from "../parts/below-row";
import { ErrorBanner } from "../parts/result-bits";

/** How long to wait for the new session's key before opening the chat anyway (as tool-prompt.jsx). */
const KEY_WAIT_MS = 4000;
const fallbackBrief = (t) => ({ id: "brief", type: "textarea", label: t("tools:handoff.brief", "Describe what you want"), required: true, max_length: 20000 });

const handoffFields = (tool, t) => (tool.inputs.length ? tool.inputs : [fallbackBrief(t)]);

function attachedFile(fields, values) {
  const field = fields.find((f) => FILE_FIELD_TYPES.has(f.type) && f.type !== "mask" && values[f.id]);
  if (!field) return null;
  const value = values[field.id];
  return Array.isArray(value) ? value[0] ?? null : value;
}

async function park(handoff) {
  const kept = await putToolHandoff(handoff);
  return kept || !handoff.file ? kept : putToolHandoff({ ...handoff, file: null });
}

/**
 * Agentic Chat presets: the brief (and an optional file) are parked with
 * lib/agentic-v2/tool-handoff.js and the chat opens on the preset. Agentic
 * Chat applies its own plan rules, so there is no Pro gate here.
 */
export function HandoffWorkspace({ tool, saved }) {
  const { t } = useTranslation("tools");
  const { navigate } = useDeps();
  const authToken = useSelector((s) => s.auth?.authToken);
  const userApiKey = useSelector((s) => s.auth?.userApiKey);
  const mounted = useIsClient();
  const signedIn = mounted && Boolean(authToken);
  const sessionReady = Boolean(userApiKey?.apiKey) && userApiKey?.guest !== true;
  const form = useToolForm(tool, saved, { fieldsFor: handoffFields, mainField: messageField });
  const { fields, values, main: brief } = form;
  const preset = tool.config.preset;

  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const left = useRef(false);

  // Back from a provider sign-in (Google, Apple, Discord, X) with this preset's signed-out
  // hand-off still parked: keep waiting, so the effect below opens the chat once signed in.
  useEffect(() => {
    if (!mounted) return;
    const parked = peekToolHandoff();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restored from storage after hydration
    if (parked?.signedOut && parked.slug === preset) setWaiting(true);
  }, [mounted, preset]);

  // While it waits for a sign-in, a provider sign-in finishes back here (lib/auth/return-here.js).
  useEffect(() => (waiting && !signedIn ? holdSignInReturn() : undefined), [waiting, signedIn]);

  useEffect(() => {
    if (!waiting || !signedIn || left.current) return undefined;
    const go = () => {
      if (left.current) return;
      left.current = true;
      navigate(presetChatHref(preset));
    };
    if (sessionReady) {
      go();
      return undefined;
    }
    const timer = setTimeout(go, KEY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting, signedIn, sessionReady, preset, navigate]);

  async function submit(e) {
    e.preventDefault();
    if (busy || left.current) return;
    if (!form.validate()) return;
    setBusy(true);
    const text = String(values[brief?.id] ?? "");
    const file = attachedFile(fields, values);
    const kept = await park({ slug: preset, text, file, signedOut: !signedIn, owner: signedIn ? handoffOwner(authToken) : null });
    setBusy(false);
    if (!kept) {
      setNotice(t("tools:handoff.blocked", "Your browser blocked saving this for the chat. Allow site storage, or open Agentic Chat and paste it there."));
      return;
    }
    if (!signedIn) {
      saveInputs(tool.slug, values);
      setWaiting(true);
      openLoginModal();
      return;
    }
    left.current = true;
    navigate(presetChatHref(preset));
  }

  return (
    <>
      <form className="ws-card ws-pad ws-form ws-handoff" onSubmit={submit} noValidate aria-label={t("tools:workspace.inputsAria", "{{name}} inputs", { name: tool.name })}>
        <FormFields form={form} slug={tool.slug} examples={tool.examples} tags={tool.exampleTags} disabled={busy} />
        {waiting && !signedIn ? (
          <div className="ws-gate" role="status">
            <p>{t("tools:handoff.signIn", "Sign in or create a free account to continue. Your request is kept for 10 minutes.")}</p>
            <button type="button" className="ws-btn ws-btn-dk ws-btn-sm" onClick={() => openLoginModal()}>
              {t("tools:gate.signInButton", "Sign in")}
            </button>
          </div>
        ) : null}
        {waiting && signedIn ? (
          <p className="ws-note" role="status">
            {t("tools:handoff.opening", "Opening Agentic Chat…")}
          </p>
        ) : null}
        <ErrorBanner message={notice} />
        <button type="submit" className="ws-btn ws-btn-dk ws-btn-w" disabled={!mounted || busy || (waiting && signedIn) || form.tooLong}>
          {t("tools:handoff.submit", "Continue in Agentic Chat")} <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
        <p className="ws-note">{t("tools:handoff.note", "This tool runs in Agentic Chat, which can research, build files and take several steps.")}</p>
      </form>
      <BelowRow />
    </>
  );
}
