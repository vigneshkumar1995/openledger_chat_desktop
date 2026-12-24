/**
 * Desktop: Clerk's browser SDK is not loaded. The main process talks to
 * Clerk's native API and holds its credentials, so nothing here can see them.
 */
export const getClerk = () => null;
export const clerkSignedIn = () => false;
export const clerkSessionToken = async () => null;
export const waitForClerkClient = async () => null;
export const waitForClerkLoaded = async () => null;
export const clerkSignOut = async () => {
  await window.heyopen.auth.signOut();
};
export const onClerkChange = () => () => {};
