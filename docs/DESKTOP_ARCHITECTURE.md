# Desktop architecture

## 1. Framework decision: Electron

I compared the options against what this codebase needs.

| Need | Electron | Tauri 2 | Flutter / React Native desktop | Wails / Neutralino |
|---|---|---|---|---|
| Reuse 760+ existing React source files | Yes | Yes | No: full UI rewrite | Yes |
| Same rendering on all three OSes | One bundled Chromium | Three engines: WebView2, WKWebView, WebKitGTK | Own renderer (Flutter) | Three engines, like Tauri |
| Microphone recording on Linux | Works | Weak in WebKitGTK | Plugins | Weak |
| Streaming API through a private scheme, with an HttpOnly cookie jar | Built in | Must be written in Rust, and tested per engine | Must be rebuilt | Must be written |
| Team skills (JavaScript) | Match | Adds Rust | Adds Dart or native code | Adds Go / limited |
| Download size | About 120–145 MB | About 10–20 MB | About 30–60 MB | About 10–20 MB |
| Memory | Higher | Lower, though each still runs a web engine | Lower | Lower |

**Why Electron:** the app's value is in its existing screens, and they are tested on Chromium. Tauri's saving is real (roughly 100 MB of download), but it moves the cost into three browser engines and a second language. That is the wrong trade for a small team shipping to three systems.

**Is another framework clearly better?** No. Flutter and React Native would mean rewriting the product. Wails and Neutralino share Tauri's engine problem with a smaller ecosystem.

**What we accept:** larger downloads, more memory, and a duty to update Electron regularly, because each release carries Chromium security fixes. The UI does not depend on Electron (it sees only `window.heyopen` and local URLs), so moving to Tauri later would replace `src/main` and `src/preload`, not the screens.

*The Tauri, Flutter and Wails sizes are typical published figures, not measured here. The Electron figures are from this build.*

## 2. Shape

```
┌ Window (sandboxed, no Node) ──────────────┐   ┌ Main process ────────────────────────┐
│ src/renderer    router, screens, shims    │   │ app-protocol.js  API forwarding       │──► www.heyopen.ai/api/*
│ shared/web      screens and logic synced  │──►│ auth/            sign-in, session     │──► Studio, account API, Clerk
│                 from the web app          │   │ windows, menu, updater, preferences   │──► browser (checkout, links)
└ window.heyopen (src/preload): named calls ┘   └ cookie jar: session token, HttpOnly ──┘
```

This is not a website wrapper: the UI is compiled into the app and loads from `heyopen-app://app`. No page is loaded from heyopen.ai. The one exception is the small window for connecting a third-party app (section 6).

## 3. Shared code

`npm run shared:sync` follows the import graph from `src/renderer/main.jsx` and copies exactly the files it reaches from `../openledger_chat` into `shared/web` (789 source files and 145 images today). It only reads the web app.

| Layer | Where | Edit it? |
|---|---|---|
| Shared | `shared/web` | Never. Change it in the web app and sync, or override it |
| Overrides | `src/renderer/overrides`, same path as the file it replaces | Yes: 22 files, for the app shell, page shell, dialogs, viewer, Share, sign-in, session, language, wallet |
| Next.js replacements | `src/renderer/next` | Yes: link, navigation, dynamic, image |
| Desktop only | `src/main`, `src/preload`, `src/renderer/{app,kit,screens,workbench,styles}` | Yes |

`shared/web` is committed, so the desktop app builds without the web repository. The sync stops if a shared file was edited by hand, if server code becomes reachable, or if the trace is incomplete.

## 4. The workbench

```
┌ controls, mode ┬ header: title · the screen's own actions · details ┬──────────┐
│ New            │                                                    │ details  │
│ Search         │                                                    │ (off by  │
│ AI Tools       │              main (the screen)                     │ default) │
│ History        │                                                    │ models,  │
│ Connected apps │                                                    │ outline, │
│ Pinned         │                                                    │ tool     │
│ Folders        │                                                    │ facts    │
│ Recents        │                                                    │          │
│ account · plan │                                                    │          │
└────────────────┴────────────────────────────────────────────────────┴──────────┘
Over any screen: Search (Cmd/Ctrl+K), Settings (Cmd/Ctrl+,), Plans
```

