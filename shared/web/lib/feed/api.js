/**
 * Community feed API.
 * ------------------------------------------------------------------
 * NOTE the plural: the route is /feeds/feeds-storages. The singular
 * /feed/... returns Express's "Cannot GET" 404.
 *
 * PUBLIC: the endpoint serves the feed without an Authorization header,
 * so logged-out visitors get real content.
 *
 * It does still reject a BAD token with 401 rather than ignoring it —
 * which is worse than being anonymous. A stale cookie (this app clears
 * sessions when a wallet disconnects) would otherwise break a page that
 * works fine for guests, so a 401 retries once without the header.
 *
 * The token is still sent when present, so any per-user fields the
 * backend adds later (liked-by-me, own items) keep working. It comes from
 * nodeServerAxios, which reads the session cookie — callers never pass a
 * token and none is hardcoded.
 */

import nodeServerAxios from "@/lib/auth/node-server-axios";

/**
 * One page of published feed items.
 *
 * @param {{ page?: number, limit?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ items: object[], pagination: object }>}
 */
export async function listFeed({ page = 1, limit, signal } = {}) {
  const params = { page };
  if (limit) params.limit = limit;

  let res;
  try {
    res = await nodeServerAxios.get("/feeds/feeds-storages", { params, signal });
  } catch (err) {
    if (err?.response?.status !== 401) throw err;
    // Expired or otherwise rejected session: read the feed anonymously
    // rather than showing an error for content that is public.
    // `skipAuth` (not a header override) — the request interceptor would
    // re-attach the token and the retry would 401 again.
    res = await nodeServerAxios.get("/feeds/feeds-storages", {
      params,
      signal,
      skipAuth: true,
    });
  }

  return {
    items: Array.isArray(res.data?.data) ? res.data.data : [],
    // { total, currentPage, totalPages, hasNextPage }
    pagination: res.data?.pagination || null,
  };
}
