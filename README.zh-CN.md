# MarkSweep

> Garbage collection for your X bookmarks.（给你的 X 书签做一次垃圾回收）

[English](README.md) · [![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest)

Chrome MV3 扩展，用 Tinder 卡片整理 X 书签：全量同步到本地，滑动卡片决定已读 / 删除 / 跳过，最后限流清空垃圾箱。**本地优先、零 API 费用**——复用浏览器登录态，数据不出本机。

## 功能

- **深度同步**：沿分页游标重放 Bookmarks GraphQL 请求，直至抓完全部书签。自适应限速；重复同步不覆盖本地分拣状态。
- **Tinder 分拣**：四向拖拽或快捷键——**删除 ↑/D · 已读 ↓/K · 下一张 →/J · 撤销 ←/Z**。撤销历史跨刷新保留。
- **原生渲染**：引用推文、链接预览、X Articles 均由本地数据渲染，无远程 embed。
- **三态管理**：未处理 / 已读 / 垃圾箱；已读可导出 JSON。
- **安全清空垃圾箱**：二次确认，串行请求 + 自适应间隔（0.4–0.9s，接近限流时放慢），每 40 条冷却，支持暂停/继续与断点续传。已删除项重新同步不会复活。

## 安装

1. 从[最新 Release](https://github.com/realwya/marksweep/releases/latest) 下载 `marksweep-<版本号>-chrome.zip` 并解压
2. 打开 `chrome://extensions`，开启**开发者模式**
3. **加载已解压的扩展程序** → 选择解压后的文件夹
4. 登录 x.com → 扩展图标 → **同步** → 打开分拣工作台

尚未上架商店：Chrome 启动时的"开发者模式扩展"提示忽略即可。更新时用新版 zip 覆盖文件夹内容，再刷新扩展。

## 开发

```bash
npm install
npm run dev      # HMR 开发模式
npm run build    # 产物 .output/chrome-mv3（按上述步骤加载）
npm run zip      # 发布 zip
npx tsc --noEmit # 类型检查（build 不做）
```

技术栈：[WXT](https://wxt.dev) + React 19 + Tailwind CSS v4 + Dexie（IndexedDB）。推 `v*` tag 由 GitHub Actions 自动构建发版。

## 架构

- MAIN world 拦截器捕获 Bookmarks GraphQL 模板；隔离 world 的 bridge 中转到 background。
- 数据存于扩展私有 IndexedDB；content script 不直接访问数据库。
- 取消收藏队列运行在分拣页——MV3 service worker 长 sleep 期间会被杀死。
- `DeleteBookmark` queryId 从 x.com 的 JS bundle 动态发现。

## 注意

- 同步时保持 X 标签页在前台，后台定时器会被节流。
- X 书签页已改为 `/i/history`，重定向已兼容。
- 清空垃圾箱前保持登录；触发 429 后等 10–15 分钟。

## 免责声明

与 X Corp. 无关。通过你自己的浏览器会话操作你自己的账号，风险自负。

## 许可证

[MIT](LICENSE)