/**
 * "Finish a provider sign-in back on THIS page" — held by a page that has
 * work waiting for the sign-in (an AI Tool page whose Generate was pressed
 * by a guest: components/tools-hub/workspaces/parts/use-pending-run.js).
 * ------------------------------------------------------------------
 * A Google / Apple / Discord / X sign-in leaves the site, so it finishes
 * wherever Clerk is told to send it: CLERK_AFTER_SIGN_IN (/agentic-chat)
 * for every other surface — that default is a product decision and stays.
 * While a page holds this, lib/auth/use-clerk-social.js sends the round
 * trip back to the page it started on instead.
 *
 * A page-level hold rather than a login-modal option, because the modal is
 * also reopened by others (sso-return-handler after a Cancel) and that
 * second attempt must come back here too.
 *
 * Read only at the moment a provider sign-in starts; nothing is stored.
 */

let holds = 0;

/** Hold the return for as long as the returned release function is not called. */
export function holdSignInReturn() {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

/** True while some page on screen wants the sign-in to come back to it. */
export function signInReturnsHere() {
  return holds > 0;
}

/*
 * The sign-in PAGE (/login?from=…, components/auth/auth-page.jsx) names the
 * page to return to explicitly: while it is on screen, a provider sign-in
 * finishes at that page instead of the default — and instead of /login
 * itself, which is where currentPath() would point.
 */
let target = null;

/** Set the return page for provider sign-ins; returns the clear function. */
export function setSignInReturnTarget(path) {
  const mine = typeof path === "string" && path ? path : null;
  target = mine;
  return () => {
    if (target === mine) target = null;
  };
}

/** The page a provider sign-in should finish on, or null for the default. */
export function signInReturnTarget() {
  return target;
}
