/**
 * Desktop: the gateway is reached by the backend only. Shared error helpers
 * import modules that name it, so these are inert and hold no address.
 */
export const GATEWAY_BASE_URL = "";
export const GATEWAY_API_URL = "";
export const GATEWAY_VIDEOS_API_URL = "";
const serverOnly = () => {
  throw new Error("The model gateway is only reachable from the backend.");
};
export const resolveGatewayApiKey = serverOnly;
export const gatewayApiKey = serverOnly;
