/**
 * Client feature flags for Agentic Chat v2 (build-time NEXT_PUBLIC_*).
 *
 *   NEXT_PUBLIC_AGENTIC_V2=1          /agentic-chat renders the v2 screen; otherwise v1
 *   NEXT_PUBLIC_AGENTIC_V2_REPLAY=1   dev only: the screen may run against
 *                                     scripts/replay-ndjson.mjs without sign-in
 *
 * The server-side kill switch (AGENTIC_V2_KILL, see lib/agentic-v2/server/config.js)
 * overrides the first one at runtime without a rebuild.
 */

export const isAgenticV2Enabled = () => process.env.NEXT_PUBLIC_AGENTIC_V2 === "1";
/**
 * Agentic Chat is the app's default chat (New Chat and the bare /chat open
 * it) for members whose plan includes it. NEXT_PUBLIC_AGENTIC_DEFAULT=0
 * turns that off without turning v2 off.
 */
export const isAgenticDefaultEnabled = () => isAgenticV2Enabled() && process.env.NEXT_PUBLIC_AGENTIC_DEFAULT !== "0";
/**
 * Team rooms (multi-agent group chat). NEXT_PUBLIC_AGENTIC_ROOMS=1 shows the
 * "Team chats" list, the room pages and the rooms BFF routes; anything
 * else hides all of it. Needs v2 itself on.
 */
export const isAgenticRoomsEnabled = () => isAgenticV2Enabled() && process.env.NEXT_PUBLIC_AGENTIC_ROOMS === "1";
export const isReplayMode = () => process.env.NEXT_PUBLIC_AGENTIC_V2_REPLAY === "1" && process.env.NODE_ENV !== "production";
