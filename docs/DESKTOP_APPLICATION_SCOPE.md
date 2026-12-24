# Desktop application scope

Source of truth for what the desktop app contains. Based on the web app's source on 24 December 2026 (branch `other/ui-feedback`): 87 page routes, 116 files under `app/api`.

**Rule used (owner's decision, 24 December 2026, replacing the earlier seven-feature scope):** the desktop app has every feature a person can reach in the web app. The web app is a reference for behaviour, not for layout. Marketing pages, and features the web app itself switches off, are left out.

## 1. What the web app is

- Next.js 16 App Router, React 19, JavaScript, Tailwind 4 + HeroUI, Redux, i18next (7 languages).
- It is also the backend-for-frontend: `/api/*` holds the session (an HttpOnly cookie) and calls Studio, the account API and the model gateway.
- Quick Chat history is kept on the device (IndexedDB). Agentic Chat can keep threads on the account or on the device.
- Sign-in: Clerk (Google, Apple, Discord, X, email code), exchanged for a HeyOpen session. The current sign-in screen has no wallet option.

## 2. Route inventory and classification

### In the desktop app

| Feature | Desktop address | Web source it draws on |
|---|---|---|
| Chat | `/chat/[id]` | `/chat`, `/quick-chat` |
| Agentic chat | `/agentic-chat/[id]` | Same |
| Documents an agentic chat makes | `/agentic-chat/{docs,sheets,slides}/[id]` | Same. Opened from a chat, not from navigation |
| Tools | `/ai-tools`, `/ai-tools/[slug]` | Same: 174 live tools, including the Uncensored group |
| Compare | `/compare-mode`, `/compare/[id]` | Same screen, pickers, price check and judge |
| Souls | `/soul`, `/soul/[slug]/[threadId]` | Same catalogue, profiles and chat |
| Library | `/library` | Same |
| Community Feed | `/feed` | Same |
| Scheduled, Meeting notes, Photo styles | `/agentic-chat/{scheduled,notes,styles}` | Same. Under More in the sidebar |
| Team chats | `/agentic-chat/rooms/[id]` | Same. Only when `NEXT_PUBLIC_AGENTIC_ROOMS=1`, as on the web |
| Invite friends | Account menu | The web's Invite panel |
| History | `/history`, and the sidebar | New: the web only has its sidebar |
| Sign-in | `/login`, `/signup` | Same panel, desktop layout |
| Subscriptions | Plans dialog (`/subscription`), `/credits`, `/cancellation-survey` | Same payment logic, new layout |
| Settings | Settings dialog (`/settings/[section]`), `/agentic-chat/connectors` | The web's Settings dialog and `/account` |

### Left out because the web app switches them off

| Feature | How the web app has it |
|---|---|
| Agents (`/agents`) | Not in its menu (`enabled: false`); cards show placeholder ratings and downloads (`lib/agents/placeholder.js`) |
| Projects, Assistants, Templates, voice mode | Off in `lib/agentic-v2/chat-features.js` |
| Studios | Redirect to Agentic Chat |
| Discover | Not in its menu; sample data |

### Redirected to the nearest desktop screen

`/home`, `/tools`, `/uncensored-ai`, `/account`, `/studios`, `/agentic-chat/{tools,studio/*,assistants,projects}`.

### Website, SEO or marketing: excluded

`/`, `/pricing`, `/models`, `/models/[slug]`, `/blog`, `/blog/[slug]`, `/docs`, `/faq`, `/help`, `/memory`, `/private`, `/terms`, `/privacy-policy`, `/affiliate`, `/alternatives`, `/alternatives/[slug]`, `/compare-ai-models`, `/what-is-heyopen`, `/chatgpt-alternative`, `/venice-alternative`, `/private-ai-chat`, `/anonymous-ai-chat`, `/all-ai-models-in-one-app`, `/abliteration-ai`, `/abliterated-vs-uncensored-vs-jailbreak`, `/obliterated-ai-models`, `/obliteratus-kimi-k3-1-pro`, `/kimi-k3-1-pro-abliterated`, `/christmas-tree`, `/christmas-tree/[code]`, `/campaign`, `/waitlist-callback`, `/waitlist-finish`.

Links to these from inside the app (Terms, Privacy, Help) open in the browser.

### Web plumbing: not needed on desktop

| Route | Why |
|---|---|
| `/sso-callback`, `/mobile-email`, `/telegram/connect` | Sign-in steps for other clients |
| `/checkout/return`, `/payment/success`, `/payment/cancelled` | Shown in the browser after payment |
| `/share/[id]`, `/share/a/[id]` | Public viewer for people without the app |
| `/ops/k7m2-catalog` | Internal admin |
| `/discover`, `/token-dashboard`, `/api-access`, `/model-factory`, `/deploy`, `/propose` | Hidden or unfinished on the web (`enabled: false`, or mock data) |

## 3. Features and where they come from

| Feature | Class | Main source | API |
|---|---|---|---|
| Quick Chat: streaming, stop, regenerate, attachments, images, video, widgets | Core | `components/chat`, `lib/chat` | `/api/chat`, `/api/video`, `/api/media/*` |
| Agentic Chat: runs, approvals, plans, cards | Core | `components/agentic-v2`, `lib/agentic-v2` | `/api/agentic/v2/*` |
| AI Tools | Core | `components/tools-hub`, `lib/tools-hub` | `/api/tools/*` |
| Connected apps; documents, sheets, slides | Core | `components/agentic-v2` | `/api/agentic/v2/*` |
| History, search, folders, archive, rename | Core | `lib/chat/conversation-*`, `history-*` | Device storage, Studio threads |
| Memory, privacy level, encrypted models | Core | `lib/memory`, `lib/e2ee` | `/api/memory/*`, `/api/e2ee/attestation` |
| Voice: dictation, read aloud | Core | `lib/chat/use-dictation`, `lib/voice` | `/api/transcribe`, `/api/speak` |
| Plans, credits, top-up, invoices, cancel | Core | `lib/billing`, `components/subscription` | `/api/upstream/studio/{subscriptions,stripe,users}/*` |
| Account | Core | `components/account` | `/api/upstream/*` |
| Design system, languages, redirect-safe helpers | Shared infrastructure | `app/globals.css`, `lib/i18n`, `lib/redux` | |
| Sidebar, search, shortcuts, history table, dialogs, details panel | Desktop-specific | `src/renderer/workbench` | |
| Windows, menus, tray, deep links, updates, preferences | Desktop-specific | `src/main`, `src/preload` | |
| Analytics tags, Google One Tap, SEO metadata | Website | Not included | |

## 4. New desktop work

Router and Next.js replacements, native sign-in, API forwarding, session storage, checkout in the browser with plan refresh, connector sign-in window, preferences screen, notifications, packaging. See `DESKTOP_ARCHITECTURE.md`.

## 5. Known differences from the web app

| Difference | Reason | To close it |
|---|---|---|
| A guest's remaining credits are not shown | No API returns them; the web renders them into the page. The backend still enforces the limit | Add a small `GET /api/guest/credits` route |
| No support chat widgets | Third-party scripts are not allowed in the app window | Help menu opens the help center |
| The desktop frame is in English in every language | New text, not yet translated. Chats, tools, plans and most settings use the web's translations | Translate the text in `src/renderer/workbench` and `src/common/commands.js` |
| Dictation records, then transcribes | Chrome's live speech service is not available in Electron | None needed |
