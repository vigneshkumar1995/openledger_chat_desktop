# HeyOpen Desktop

HeyOpen for macOS, Windows and Linux. A standalone Electron app that uses the existing HeyOpen backend: chat, agentic chat, tools, history, subscriptions and settings, in resizable panes you can drive from the keyboard. Press Cmd or Ctrl + `/` in the app for every shortcut.

```bash
npm install
npm run setup        # needs ../openledger_chat beside this folder the first time
npm run start:mock   # try it with no account: any email, code 424242
npm run test:all
```

| Document | For |
|---|---|
| [Setup](docs/DESKTOP_SETUP_GUIDE.md) | Running it, and connecting the live backend |
| [Progress](docs/DESKTOP_DEVELOPMENT_PROGRESS.md) | What is done, what is open, the next step |
| [Architecture](docs/DESKTOP_ARCHITECTURE.md) | How it works, and why Electron |
| [Scope](docs/DESKTOP_APPLICATION_SCOPE.md) | What is in the app and what is not |
| [Roadmap](docs/DESKTOP_DEVELOPMENT_ROADMAP.md) | Phases, dependencies, risks |
| [Testing](docs/DESKTOP_TESTING_REPORT.md) | Results and the live checklist |
| [Release](docs/DESKTOP_RELEASE_GUIDE.md) | Building and signing on each system |

Never edit `shared/web`: it is copied from the web app. Use `src/renderer/overrides`.
