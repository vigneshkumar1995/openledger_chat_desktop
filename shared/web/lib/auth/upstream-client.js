/**
 * Sends a signed-in browser call through /api/upstream when it is one the
 * proxy carries (lib/auth/upstream-routes.js), so the server can add the
 * HttpOnly session token. Anything else goes to the service directly,
 * with no token, as an anonymous call.
 */

import { sessionMarker } from "./cookies";
import { UPSTREAM_PREFIX, upstreamRouteAllowed } from "./upstream-routes";
import { MULTIPART_HEADER } from "@/lib/http/api-request-guard";

/** An axios request interceptor body for `service`; returns the (possibly re-routed) config. */
export function routeThroughSession(service, config) {
  const url = String(config.url || "");
  if (config.skipAuth || typeof window === "undefined" || !url.startsWith("/") || !sessionMarker()) return config;
  const path = url.split(/[?#]/)[0];
  if (!upstreamRouteAllowed(service, config.method || "get", path)) return config;
  config.baseURL = `${UPSTREAM_PREFIX}/${service}`;
  if (typeof FormData !== "undefined" && config.data instanceof FormData) config.headers[MULTIPART_HEADER] = "1";
  return config;
}
