/** Desktop: the window never leaves for a provider, so no sign-in is ever "pending" across a page load. */
export const isAuthPending = () => false;
export const authPendingAgeMs = () => Infinity;
export const isAuthPendingInherited = () => false;
export const markAuthPending = () => {};
export const clearAuthPending = () => {};
export const useAuthPending = () => false;
