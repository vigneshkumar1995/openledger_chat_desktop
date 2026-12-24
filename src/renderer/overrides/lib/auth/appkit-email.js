/** Desktop: no embedded wallet. Email sign-in is lib/auth/clerk-email.js. */
const unavailable = async () => {
  throw new Error("Wallet sign-in isn't available in the desktop app.");
};
export const canUseCustomEmail = () => false;
export const waitForCustomEmail = async () => false;
export const requestEmailCode = unavailable;
export const submitOtp = unavailable;
export const finishConnection = unavailable;
export const waitForDevice = unavailable;
export const resetEmbeddedEmailSession = async () => {};
