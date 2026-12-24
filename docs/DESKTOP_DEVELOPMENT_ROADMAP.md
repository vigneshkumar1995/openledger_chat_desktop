# Development roadmap

Order follows dependencies: every screen needs the API forwarding and the router; account features need sign-in; billing needs sign-in and external links.

```
Shared sync ─► Router and shims ─► API forwarding ─► Sign-in ─► Chat, Agentic, Tools ─► Workbench ─► Billing ─► Release
                                        └─► Guest chat, plans (no sign-in needed)
Window, menu, tray, updates: independent of the screens
```

| # | Phase | Priority | Complexity | Main files | Done when | State |
|---|---|---|---|---|---|---|
| 1 | Analysis and scope | High | Medium | `docs/` | Every route classified | Done |
| 2 | Framework and architecture | High | Medium | `docs/` | Decision recorded | Done |
| 3 | Shared source sync, build | High | High | `scripts/`, `vite.config.mjs` | Clean checkout builds | Done |
| 4 | Router, Next.js replacements | High | High | `src/renderer/{next,app}` | All screens open; reload and Back work | Done |
| 5 | API forwarding | High | High | `src/main/app-protocol.js` | Streaming, stop, offline tested | Done |
| 6 | Sign-in and session | High | High | `src/main/auth` | Works against the live Clerk instance | Built; live check open |
| 7 | Chat, Agentic Chat | High | Medium | `screens/{quick-chat,agentic-chat}` | Live answers, attachments, media | Built; live check open |
| 8 | AI Tools, documents | High | Medium | `screens/{tools,office}` | Live run of one tool of each kind | Built; live check open |
| 9 | Account, plans, credits | High | Medium | `screens/subscription.jsx` | Stripe test payment from start to finish | Built; live check open |
| 10 | Window, menu, tray, notifications, preferences | Medium | Medium | `src/main` | Checked on each OS | Built; macOS and Windows check open |
| 11 | Connectors | Medium | High | `windows.js` `openConnector` | Slack, Notion, Google each connect | Built; live check open |
| 12 | Installers and signing | High | Medium | `electron-builder.config.cjs` | Signed builds install on clean machines | Linux done; macOS and Windows need certificates |
| 13 | Auto-update | Medium | Medium | `updater.js` | An old build updates itself | Built; needs a host and signed builds |
| 14 | Desktop workbench: panes, commands, palette, history, inspector, windows | High | High | `src/renderer/workbench`, `src/common` | Keyboard and mouse tests pass | Done on Linux; macOS and Windows check open |
| 16 | One sidebar, dialogs for settings and plans, shared page layout | High | Medium | `src/renderer/workbench`, `styles` | Reviewed on each OS, then merged to `main` | Built on branch `redesign/desktop-layout` |
| 17 | Compare, Souls, Library, Community Feed and the other web features | High | Medium | `screens/features.jsx`, `workbench/history` | Live check of each | Built; live check open |
| 15 | Translate the frame | Medium | Low | `workbench`, `commands.js` | Seven languages | Not started |

## Testing strategy

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | Forwarding rules, sign-in, deep links, config, routes, what ships, layout, commands, history, search ranking |
| End to end | Playwright driving the real app | Screens, sign-in, streaming, stop, restart, sign-out; panes, shortcuts, menus, drag and drop, windows |
| Contract | The mock backend imports the web app's real request guard and allow-list | A web change that would break the desktop app fails here after a sync |
| Packaged | `npm run test:packaged` | The built app starts |
| Manual | Checklist in `DESKTOP_TESTING_REPORT.md` | Live backend, OS integration, payments |

## Risks

| Risk | Effect | Response |
|---|---|---|
| Clerk's Native API or redirect is not enabled | Nobody can sign in | Check first (setup guide, step 4) |
| Google blocks sign-in inside app windows | Google connectors may not connect | Needs a backend route that finishes the connection from the system browser |
| The web app changes daily | The desktop copy goes stale | `npm run shared:check` before each release |
| Web and desktop share one API | A web API change can break installed apps | Keep old request shapes working while old versions are in use |
| Electron security fixes | Old builds stay exposed | Update at least every two months, with auto-update on |
