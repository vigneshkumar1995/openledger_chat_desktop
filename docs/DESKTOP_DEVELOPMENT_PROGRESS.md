# Development progress

Last updated: 24 December 2026.

**Next step:** review the work on `feature/web-features` (it contains `redesign/desktop-layout`), then commit and merge it. After that, on the Mac, run `npm run setup && npm run test:all`. Then sign in with a test account and work through the live checklist in the testing report.

"Verified Completed" is used only where every completion condition was tested.

| Module | Status | Tested by | Open |
|---|---|---|---|
| Analysis, scope, architecture, roadmap | Verified Completed | Review against source | |
| Shared source sync | Verified Completed | Clean-checkout run, unit tests | |
| Build | Verified Completed | Clean-checkout run | |
| Router and Next.js replacements | Verified Completed | Unit, e2e: 8 screens, 6 dialogs, reload, Back | |
| API forwarding | Verified Completed | Unit, e2e: stream, stop, offline, headers | Live backend |
| Sign-in: email | Testing In Progress | Unit, e2e with mock Clerk | Live Clerk instance |
| Sign-in: Google, Apple, Discord, X | Testing In Progress | Unit with mock Clerk | Live Clerk instance and redirect |
| Session, restart, sign-out | Verified Completed | e2e | |
| Quick Chat | Testing In Progress | e2e: send, stream, stop, history | Media, attachments, voice |
| Agentic Chat | Testing In Progress | e2e: one run | Approvals, files, media |
| Workbench: sidebar, search, shortcuts, dialogs, details | Testing In Progress | Unit, e2e (Linux) | macOS and Windows by hand |
| History: sidebar, table, folders, bulk actions | Testing In Progress | Unit, e2e with a mock account | Live account |
| Multiple windows, native context menus | Testing In Progress | e2e; menus answered by a stand-in | By hand on each OS |
| Compare | Testing In Progress | e2e with a mock: answers, judge, pictures, failure, background run, history | Live models and credits |
| Souls | Testing In Progress | e2e with a mock: catalogue, search, chat, reopening | Live Souls and trial limits |
| Library, Community Feed | Testing In Progress | e2e with a mock: filters, search, delete, use in chat, scrolling, download | Live media |
| Scheduled, Meeting notes, Photo styles | Testing In Progress | e2e with a mock: reminders; notes list; a style starting a chat | Live task run; recording a meeting |
| Team chats | Implementation Completed | Tried once by hand in a build with the flag on | Automatic tests, live agents |
| Invite friends | Testing In Progress | e2e with a mock | Live code |
| AI Tools | Testing In Progress | e2e: search, kinds, pins, recent, run, link tools, divider, small window | Live run |
| Settings | Testing In Progress | e2e: 5 of 9 sections open | Live data |
| Documents, sheets, slides | Implementation Completed | Builds | Open a real document |
| Account, plans, credits, cancel | Testing In Progress | e2e: plan reload, checkout opens outside | Stripe test payment |
| Connectors | Implementation Completed | Screen opens | Live connection; Google may refuse an app window |
| Menu, tray, notifications, preferences | Testing In Progress | Unit (menu), e2e (preferences) | By hand on each OS |
| Auto-update | Implementation Completed | None | Update host, signed builds |
| Linux packages | Testing In Progress | Packaged app starts | Install the deb and AppImage |
| macOS and Windows packages | Blocked | App folders assemble | Certificates, and those systems |

## Record

