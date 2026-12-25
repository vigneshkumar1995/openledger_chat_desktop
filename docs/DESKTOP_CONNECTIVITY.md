# Losing the connection, and getting it back

Audit and design, 25 December 2026. Branch `feature/offline-handling`.

## 1. What was found

The backend was cut off while each part of the app was in use, then restored. Before the change:

| Area | Connection lost | Connection back |
|---|---|---|
| Quick Chat | A broken answer said "network error", with no way to retry | Nothing happened |
| Agentic Chat | Sending said "Something went wrong. Try again."; opened offline it said "Agentic Chat is taking a break" | A running answer was picked up only if the computer's own network had gone, not when only the server had |
| Compare | A failed model could not be asked again | Nothing happened |
| AI Tools, workspaces | "Something went wrong" instead of "You seem to be offline" | Nothing to do: the form was kept |
| Library, Feed, Souls, Scheduled, Meeting notes | An error with Try again | Stayed on the error |
| Usage, Billing, Credits history | "Could not reach HeyOpen" | Stayed on the error |
| Whole app | A notice only when the computer had no network at all | Account and key were not read again after starting offline |

How requests failed:

- **API failures.** Every request goes through one place, `src/main/app-protocol.js`. A lost connection came back as a normal 502 answer, so the shared code took it for a server fault.
- **Timeouts.** Only agent runs had one (45 s without a line). Any other request on a dead connection could wait for minutes.
- **Streams.** Agent runs reconnect and continue from the last line. Quick Chat, Compare and tool answers cannot be continued: the backend has no way to resume them.
- **Message states.** The words that had arrived are kept.

## 2. Design

One judge, one sign, one rule.

- **Judge:** `src/main/connection.js`. A failed or silent request only starts a check of our own (HEAD `/favicon.ico`). While that fails it repeats after 1, 2, 4, 8, 15, then every 30 seconds. States: `online`, `offline` (no network), `reconnecting` (network, but no answer). It also checks when the computer wakes.
- **Sign:** `workbench/connection-status.jsx`, a small text in the window's bar and in the bar of Settings and Plans. "Offline" or "Reconnecting…" with Try now, then "Back online" for 4 seconds. Nothing while all is well.
- **Rule:** what only reads is loaded again by itself. What costs credits or changes something is never sent again without the user.

A request or answer silent for 20 seconds triggers the check. It is given up only if HeyOpen does not answer the check either, so a slow model is never cut off.

## 3. Behaviour in each area

| Area | While lost | When back |
|---|---|---|
| Quick Chat | What arrived stays, the reason, **Retry** | Retry stays; nothing is re-sent |
| Agentic Chat | "Reconnecting…" in the answer; an unsent question stays in the box | The run continues where it was; a saved chat that could not open is loaded |
| Compare | Each failed model says why | Regenerate on each failed model |
| AI Tools | The list works | |
| Tool workspaces | "You seem to be offline" or "The connection dropped"; the form is kept | Run again |
| Library, Feed, Souls, Scheduled, Meeting notes | Error with Try again | Loaded by themselves |
| Account, Billing, Usage, Credits, Privacy | Error in place, state in the sheet's bar | Loaded by themselves, unless the user is typing there |
| Plans | Prices are part of the app | Plan is read again if it had failed |
| Sidebar, History | Chats already listed stay | Refreshed |
| Sign in | "Could not reach HeyOpen. Check your connection and try again." | |
| Started offline | Chats kept on this computer open | Account, plan, models and synced chats are loaded |

## 4. Where to connect a new screen

- Lists: `usePages` already does it.
- Anything else that reads: `useOnReconnect(load)` from `src/renderer/app/connection.js`.
- A shared screen that loads once: `key={useReconnectKey(busy)}`.

## 5. Not solved here

- **Continuing a broken Quick Chat, Compare or tool answer** needs the backend to keep the answer and offer it again, as agent runs do.
- **Retry may cost credits twice** if the first answer was already counted. Avoiding that needs a request id the backend recognises.
- **A broken Quick Chat answer loses its notice** once another question is asked; its words stay. The shared chat keeps an error only for the newest answer.
- **Sending an Agentic question again** after it could not be sent shows it twice in the open chat, as on the web.
- New words (Offline, Reconnecting…, Back online, Try now, Retry) are in English only.

## 6. Tests

`tests/unit/connection.test.js` and `tests/e2e/connection.test.mjs`. The end-to-end tests cut a local backend off for real, in every area above except Account, Privacy, Plans and sign-in, which were not tested one by one in the permanent tests.
