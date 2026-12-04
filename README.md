# MarkSweep

> Garbage collection for your X bookmarks.

[中文文档](README.zh-CN.md)

[![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest)

MarkSweep is a Chrome extension (Manifest V3) that helps you triage your X (Twitter) bookmarks Tinder-style: sync them all locally, swipe through cards to keep / read / trash, then empty the trash with rate-limited unbookmarking. **Local-first, zero API cost** — it reuses your browser's logged-in session and never uploads your data anywhere.

## Features

- **Deep sync** — intercepts the first Bookmarks GraphQL request and replays it along pagination cursors until every bookmark is fetched. No manual scrolling; adaptive pacing respects X rate limits. Incremental: re-syncing never overwrites your local triage state.
- **Tinder-style triage** — a full-screen workbench with swipeable cards and four actions: previous (←/Z), trash (↓/D), mark read (↑/K), next (→/J). Drag left/right, with a persistent Undo stack so nothing is lost by accident.
- **Native card rendering** — quoted tweets, link previews (title / summary / thumbnail / domain) and X Articles render from stored data, no remote embeds.
- **Three states** — unprocessed / read / trash. Read items can be exported as JSON or restored.
- **Safe trash emptying** — after a double confirmation, unbookmarks run serially with adaptive jitter (0.4–0.9s, slowing to 1.5–3.0s near rate limits), a cooldown every 40 items, instant pause/resume, and checkpointed progress. Deleted items become tombstones so re-sync can't resurrect them.

## Install

No Node.js needed — grab the prebuilt zip:

1. Download `marksweep-<version>-chrome.zip` from the [latest release](https://github.com/realwya/marksweep/releases/latest) and **unzip it**
2. Open `chrome://extensions` in Chrome (or any Chromium browser) and enable **Developer mode** (top right)
3. Click **Load unpacked** and select the **unzipped folder** (the one containing `manifest.json`)
4. Log in to x.com → click the extension icon → **Sync bookmarks** → open the triage workbench when done

> Since the extension isn't on the Chrome Web Store yet, Chrome may show a "Disable developer mode extensions" notice on startup — just dismiss it and keep the extension enabled. To update, download the newer zip, replace the folder contents, and hit the reload button on `chrome://extensions`.

## Development

```bash
npm install
npm run dev      # WXT dev mode with HMR
npm run build    # production build → .output/chrome-mv3
npm run zip      # release zip
npx tsc --noEmit # typecheck (the build does not typecheck)
```

To run your own build, load `.output/chrome-mv3` as an unpacked extension (same steps as above).

Stack: [WXT](https://wxt.dev) + React 19 + Tailwind CSS v4 + Dexie (IndexedDB).

## Architecture (brief)

- Two-layer content scripts: a MAIN-world interceptor hooks the page's fetch/XHR to capture the Bookmarks GraphQL template; an isolated-world bridge relays data to the background via `postMessage`.
- All data lives in the extension's private IndexedDB (background service worker + triage page). Content scripts never touch the database directly.
- The unbookmark queue runs in the triage page (not the MV3 service worker, which dies during long sleeps) with an `AbortController` for instant pause.
- The `DeleteBookmark` GraphQL queryId is discovered dynamically from x.com's JS bundles — nothing is hardcoded.

## Notes

- Keep the X tab in the foreground while syncing; background tabs get their timers throttled.
- X renamed the bookmarks page to History (`/i/history`); MarkSweep handles the redirect.
- Make sure you're logged in to x.com before emptying the trash. If you hit a 429, wait 10–15 minutes before resuming.
- All data stays in the extension's private IndexedDB. Nothing is sent to any server other than X itself.

## Disclaimer

This project is not affiliated with X Corp. It automates actions on your own account through your own browser session; use it responsibly and at your own risk.

## License

[MIT](LICENSE)