/**
 * Desktop: the email-code sign-in of the shared panel, run by the main
 * process. Exports the same functions as the web module, and errors keep
 * Clerk's shape ({ errors: [{ code }] }) so the messages match the web app's.
 */
import { readableAuthError } from "@/lib/auth/auth-error";
import { finishDesktopSignIn, unwrap } from "@desktop/app/desktop-session";
import { tx } from "@/lib/i18n/translate";

export const CLERK_SIGN_IN = "signIn";
export const CLERK_SIGN_UP = "signUp";

export async function clerkSendEmailCode(email) {
  return unwrap(await window.heyopen.auth.startEmail(email)).mode;
}

export async function clerkVerifyEmailCode(code, mode) {
  await finishDesktopSignIn(unwrap(await window.heyopen.auth.verifyEmail({ code, mode })));
}

const MESSAGES = {
  form_code_incorrect: () => tx("auth:email.codeIncorrect", "That code isn’t right. Check it and enter it again."),
  verification_expired: () => tx("auth:email.codeExpired", "That code has expired. Send a new one."),
  verification_failed: () => tx("auth:email.tooManyIncorrect", "Too many incorrect attempts. Send a new code."),
  too_many_attempts: () => tx("auth:email.tooManyIncorrect", "Too many incorrect attempts. Send a new code."),
  rate_limit_exceeded: () => tx("auth:email.rateLimited", "Too many attempts. Please wait a moment and try again."),
  form_param_format_invalid: () => tx("auth:email.invalidAddress", "Enter a valid email address."),
  form_param_nil: () => tx("auth:email.invalidAddress", "Enter a valid email address."),
};

export function messageForClerkEmail(err) {
  const known = MESSAGES[err?.errors?.[0]?.code];
  return known ? known() : readableAuthError(err);
}
