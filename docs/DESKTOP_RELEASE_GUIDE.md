# Release guide

Build each system's installer **on that system**. Results go to `release/`.

## Every release

1. `npm run shared:check`; sync if needed.
2. Raise `version` in `package.json`.
3. `npm run test:all`.
4. Build, sign and test on each system (below).
5. Work through the live checklist in `DESKTOP_TESTING_REPORT.md`.

`dist:*` stops if the Studio address, account API or Clerk key is missing from `.env`.

## macOS

Needs a Mac, Xcode command line tools and, to distribute, an Apple Developer account.

```bash
export CSC_NAME="Your Company (TEAMID)"      # Developer ID Application certificate in your keychain
export APPLE_ID=… APPLE_APP_SPECIFIC_PASSWORD=… APPLE_TEAM_ID=…
npm run dist:mac                             # dmg and zip, Apple silicon and Intel
```

Without `APPLE_TEAM_ID` the build is not notarized, and other Macs will refuse to open it.

Test: `npm run package && npm run test:packaged`, then:
- `codesign --verify --deep --strict release/mac-arm64/HeyOpen.app` and `spctl -a -vv release/mac-arm64/HeyOpen.app`
- Install from the dmg on a Mac that has never run it. Check the microphone prompt, browser sign-in returning to the app, the menu bar icon, and Cmd+Q.

## Windows

Needs Windows 10 or later. Run in PowerShell.

```powershell
$env:CSC_LINK="C:\certs\heyopen.pfx"; $env:CSC_KEY_PASSWORD="…"
npm run dist:win                             # setup .exe, x64 and arm64
```

Without a certificate, SmartScreen warns every user.

Test: `npm run package; npm run test:packaged`, then install on a clean machine or VM. Check browser sign-in, the tray icon, Start menu entry, uninstall, and 125% and 150% display scaling.

## Linux

```bash
npm run dist:linux                           # AppImage and deb, x64
```

Test: `npm run package && npm run test:packaged`, then:
- `sudo apt install ./release/heyopen-desktop_<version>_amd64.deb`, start it, sign in through the browser, then `sudo apt remove heyopen-desktop`.
- Run the AppImage on Ubuntu LTS and Fedora, on Wayland and X11. Some systems need `libfuse2`.
- "Open at login" has no effect on Linux.
- Cookies are encrypted with the desktop keyring. With no keyring, protection is weaker.

End-to-end tests on a server without a display: `xvfb-run -a npm run test:e2e`. Do not run them as root; the sandbox refuses.

## Auto-update

1. Set `HEYOPEN_UPDATE_URL` in `.env` (for the app) and in the shell (for the build) to an https folder you control.
2. Upload the installers with the generated `latest*.yml` files. On macOS include the zip.
3. Install the previous version and confirm that it updates.

macOS updates work only when both versions are signed by the same team. Leave the address empty to turn updates off.

## Secrets

Certificates and passwords come from the shell or CI only. Never put them in `.env`: that file is compiled into the app.
