/**
 * Desktop: no wallet SDK (see src/renderer/vendor/appkit.js). REOWN_ENABLED
 * stays true because the shared UI uses it to mean "accounts are available".
 */
export const REOWN_ENABLED = true;
export const openConnectModal = () => false;
export const openWalletList = () => false;
export const ReownProvider = ({ children }) => children;