| Rule | How |
|---|---|
| One sidebar, the same on every screen | `workbench/sidebar.jsx`. Order: places, then chats, then the account |
| Screens keep their place | Settings and Plans are dialogs (`overlay-state.js`), so a chat that is answering is never unmounted. Their addresses still work: `navigate()` hands them over |
| Pages look alike | Built from `src/renderer/kit`: see [DESKTOP_DESIGN_SYSTEM.md](DESKTOP_DESIGN_SYSTEM.md). `Cmd/Ctrl+F` goes to the page's search box |
| A chat's controls are in the window's top bar | Title, its menu and where it is kept on the left; Share and details on the right (`workbench/window-bar.jsx`) |
| The window controls never vanish | On the sidebar when it is open, on the header when it is not. The left window edge slides a closed sidebar out |
| A guest has every setting that needs no account | Beside "Sign in" at the foot of the sidebar: settings, theme, language, memory, storage, shortcuts, help, plans (`workbench/account-menu.jsx`) |
| New asks which chat | A flyout beside the button (`workbench/new-chat.jsx`), also on Cmd/Ctrl+N: Quick Chat or Agentic Chat. Nothing opens until one is chosen |
| Quiet by default | Chats have no status bar; lists have one. Notices appear at the bottom only when there is one |

| Part | File | Note |
|---|---|---|
| Commands | `src/common/commands.js` | One list for the native menu, shortcuts, search and shortcuts sheet |
| Frame | `workbench/workbench.jsx` | Mounts once. Only the screen inside changes |
| Dialog frame | `workbench/overlay.jsx` | Not a browser `<dialog>`: the shared checkout and confirmations must be able to open above it |
| Screen to frame | `workbench/screen-controls.js` | Shared screens hand actions to `<AppShell>`; our override passes them to the frame |
| Downloads | `src/main/downloads.js` | Saved to Downloads; the window says where and can show the file. It can only name files this app saved |
| Pane sizes | `workbench/layout.js` | A chat's details panel starts closed, a list's starts open. The user's sizes are kept; `fitLayout` decides what fits this window |
| History | `workbench/history/*` | One list for the sidebar, the History page and search |
| Look of shared screens | `styles/shared-screens.css` | Density and layout only |

**What is shared and what is new.** The chat engine, composer, tool forms and payments are the web app's code, so behaviour and money logic exist once. The frame, navigation, history, search, settings structure, model list and plan layout are new.

**Four places read the shared markup** instead of an API: the greeting and recent tools (the empty chat's container), the outline (`data-message-id`), Stop (the button's icon), and the tool divider (`.ws-cols`). Each has an end-to-end test, so a web change that breaks one fails a test after a sync.

**Windows.** Any chat, tool or screen can open in its own window. Windows share the session and stored chats, as browser tabs do on the web.

## 5. Requests

The UI makes the same relative calls as on the web. The main process answers them:

| Address | Goes to | Session |
|---|---|---|
| `/api/*` | The web app's API | Yes |
| `/__service/<name>/*` | Studio, account, reward or card service | Never |
| `/__transfer?url=` | Approved storage hosts, GET and PUT | Never |
| Showcase images | The website | Never |
| Anything else | The bundled app | |

`Origin` and `Sec-Fetch-*` headers are removed. The web app's request guard is written to accept such calls ("a request with neither header … is left to the route's own sign-in check"), so **no backend change is needed**. Closing a chat or pressing Stop cancels the backend request.

## 6. Sign-in and payments

1. The window asks the main process to start. Email: Clerk sends a code. Google, Apple, Discord, X: the system browser opens and returns by `heyopen://sso-callback`.
2. The main process exchanges the Clerk identity at `/auth/oauth/exchange`, then posts the token to `/api/auth/session`.
3. The backend sets its HttpOnly cookie in the main process's jar. The window receives only the non-secret `ethos_signed_in` marker.

Checkout pages open in the system browser. The app reloads the plan when it regains focus, and on `heyopen://checkout`.

Connecting a third-party app opens a small sandboxed window with the app's session, because the final step is our own API and must see the cookie.

## 7. State

Redux and the shared stores are unchanged. Chats stay in IndexedDB under the app's own profile. Window position and preferences are in `desktop.json`. The router keeps *address* and *mounted screen* separate, because the shared chat changes its address while an answer is streaming (`src/renderer/next/location-store.js`).

## 8. Security decisions

| Decision | Why |
|---|---|
| Sandbox on, context isolation on, Node off | A bug in the UI cannot reach the system |
| Strict CSP: no inline or remote script | Model output is rendered in this window |
| The session token never enters the window | A script flaw cannot steal it (tested) |
| IPC is named calls, checked for sender and input | No general-purpose channel |
| Deep links can only finish a sign-in this app started, or open a known screen | Any website can open a `heyopen://` link |
| The mobile app's `heyopen://auth-email?heyopen_session=` link is refused | It carries a session in a URL, so a link could sign someone into another account |
| Context menus and confirmations take labels and ids only | The window cannot ask for a menu role, a shortcut or code |
| New windows open only on the app's own addresses, twelve at most | The window cannot use them to show another site |
| Microphone and clipboard only | Camera, location and the rest are denied |
| Packaged builds ignore environment overrides and require https | An installed copy cannot be pointed at another server |
| Fuses: no run-as-node, no inspect flags, asar integrity, encrypted cookies | Hardens the installed copy |
| Public tool catalogue only | The raw catalogue contains server system prompts |
| Logs hide tokens, codes and email addresses | |
