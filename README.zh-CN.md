# MarkSweep

> Garbage collection for your X bookmarks.（给你的 X 书签做一次垃圾回收）

[English](README.md)

[![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest)

MarkSweep 是一个 Chrome MV3 扩展，用 Tinder 卡片的方式整理你的 X（Twitter）书签：全量同步到本地，逐张滑动卡片决定保留 / 已读 / 删除，最后限流清空垃圾箱。**本地优先、零 API 费用**——复用浏览器登录态，数据不上传任何服务器。

## 功能

- **深度同步**：拦截首个 Bookmarks GraphQL 请求作为模板，沿分页游标自动重放翻页直至抓完全部书签，无需手动滚动；自适应限速，尊重 X 的 rate limit。增量入库：重复同步不会覆盖本地分拣状态。
- **Tinder 式分拣**：独立全屏工作台，卡片可左右拖拽，四向操作——上一张（←/Z）、删除（↓/D）、已读（↑/K）、下一张（→/J）。持久化 Undo 栈，跨刷新防误删。
- **原生卡片渲染**：引用推文、链接预览（标题/摘要/缩略图/域名）与 X Articles 全部由本地数据渲染，不使用远程 embed。
- **三态管理**：未处理 / 已读 / 垃圾箱；已读支持导出 JSON 与还原。
- **安全清空垃圾箱**：二次确认后串行执行取消收藏，自适应间隔 0.4–0.9s（接近限流时放慢到 1.5–3.0s），每 40 条冷却一次，支持即时暂停/继续与断点续传。已删除项写入 tombstone，重新同步不会"复活"。

## 安装

无需 Node.js，直接下载预构建包：

1. 从 [最新 Release](https://github.com/realwya/marksweep/releases/latest) 下载 `marksweep-<版本号>-chrome.zip` 并**解压**
2. Chrome（或任意 Chromium 浏览器）打开 `chrome://extensions`，开启右上角"开发者模式"
3. 点击"加载已解压的扩展程序"，选择**解压后的文件夹**（包含 `manifest.json` 的那一层）
4. 登录 x.com → 点击扩展图标 → "同步 X 书签" → 完成后"打开分拣工作台"

> 扩展尚未上架 Chrome 商店，Chrome 启动时可能弹出"停用开发者模式扩展程序"提示，忽略并保留即可。更新时下载新版 zip 覆盖文件夹内容，再到 `chrome://extensions` 点击刷新按钮。

## 开发

```bash
npm install
npm run dev      # WXT 开发模式（HMR）
npm run build    # 产物在 .output/chrome-mv3
npm run zip      # 发布 zip
npx tsc --noEmit # 类型检查（build 不做类型检查）
```

如需运行自己构建的版本，按上面相同步骤加载 `.output/chrome-mv3` 目录即可。

技术栈：[WXT](https://wxt.dev) + React 19 + Tailwind CSS v4 + Dexie（IndexedDB）。

## 架构简述

- 双层 content script：MAIN world 拦截器 hook 页面 fetch/XHR 捕获 Bookmarks GraphQL 模板；隔离 world 的 bridge 通过 `postMessage` 中转到 background。
- 数据全部保存在扩展私有 IndexedDB（background service worker + 分拣页共享）；content script 不直接访问数据库。
- 取消收藏队列运行在分拣页而非 MV3 service worker（长 sleep 期间 SW 会被杀死），用 `AbortController` 实现即时暂停。
- `DeleteBookmark` 的 GraphQL queryId 从 x.com 的 JS bundle 动态发现，不硬编码。

## 注意

- 同步时建议保持 X 标签页在前台（后台标签页的定时器会被浏览器节流，抓取变慢）。
- X 已将书签页改名为 History（`/i/history`），扩展已兼容该重定向。
- 清空垃圾箱前请确保 x.com 处于登录状态；触发 429 时请等待 10–15 分钟再继续。
- 数据全部保存在扩展私有 IndexedDB，除 X 本身外不与任何服务器通信。

## 免责声明

本项目与 X Corp. 无关。它通过你自己的浏览器会话在你自己的账号上执行操作，请合理使用，风险自负。

## 许可证

[MIT](LICENSE)