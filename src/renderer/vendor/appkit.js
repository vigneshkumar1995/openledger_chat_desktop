/**
 * Stand-in for the Reown AppKit hooks the shared UI reads.
 * The current sign-in screen offers no wallet option (sign-in-panel.jsx), so
 * the desktop app carries no wallet SDK: every hook reports "no wallet".
 */
const none = Object.freeze({ address: undefined, isConnected: false, status: "disconnected" });
export const useAppKitAccount = () => none;
export const useAppKitNetwork = () => ({ chainId: undefined, caipNetwork: undefined, switchNetwork: async () => {} });
export const useDisconnect = () => ({ disconnect: async () => {} });
export const useAppKit = () => ({ open: async () => {}, close: async () => {} });
export const useAppKitState = () => ({ open: false });
export const useAppKitProvider = () => ({ walletProvider: undefined });
export const useWalletInfo = () => ({ walletInfo: undefined });
export const mainnet = { id: 1, name: "Ethereum" };
export const arbitrum = { id: 42161, name: "Arbitrum One" };
export const base = { id: 8453, name: "Base" };
export const useBalance = () => ({ data: undefined, isLoading: false });
