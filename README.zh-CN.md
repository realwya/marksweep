# MarkSweep

> 给你的 X 书签做一次垃圾回收。

[English](README.md) · [![Latest release](https://img.shields.io/github/v/release/realwya/marksweep?label=download)](https://github.com/realwya/marksweep/releases/latest) · [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

一款用 Tinder 卡片整理 X 书签的 Chrome 扩展：将书签全量同步到本地，滑动卡片归类为**已读**或**垃圾箱**，最后限流批量取消收藏。

**本地优先、零 API 费用**——直接复用浏览器登录态，所有数据不出本机。

<img width="5760" height="3240" alt="MarkSweep min" src="https://github.com/user-attachments/assets/007a898b-69cc-43e0-831e-c8e658b16321" />


## 核心功能

- **全量本地同步**：将全部 X 书签同步到本地存储；后续支持增量同步，绝不覆盖本地分拣进度。
- **Tinder 式分拣**：支持四向拖拽或快捷键快速归类，撤销历史跨页面刷新保留。
- **原生离线渲染**：引用推文、链接预览和 X Articles 均基于本地数据直接渲染，不加载缓慢的远程 embed。
- **安全批量清理**：清空垃圾箱前二次确认，内置自适应限速、自动冷却与随时暂停/继续；已删除项在重新同步后不会复活。
- **JSON 导出**：随时导出**已读**列表，方便备份或迁移。

## 快捷键与手势

| 操作 | 拖拽方向 | 快捷键 |
| :--- | :---: | :---: |
| **丢进垃圾箱** | <kbd>↑</kbd> | <kbd>D</kbd> |
| **标记已读** | <kbd>↓</kbd> | <kbd>K</kbd> |
| **跳过 / 下一张** | <kbd>→</kbd> | <kbd>J</kbd> |
| **撤销** | <kbd>←</kbd> | <kbd>Z</kbd> |

## 安装使用

1. 前往 [最新 Release](https://github.com/realwya/marksweep/releases/latest) 下载 `marksweep-<版本号>-chrome.zip` 并解压。
2. 打开 `chrome://extensions`，开启右上角**开发者模式**。
3. 点击**加载已解压的扩展程序**，选择解压后的文件夹。
4. 登录 `x.com`，点击扩展图标 → **同步**，完成后即可打开分拣工作台。

> **提示**：暂未上架 Chrome 应用商店，启动浏览器时忽略"开发者模式扩展"提示即可。更新时用新版 zip 覆盖原文件夹内容，再在扩展页点击刷新。

## 使用注意

- 同步期间请保持 X 标签页处于前台，避免浏览器对后台标签页节流。
- 清空垃圾箱时请保持 X 登录状态；如遇 `429` 限流提示，等待 10–15 分钟后继续即可。

## 本地开发

基于 [WXT](https://wxt.dev)、React 19、Tailwind CSS v4 与 Dexie（IndexedDB）构建。

```bash
npm install
npm run dev      # HMR 开发模式
npm run build    # 构建产物至 .output/chrome-mv3
npm run zip      # 打包发布 zip
npx tsc --noEmit # 类型检查（build 不含此步骤）
```

<details>
<summary>架构说明</summary>

- **拦截与同步**：`MAIN` world 拦截器捕获 Bookmarks GraphQL 请求模板并沿分页游标重放；隔离 world 的 bridge 负责将数据中转至 background。
- **本地存储**：书签与撤销记录存于扩展私有 IndexedDB，content script 不直接接触数据库。
- **清理队列**：由于 MV3 service worker 在长时间休眠时会被销毁，取消收藏队列运行在分拣页内；`DeleteBookmark` queryId 从 x.com 的 JS bundle 动态获取，请求采用自适应间隔（0.4–0.9s）与每 40 条自动冷却。
- **自动发版**：推送 `v*` tag 后，GitHub Actions 自动构建并发布 Release。

</details>

## 免责声明与许可证

本项目与 X Corp. 无关，仅通过你自己的浏览器会话操作你自己的账号，请自行承担使用风险。

基于 [MIT 许可证](LICENSE) 开源。