- **App improvements (26 December, `feature/app-improvements`):** AI Tools as tiles; Usage names tools instead of their ids; Credits history types start with a capital; English texts say this computer instead of this browser (`app/desktop-words.js`).
- **Connection lost and back (25 December, `feature/offline-handling`):** one judge in the main process, a sign in the window's bar, Retry where an answer broke, and everything that failed to load loads by itself. Audit and design: `DESKTOP_CONNECTIVITY.md`.
- **Chat actions in the sidebar (25 December, `feature/web-features`):** a "…" button on the chat under the pointer opens the same menu as right-click and the top bar.
- **One share link per chat (25 December, `feature/web-features`):** while an Agentic Chat has a link, the Share panel shows it and offers no new one. Repeated clicks, and reopening the panel while a link is being made, give the same link. Frontend only.
- **Octopus while a tool works, dark settings (25 December, `feature/web-features`):** a running tool shows the web app's own loading octopus. In the dark theme, blocks in Settings and Plans use the app's raised surface instead of the page's near-black.
- **Tools in an empty chat (25 December, `feature/web-features`):** Quick Chat and Agentic Chat show six tools below the box: pinned, then last used, then some to start with. Fixed: their icons had no colour until AI Tools had been opened.
- **AI Tools (25 December, `feature/web-features`):** a tool opens as a full-height workspace: name, one line, form and result side by side, main button always in view. The list keeps its order and sections by kind, with a tile for each tool (26 December); a card layout grouped by goal was tried and dropped at the owner's request. Tools can be pinned, and then show above "Recently used". Tiles show the purpose on two lines, headings carry a count and stay on top while scrolling, and a pin appears on the tile under the pointer.
- **Without an account (24 December, `feature/web-features`):** a settings menu beside "Sign in", with theme and language, and a Sign in button in the top bar of chats. The theme is in the signed-in account menu too.
- **New (24 December, `feature/web-features`):** it opens a small choice beside the button, Quick Chat or Agentic Chat, instead of a chat. A new comparison starts from Compare.
- **Desktop-native pages (24 December, `feature/web-features`):** a design system (`src/renderer/kit`, [DESKTOP_DESIGN_SYSTEM.md](DESKTOP_DESIGN_SYSTEM.md)) and Library, Community Feed, Souls, Scheduled, Meeting notes, Photo styles, History and AI Tools rebuilt on it, over the web app's own data code. One media viewer and one video player everywhere. Synced, Share and the Soul moved to the window's top bar; Share is a panel under its button. Confirmations are the system's. Downloads go to Downloads and say so. No new packages. The backend has no polls, and no names, likes or comments for the feed, so none are shown.
- **Web features (24 December, `feature/web-features`):** Compare, Souls, Library, Community Feed, Scheduled, Meeting notes, Photo styles, Team chats (flagged) and Invite, on the web app's own code. Comparisons joined the history, search and folders. Fixed: Quit did nothing, silently, while an answer was being written; it now asks.

- **Octopus (24 December, same branch):** the website's 3D octopus, at rest and without the seasonal hat, beside the start screen's greeting. It ships as a 0.3 MB image strip, so the app doesn't load the 3D engine. `scripts/render-octopus.mjs` makes the strip again if the website's octopus changes.
- **Third pass (24 December, branch `redesign/desktop-layout`):** icon rail, top toolbar, per-area sidebars and status bar replaced by one sidebar; settings and plans became dialogs; AI Tools and History became pages; start screen centred. Fixed: resizing beside a chat row could drag the chat instead; a plain link to plans reloaded the window.
- **Second pass (24 December):** the web-style frame was replaced by the workbench, and the scope cut to seven features. Compare, Souls, Library, Feed, Agents, Notes, Scheduled, Styles and Rooms were removed; 90 fewer shared files ship.
- **Modified in the web app:** nothing.
- **Reused:** 935 source files, listed with hashes in `shared/manifest.json`; 22 overrides.
- **APIs:** unchanged. The web app's `/api/*`, Studio, the account API, Clerk's native API.
- **Tests:** 205 unit, 144 end to end, all passing.

## Decisions waiting for the owner

1. Turn on Clerk's Native API and allow `heyopen://sso-callback`.
2. Which storage hosts go in `HEYOPEN_MEDIA_HOSTS`.
3. Whether to add `GET /api/guest/credits` to the web app.
4. Apple and Windows signing certificates, and where updates are hosted.
5. The live backend addresses and `pk_live_…` Clerk key for a production `.env`. The web app's `.env.production` holds dev values.
6. The mobile app also uses `heyopen://`. They don't clash on different devices; on an Apple silicon Mac with the iOS app installed they could.

## Resuming

1. Read this file, then `git status`.
2. `npm run shared:check` shows what moved in the web app.
3. `npm run test:all` before changing anything.
