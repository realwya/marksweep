# MarkSweep

> Garbage collection for your X bookmarks.

[中文文档](README.zh-CN.md) · [![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest) · [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A Chrome extension for triaging X bookmarks Tinder-style: sync everything locally, swipe cards into **Read** or **Trash**, then safely bulk-unbookmark your trash.

**Local-first, zero API cost** — reuses your existing browser session; no data ever leaves your device.

<img width="5760" height="3240" alt="MarkSweep min" src="https://github.com/user-attachments/assets/563820b2-8d67-4006-b1e3-0c6e6a4df705" />


## Features

- **Full local sync** — pulls your entire X bookmark history into local storage. Re-syncing is incremental and never overwrites your triage progress.
- **Tinder-style triage** — swipe cards or use keyboard shortcuts with persistent undo across page refreshes.
- **Native rendering** — quoted tweets, link previews, and X Articles render directly from local data with no slow remote embeds.
- **Safe bulk unbookmark** — double confirmation, rate-limited requests with automatic cooldowns, and pause/resume anytime. Deleted items stay deleted across re-syncs.
- **JSON export** — export your **Read** bookmarks anytime.

## Controls

| Action | Swipe | Shortcut |
| :--- | :---: | :---: |
| **Trash** | <kbd>↑</kbd> | <kbd>D</kbd> |
| **Read** | <kbd>↓</kbd> | <kbd>K</kbd> |
| **Skip / Next** | <kbd>→</kbd> | <kbd>J</kbd> |
| **Undo** | <kbd>←</kbd> | <kbd>Z</kbd> |

## Install

1. Download and unzip `marksweep-<version>-chrome.zip` from the [latest release](https://github.com/realwya/marksweep/releases/latest).
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.
4. Sign in to `x.com`, click the MarkSweep icon → **Sync**, then open the workbench.

> **Note:** Not on the Chrome Web Store yet—simply dismiss Chrome's developer-mode notice on startup. To update, replace the folder contents with the new zip and reload the extension.

## Tips

- Keep the X tab in the foreground while syncing so Chrome doesn't throttle background timers.
- Stay signed in to X while emptying the trash. If you hit a `429` rate limit, wait 10–15 minutes before resuming.

## Development

Built with [WXT](https://wxt.dev), React 19, Tailwind CSS v4, and Dexie (IndexedDB).

```bash
npm install
npm run dev      # HMR dev mode
npm run build    # Build unpacked extension to .output/chrome-mv3
npm run zip      # Package release zip
npx tsc --noEmit # Typecheck (not run during build)
```

<details>
<summary>Architecture notes</summary>

- **Capture & relay:** A `MAIN`-world interceptor captures the Bookmarks GraphQL request template and replays pagination cursors; an isolated-world bridge relays batches to the background worker.
- **Storage:** All bookmarks and undo history live in the extension's private IndexedDB; content scripts never access it directly.
- **Deletion queue:** Runs in the triage page (since MV3 service workers terminate during long sleeps) using a dynamically discovered `DeleteBookmark` queryId, adaptive jitter (0.4–0.9s), and cooldowns every 40 items.
- **Releases:** Pushing a `v*` tag triggers GitHub Actions to build and publish the release zip automatically.

</details>

## Disclaimer & License

Not affiliated with X Corp. MarkSweep automates actions on your own account through your own browser session—use at your own risk.

Released under the [MIT License](LICENSE).
