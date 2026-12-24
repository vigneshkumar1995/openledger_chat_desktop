# Setup guide

Needs Node 22 or later and Git. The two folders sit side by side:

```
product_projects/
  openledger_chat/           the web app: read, never changed
  openledger_chat_desktop/   this project
```

## 1. Install and build

```bash
cd openledger_chat_desktop
npm install
npm run setup          # downloads Electron, copies the shared source, builds
```

## 2. Try it with no account and no backend

```bash
npm run start:mock     # sign in with any email and the code 424242
```

## 3. Connect the live backend

```bash
npm run config:import -- ../openledger_chat/env_heyopen_dev
npm run build
npm start
```

The import copies `NEXT_PUBLIC_*` values only, which the website already sends to every browser. 

Every address must belong to the **same** environment, or sign-in fails: the web app only accepts tokens from its own account API. On 24 December 2026, `env_heyopen_dev` was a matching set (heyopen.dev). `.env.production` was not: it names the live site but uses dev servers and a Clerk test key (`pk_test_…`). A production build needs the live addresses and the `pk_live_…` key.

Open `.env` afterwards and check:

| Key | Value |
|---|---|
| `HEYOPEN_WEB_ORIGIN` | The deployed site. For a local web app, `http://localhost:3008` in `.env.local` |
| `HEYOPEN_MEDIA_HOSTS` | Storage hosts for uploads, e.g. `*.r2.cloudflarestorage.com,cdn.example.com` |
| Feature flags | The same as the website's |

## 4. Allow desktop sign-in in Clerk

In the Clerk dashboard, for the same instance the website uses:

1. Turn on the **Native API** (Native applications).
2. Add `heyopen://sso-callback` to the allowed **mobile SSO redirect** URLs.

Without step 1 no sign-in works. Without step 2, email codes work but Google, Apple, Discord and X do not.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Development build, then opens the app with developer tools available |
| `npm test` | Unit tests |
| `npm run test:e2e` | End-to-end tests on the built app |
| `npm run test:all` | Unit tests, build, end-to-end |
| `npm run shared:check` | What changed in the web app since the last sync |
| `npm run shared:sync` | Takes those changes |
| `npm run package` then `npm run test:packaged` | Packaged app for this computer, and a start check |

## Updating from the web app

1. `npm run shared:check`, then `npm run shared:sync`.
2. If the build reports an import that isn't found, a shared file uses something new: add a replacement in `scripts/shared-resolver.mjs`, or an override.
3. Compare each file in `src/renderer/overrides` with its web version if that version changed.
4. `npm run test:all`.

## Problems

| You see | Do |
|---|---|
| "shared/web is empty" | `npm run shared:sync` |
| "Web app not found" | `npm run shared:sync -- --web <path>` |
| "Sign-in isn't configured in this build" | Step 3: the publishable key is missing |
| "Could not reach HeyOpen" | Check `HEYOPEN_WEB_ORIGIN` and the network |
| Browser sign-in never returns (development, macOS) | macOS links `heyopen://` to packaged apps. Test it with `npm run package` |

The log is `main.log`: `~/Library/Logs/HeyOpen` (macOS), `%APPDATA%\HeyOpen\logs` (Windows), `~/.config/HeyOpen/logs` (Linux).
