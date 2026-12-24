/**
 * Uploads and downloads that the shared code makes straight to file storage.
 * Storage only accepts the website's origin, so they go through the main
 * process, which checks the host (app-protocol.js, /__transfer).
 */
export function routeTransfer(input, init, origin = window.location.origin) {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : null;
  if (!raw || !/^https:\/\//i.test(raw) || new URL(raw).origin === origin) return null;
  const method = String(init?.method || "GET").toUpperCase();
  return method === "GET" || method === "PUT" ? `/__transfer?url=${encodeURIComponent(raw)}` : null;
}
export function installTransfers(target = window) {
  const native = target.fetch.bind(target);
  target.fetch = (input, init) => native(routeTransfer(input, init, target.location.origin) ?? input, init);
}
