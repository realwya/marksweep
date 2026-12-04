# MarkSweep

> Garbage collection for your X bookmarks.

[中文文档](README.zh-CN.md) · [![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest)

A Chrome MV3 extension that triages your X bookmarks Tinder-style: sync everything locally, swipe cards to read / trash / skip, then empty the trash with rate-limited unbookmarking. **Local-first, zero API cost** — reuses your browser session; no data leaves your device.

## Features

- **Deep sync** — replays the Bookmarks GraphQL request along pagination cursors until all bookmarks are fetched. Adaptive pacing; re-sync never overwrites local triage state.
- **Tinder triage** — swipe in four directions or use keys: **Trash ↑/D · Read ↓/K · Next →/J · Undo ←/Z**. Undo history persists across refreshes.
- **Native rendering** — quoted tweets, link previews and X Articles render from stored data; no remote embeds.
- **Three states** — unprocessed / read / trash; read items export to JSON.
- **Safe trash emptying** — double confirmation, serial requests with adaptive jitter (0.4–0.9s, slower near rate limits), cooldown every 40 items, pause/resume with checkpointed progress. Deleted items stay deleted across re-syncs.

## Install

1. Download and unzip `marksweep-<version>-chrome.zip` from the [latest release](https://github.com/realwya/marksweep/releases/latest)
2. Open `chrome://extensions` and enable **Developer mode**
3. **Load unpacked** → select the unzipped folder
4. Log in to x.com → extension icon → **Sync** → open the workbench

Not on the Web Store yet: dismiss Chrome's "developer mode extensions" notice on startup. To update, replace the folder contents with the new zip and reload the extension.

## Development

```bash
npm install
npm run dev      # HMR dev mode
npm run build    # → .output/chrome-mv3 (load as unpacked)
npm run zip      # release zip
npx tsc --noEmit # typecheck (build skips it)
```

Stack: [WXT](https://wxt.dev) + React 19 + Tailwind CSS v4 + Dexie (IndexedDB). Releases are built automatically by GitHub Actions on `v*` tags.

## Architecture

- A MAIN-world interceptor captures the Bookmarks GraphQL template; an isolated-world bridge relays it to the background.
- Data lives in the extension's private IndexedDB; content scripts never touch it directly.
- The unbookmark queue runs in the triage page — MV3 service workers die during long sleeps.
- The `DeleteBookmark` queryId is discovered dynamically from x.com's JS bundles.

## Notes

- Keep the X tab foregrounded while syncing; background timers get throttled.
- X's bookmarks page is now `/i/history`; the redirect is handled.
- Stay logged in before emptying the trash; after a 429, wait 10–15 minutes.

## Disclaimer

Not affiliated with X Corp. Automates actions on your own account via your own browser session — use at your own risk.

## License

[MIT](LICENSE)