/** Every IPC channel, named once. The preload exposes these and nothing else. */
export const IPC = Object.freeze({
  BOOT: "app:boot", // sync: the few values the first paint needs
  AUTH_EMAIL_START: "auth:email-start",
  AUTH_EMAIL_VERIFY: "auth:email-verify",
  AUTH_OAUTH_START: "auth:oauth-start",
  AUTH_OAUTH_CANCEL: "auth:oauth-cancel",
  AUTH_SIGN_OUT: "auth:sign-out",
  SESSION_MARKER: "session:marker", // event
  PREFS_GET: "prefs:get",
  PREFS_SET: "prefs:set",
  LANGUAGE_SET: "language:set",
  THEME_SET: "theme:set",
  NOTIFY: "notify",
  UPDATE_CHECK: "update:check",
  UPDATE_INSTALL: "update:install",
  UPDATE_STATE: "update:state", // event
  MENU_POPUP: "menu:popup",
  CONFIRM: "dialog:confirm",
  WINDOW_NEW: "window:new",
  DOWNLOAD_DONE: "download:done", // event
  DOWNLOAD_SHOW: "download:show",
  CONNECTION_CHECK: "connection:check",
  CONNECTION_STATE: "connection:state", // event: online, offline or reconnecting
  COMMAND: "app:command", // event: menu, tray and deep-link commands
});

export const OAUTH_STRATEGIES = Object.freeze(["oauth_google", "oauth_apple", "oauth_discord", "oauth_x"]);
