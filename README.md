# 摘页

读文章时，把选中的段落、网页标题和原始链接一起存起来。以后可以按原文、笔记或标签找回，再把资料导出成 Markdown。摘录保存在当前浏览器，适合读论文、查文档、收集课程资料。

- [网页试用](https://fate788.github.io/personal-blog/demos/clippings/index.html)
- [作品页和扩展下载](https://fate788.github.io/personal-blog/projects/clippings/index.html)

## 安装到 Chrome 或 Edge

1. 下载作品页的扩展 ZIP，并解压到固定目录。
2. 打开 `chrome://extensions` 或 `edge://extensions`，开启开发人员模式。
3. 点「加载已解压的扩展程序」，选择含 `manifest.json` 的 `extension` 文件夹。
4. 在普通网页选中文字，右键选择「保存选中文字到摘页」。也可打开工具栏里的摘页，查看当前页面并手动保存。
5. 打开摘录库，给摘录补写笔记和标签，按关键词检索，再导出 Markdown。

## 数据与权限

每次摘录由右键菜单、键盘命令或扩展按钮触发。扩展按需在当前网页读取页面信息和选区，使用浏览器本地存储。没有账号、同步服务器或网页数据上传。普通 HTTP 与 HTTPS 网页可以使用，浏览器内部页和编辑框里的选区不在摘录范围内。重复保存同链接同选区会复用原记录。建议卸载扩展前导出。

## 开发

在 Chromium 系浏览器加载仓库的 `extension` 目录。Node.js 22 下运行 `npm test` 执行模型和扩展回归。运行 `npm run build:preview` 生成独立网页试用页，双击 `dist/index.html` 打开。

[Chrome activeTab 权限说明](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Edge 本地安装说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)
