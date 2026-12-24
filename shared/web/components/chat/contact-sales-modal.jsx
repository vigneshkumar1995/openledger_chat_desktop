/**
 * Contact Sales — enterprise enquiry form.
 * ------------------------------------------------------------------
 * Opened from the Enterprise plan card, which is sales-led rather than
 * self-serve checkout (lib/billing/plans.js sets `contactSales`).
 *
 * Wired to POST /support/enterprise (lib/support/enterprise.js), which
 * takes its limits, submitter and error mapper from lib/support/shared.js
 * — the same three the floating support widget uses.
 *
 * FAILURE KEEPS EVERYTHING. A rejected submission leaves the modal open
 * with both fields exactly as typed and shows the API's own message —
 * losing a carefully written enterprise enquiry to a 400 would be worse
 * than the error itself. Success is the only path that closes the modal,
 * and the toast is raised by the parent because this component is gone
 * by then.
 *
 * Shell matches components/chat/checkout-modal.jsx — portal at z-[400]
 * above the upgrade modal's z-[300], sticky close button, capped height
 * with internal scroll — so the two read as one flow.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Send, TriangleAlert, X } from "lucide-react";
import { useIsClient } from "@/lib/use-is-client";
import { useTranslation } from "react-i18next";
import { sheetOverlay, sheetPanel, useSheetExit } from "@/components/ui/sheet";
import {
  EMAIL_RE,
  MIN_DESCRIPTION,
  enterpriseErrorMessage,
  submitEnterpriseEnquiry,
} from "@/lib/support/enterprise";

export function ContactSalesModal({ onClose, onSuccess }) {
  const { t } = useTranslation("chat");
  const mounted = useIsClient();
  const [email, setEmail] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState("idle"); // idle | sending
  // The API's own message when a submission is rejected.
  const [apiError, setApiError] = useState(null);
  const emailRef = useRef(null);
  // A bottom sheet on a phone: Escape, the scrim and the X slide it down first.
  const { closing, close: dismiss } = useSheetExit(onClose);

  // Focus the first field, and let Escape close — a modal that traps the
  // user is worse than no modal.
  useEffect(() => {
    emailRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && dismiss();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dismiss]);

  const submit = useCallback(
    async (e) => {
      e.preventDefault();
      // Validated on SUBMIT, not per keystroke: flagging "invalid email"
      // while someone is still typing their address is hostile.
      const next = {};
      if (!EMAIL_RE.test(email.trim())) next.email = t("contactSales.errors.email", "Enter a valid email address.");
      const trimmed = description.trim();
      if (!trimmed) next.description = t("contactSales.errors.descriptionMissing", "Tell us what you need.");
      // The API rejects anything shorter, so checking here saves a
      // round trip that could only ever fail.
      else if (trimmed.length < MIN_DESCRIPTION) {
        next.description = t(
          "contactSales.errors.descriptionShort",
          "Please add a little more detail (at least {{min}} characters).",
          { min: MIN_DESCRIPTION },
        );
      }
      setErrors(next);
      if (Object.keys(next).length > 0) return;

      setStatus("sending");
      setApiError(null);
      try {
        await submitEnterpriseEnquiry({
          email: email.trim(),
          description: description.trim(),
        });
        // Closing is the parent's job — it also raises the toast, which
        // has to outlive this component.
        onSuccess?.();
      } catch (err) {
        console.error("[support] Enterprise enquiry failed:", err);
        // Deliberately NOT clearing the fields or closing: the user has
        // to be able to fix what the server objected to and retry.
        setApiError(enterpriseErrorMessage(err));
        setStatus("idle");
      }
    },
    [email, description, onSuccess, t],
  );

  if (!mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("contactSales.title", "Contact Sales")}
      className={`fixed inset-0 z-[400] flex items-center justify-center bg-overlay/60 p-4 backdrop-blur-sm sm:p-6 ${sheetOverlay(closing)}`}
      // stopPropagation as well as closing: a portal bubbles through the
      // REACT tree, so without it a backdrop click would also reach the
      // upgrade modal's overlay handler and close the plans behind it.
      onClick={(e) => {
        e.stopPropagation();
        dismiss();
      }}
    >
      <div
        className={`relative flex max-h-[92vh] w-full max-w-md flex-col overflow-y-auto rounded-3xl border border-line bg-surface text-ink shadow-2xl ${sheetPanel(closing)}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky, not absolute: this panel is its own scroll container,
            so an absolute button scrolls out of reach on a short screen. */}
        <div className="sticky top-0 z-30 flex h-0 justify-end">
          <button
            type="button"
            onClick={dismiss}
            aria-label={t("common:actions.close", "Close")}
            className="mr-4 mt-4 flex h-8 w-8 items-center justify-center rounded-full border border-line-subtle bg-raised text-muted transition hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-line px-6 pb-4 pt-6">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
            {t("contactSales.eyebrow", "Enterprise")}
          </span>
          <h3 className="text-lg font-bold text-ink">{t("contactSales.title", "Contact Sales")}</h3>
          <span className="text-xs font-medium text-muted">
            {t("contactSales.subtitle", "Tell us about your organization and our team will be in touch.")}
          </span>
        </div>

        {
          <form className="space-y-5 p-6" onSubmit={submit} noValidate>
            <Field
              id="contact-email"
              label={t("contactSales.email.label", "Work email")}
              error={errors.email}
              hint={t("contactSales.email.hint", "We’ll reply to this address.")}
            >
              <input
                ref={emailRef}
                id="contact-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={status === "sending"}
                // eslint-disable-next-line i18n/no-hardcoded-text -- an example address, not prose
                placeholder="you@company.com"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "contact-email-error" : "contact-email-hint"}
                className={fieldClass(errors.email)}
              />
            </Field>

            <Field
              id="contact-description"
              label={t("contactSales.description.label", "How can we help your organization?")}
              error={errors.description}
            >
              <textarea
                id="contact-description"
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={status === "sending"}
                placeholder={t(
                  "contactSales.description.placeholder",
                  "Share your team size, the models or agents you need and any security or compliance requirements…",
                )}
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? "contact-description-error" : undefined}
                className={`${fieldClass(errors.description)} resize-y`}
              />
            </Field>

            {/* The server's own words, not a generic failure. It is
                specific enough to act on, and the fields above still hold
                everything the user typed. */}
            {apiError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-danger/40 bg-danger/10 p-3.5"
              >
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <p className="text-[11px] leading-relaxed text-danger">{apiError}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={status === "sending"}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent py-3.5 text-sm font-bold text-on-accent shadow-lg transition hover:bg-accent-hover disabled:opacity-50"
            >
              {status === "sending" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{status === "sending" ? t("contactSales.sending", "Sending…") : t("contactSales.submit", "Send Request")}</span>
            </button>
          </form>
        }
      </div>
    </div>,
    document.body,
  );
}

function fieldClass(hasError) {
  return `w-full rounded-xl border bg-sunken px-3.5 py-2.5 text-sm text-ink placeholder:text-faint transition focus:outline-none ${
    hasError ? "border-danger focus:border-danger" : "border-line focus:border-line-strong"
  }`;
}

function Field({ id, label, error, hint, children }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[11px] font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[11px] text-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
