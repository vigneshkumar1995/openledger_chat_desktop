# Desktop design system

Every screen that is not a chat is built from the parts in `src/renderer/kit`. A new page that uses them gets the layout, keyboard, menus, details panel, viewer and small-window behaviour without styles of its own.

```
┌ window bar   title            search · view · buttons · details ┬───────────┐
├ scope bar    tabs             filters                           │ details   │
│ body         grid, cards, columns, table or anything else       │ of the    │
│                                                                 │ selected  │
├ status bar   what is shown or selected      actions · tile size │ item      │
└─────────────────────────────────────────────────────────────────┴───────────┘
```

## Parts

| Part | File | What it gives |
|---|---|---|
| `PageFrame` | `kit/page.jsx` | The five areas above. Only `title` and the body are required |
| `Table`, `Choice`, `ViewSwitch`, `SizeSlider`, `MoreItems`, `PageState` | `kit/page.jsx` | Sortable table that drops columns when narrow, native filter list, grid or list, loading more, empty and error states |
| `Details`, `Section`, `Facts`, `DetailsEmpty` | `kit/page.jsx` | The panel on the right |
| `useCollection` | `kit/use-collection.js` | Click, Shift and Ctrl/⌘ selection, arrows in lists, grids and uneven columns, Space, Enter, Delete, copy, select all, right click |
| Actions | `kit/actions.jsx` | One list per page makes the native menu, the details buttons and the status bar icons |
| `usePages` | `kit/use-pages.js` | Paged loading: no double requests, no repeats, late answers dropped, retry |
| `usePref` | `kit/use-pref.js` | Remembers grid or list, and tile size |
| `Viewer` | `kit/viewer.jsx` | Pictures, video, audio and files over the window |
| `VideoPlayer` | `kit/player.jsx` | Replaces every `<video controls>` |
| `Thumb`, `Paper`, `VideoStill` | `kit/media-tile.jsx` | What a file looks like |
| `useDialogFocus`, `keepTabInside` | `kit/dialog-focus.js` | Focus for anything that opens over the window |
| Styles | `styles/kit.css` | All of the above |

## A new page

1. Write `screens/pages/<name>.jsx` around `PageFrame`. For a list: `usePages` for data, `useCollection` for selection, and one `actionsFor(items)` function.
2. Add its route in `app/routes.js`, its area in `workbench/views.js` (and in `WITH_DETAILS` if it has a details panel), its name in `workbench.jsx`, and its command in `src/common/commands.js`.
3. Add it to the test "every page fits the smallest window".

A web page that uses the shared `V2Page` shell needs none of this: our override of that shell puts it in `PageFrame`.

## Rules

| Rule | Why |
|---|---|
| The title and main buttons are in the window bar, never in the page | One place to look; the content gets the height |
| Content uses the full width | A centred column is for reading, not for lists |
| Click selects, double-click or Enter opens, Space previews | As in Finder and Explorer |
| Context menus and "are you sure?" are the operating system's | `window.heyopen.menu` and `.confirm`. The shared `ConfirmDialog` is overridden to do the same |
| A short task hangs from its button (Share); a form is a dialog; anything longer is a page or the details panel | Keeps the chat in view |
| Feedback is one line at the bottom (`showNotice`), with one action at most | |
| A picture or video opens in `Viewer`, always on dark | Colours read true |
| Don't show what the backend doesn't have | The feed has no names, likes or comments, so the page has none |

## Keys

| Where | Keys |
|---|---|
| Lists | Arrows, Shift+arrows, Space preview, Enter open, ⌘/Ctrl+A, ⌘/Ctrl+C copy picture, Delete, Shift+F10 menu |
| Page | ⌘/Ctrl+F search, ⌘/Ctrl+J details, F6 next pane |
| Viewer | ← →, + −, 0 fit, 1 actual size, R turn, F full screen, ⌘/Ctrl+C, Esc or Space close. The wheel zooms on Windows and Linux; on a Mac a pinch zooms and two fingers move the picture |
| Player | Space or K, J L 10 s, ← → 5 s (outside the viewer), ↑ ↓ volume, M, R repeat, F |

## Changes to shared files

`shared/web` is never edited. When a shared file has no seam to override, the build changes one tag (`SHARED_EDITS` in `scripts/renderer-env.mjs`): the chat's own bar moves to the window bar, and `<video controls>` becomes the desktop player. If the web app changes such a line, the build and a unit test fail with the file's name.
