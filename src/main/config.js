/**
 * Where the backend lives. Values are compiled in from .env (scripts/build.mjs);
 * an unpackaged run may override them from the environment. A packaged app
 * never does, so nobody can point an installed copy at another server.
 */
import { app } from "electron";

/* global __DESKTOP_CONFIG__ */
const compiled = typeof __DESKTOP_CONFIG__ === "undefined" ? {} : __DESKTOP_CONFIG__;
const KEYS = Object.freeze({
  webOrigin: ["HEYOPEN_WEB_ORIGIN", "https://www.heyopen.ai"],
  studio: ["NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL", ""],
  base: ["NEXT_PUBLIC_BASE_SERVER_URL", ""],
  reward: ["NEXT_PUBLIC_REWARD_SERVER_URL", ""],
  card: ["NEXT_PUBLIC_CARD_SERVER_URL", ""],
  clerkKey: ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", ""],
  oauthRedirect: ["HEYOPEN_OAUTH_REDIRECT", "heyopen://sso-callback"],
  mediaHosts: ["HEYOPEN_MEDIA_HOSTS", ""],
  updateUrl: ["HEYOPEN_UPDATE_URL", ""],
});

export function readConfig({ packaged = app.isPackaged, env = process.env, defaults = compiled } = {}) {
  const read = ([key, fallback]) => String((packaged ? undefined : env[key]) || defaults[key] || fallback).trim();
  const raw = Object.fromEntries(Object.entries(KEYS).map(([name, spec]) => [name, read(spec)]));
  const origin = new URL(raw.webOrigin);
  if (packaged && origin.protocol !== "https:") throw new Error("HEYOPEN_WEB_ORIGIN must be https.");
  return Object.freeze({
    ...raw,
    webOrigin: origin.origin,
    clerkUrl: packaged ? "" : (env.HEYOPEN_DEV_CLERK_URL ?? ""), // tests only
    mediaHosts: raw.mediaHosts.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
  });
}
