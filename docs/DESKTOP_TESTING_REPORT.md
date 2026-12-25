# Testing report

Date: 25 December 2026. Version 0.1.0, Electron 45.8.2.
Where: Linux x64 container, as an ordinary user with the sandbox on, against `tests/mock-backend.mjs`.

**Not production-ready yet.** The app has not been run against the live backend, or on macOS or Windows. My build environment could not reach heyopen.ai.

## Results

| Suite | Result |
|---|---|
| Unit (`npm test`) | 205 of 205 passed |
| End to end (`npm run test:e2e`) | 144 of 144 passed |
| Fresh sync, build, then both suites | Passed |
| Packaged Linux app starts (`npm run test:packaged`) | Passed |
| AppImage and deb | Built from the previous version; not rebuilt since the workbench |
| macOS and Windows app folders | Assembled on Linux, unsigned, **never run** |
| `npm audit`, shipped main-process packages | 0 known vulnerabilities |
| `npm audit`, everything | 11 (5 low, 6 moderate): build tools, and KaTeX at the web app's version |

## Feature parity

*Tested* = exercised end to end with the mock. *Opens* = the screen renders without errors; its live data flow has not been run.

| Feature | State |
|---|---|
| Quick Chat: send, stream, stop, save, reload | Tested |
| Agentic Chat: run and answer | Tested |
| Agentic Chat: approvals, plans, media, files | Shared code, not run |
| Email sign-in, wrong code, sign-out, session after restart | Tested |
| Google, Apple, Discord, X sign-in | Unit-tested with a mock; not run live |
| Plan reload after checkout; checkout opens in the browser | Tested, with a mock URL |
| Compare: text, judge, pictures with a price first, a failing model, carrying on in the background, reopen, rename, delete | Tested, with a mock |
| Compare on a Free plan or signed out: says what it needs | Free tested; signed out not |
| Souls: browse, search, chat, continue, coming soon | Tested, with a mock |
| Library: filters, search, open, use in chat, download, delete | Tested, with a mock |
| Community Feed: endless scroll, full size, download, failure; signed out too | Tested, with a mock. Video playback not |
| Scheduled: list, pause, delete. Meeting notes: list. Photo styles: pick a picture, start a chat | Tested, with a mock |
| Making and editing a schedule; recording a meeting; Team chats | Not covered by an automatic test |
| Quit while an answer is being written | Tested |
| Offline and recovery | Tested |
| Panes: drag, keyboard, reset, collapse, remembered | Tested |
| Shortcuts, native menu, command palette, search in messages | Tested |
| History: rename, pin, folders, drag to folder, multi-select, delete, refused delete | Tested |
| Model list and message outline in the inspector | Tested |
| A chat in its own window, same session | Tested |
| Context menus and confirmations | Tested with a stand-in: a test cannot click a native menu |
| Settings and Plans over a chat that is answering; checkout above the plans | Tested, with a mock |
| AI Tools: kinds, search, pins, recent, a text tool run and left running, link tools | Tested, with a mock. The other tools share the same form and were not each run |
| Settings (appearance, desktop, storage, usage, memory) | Opens |
| Settings (account, billing, credits, privacy), top-up | Built; no automatic test |
| Documents, sheets, slides | Built; not opened |
| Attachments, uploads, dictation, read aloud | Not run |
| Tray, native menu, notifications, auto-update | Not checked by hand |

## Bugs found and fixed

| Bug | Fix |
|---|---|
| Guests were told their credits had run out | An unknown balance is now treated as unknown |
| A reloaded chat came up empty | A fresh load follows the address, not the saved screen |
| The raw tool catalogue would have shipped server prompts | Public catalogue generated at sync, with a test |
| A sync through a symlink copied 146 of 997 files and reported success | Real paths, and a completeness check |
| An unknown service name returned the page instead of an error | Now refused |
| A finished chat left the history list when you left the chat screen | The list is held until storage has been read again |
| The current model was not marked in the model list | Fixed, with a test |
| No video could be skipped forward or back: the app dropped the file's length | The length is passed on, with a test |
| Esc did nothing after the button just pressed was switched off | Open dialogs also get keys that nothing else has, with a test |
| Quit did nothing while an answer was being written | It asks "Leave" or "Stay", with a test |
| In a short window the longer sidebar hid the chats and the account | Everything scrolls together, with a test |
| Electron 39 had known high-severity advisories | Moved to 45.8.2 |

## Performance (Linux container, 2 cores, no GPU; first version, not measured again)

| Measure | Value |
|---|---|
| Launch to usable sidebar | 1.6 s |
| Memory after launch, all processes | About 460 MB (shared memory counted more than once) |
| Memory after a 1,500-chunk answer | About 700 MB, before cleanup |
| That answer, sent at about 1 ms per chunk | 3.5 s, no dropped text |

## Live checklist

Use a test account and Stripe **test mode**.

- [ ] Email sign-in; each of Google, Apple, Discord, X
- [ ] Is it the same account as on the website? (email, plan, credits)
- [ ] Quick Chat: answer, image, video, attachment, stop
- [ ] Agentic Chat: a run with an approval; a document, a sheet, slides
- [ ] Compare two models with a judge, then two picture models; check the credits charged
- [ ] Talk to a Soul; open it again from History
- [ ] Library: open, preview, copy, download and delete one of each kind; Community Feed: play and skip through a video, copy a picture, download
- [ ] On a Mac: pinch and two-finger pan in the viewer, full screen, picture in picture, the viewer's bar beside the window buttons
- [ ] A reminder that fires; meeting notes from a short recording
- [ ] One tool of each kind; share a chat and open the link
- [ ] Dictation and read aloud: the system asks for the microphone once
- [ ] Upgrade, cancel at Stripe, top up; the plan updates when you return
- [ ] Connect one app of each kind, including Google
- [ ] Close and reopen; restart the computer; go offline mid-answer
- [ ] On each OS: every shortcut in the shortcuts sheet, right-click menus, two windows side by side, dragging the dividers
- [ ] On each OS: menu, shortcuts, tray, notification click, second launch focuses the first window
