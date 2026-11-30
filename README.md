# 摘页

摘页是 Chrome 和 Edge 的网页引用工具。在技术文档里选中一段原文，直接在选区旁保存。回看时可以按原文、笔记或标签搜索，打开出处复核，再把引用复制到需求说明、上线检查单或技术报告里。

- [网页试用](https://fate788.github.io/personal-blog/demos/clippings/index.html)
- [作品页和扩展下载](https://fate788.github.io/personal-blog/projects/clippings/index.html)

## 安装到 Chrome 或 Edge

1. 下载作品页的扩展 ZIP，并解压到固定目录。
2. 打开 `chrome://extensions` 或 `edge://extensions`，开启开发人员模式。
3. 点「加载已解压的扩展程序」，选择含 `manifest.json` 的 `extension` 文件夹。
4. 在普通网页打开浏览器工具栏里的摘页，点「在网页内摘录」。选中一段原文，在选区旁点「保存引用」。继续选中其他段落可以连续保存。
5. 打开引用库，给记录补充笔记和标签。用「复制引用」获取带出处的单条 Markdown，或按搜索结果批量导出。

已安装旧版时，在同一已解压目录内替换扩展文件，再到扩展管理页点重新加载，可以继续使用该扩展里的原有记录。

## 一次发布验收怎么用

从上线指引保存切流前的验收规则，在引用里补上「加入发布前检查项」和「发布验收」标签。做发布评审时，用「尝试定位原文」回到规则的位置，再把原文、来源和笔记复制到检查单中。此操作依赖浏览器的文字片段链接能力和原文内容。始终可以通过记录上的原始链接打开来源页。

## 数据与权限

网页内摘录由用户在扩展弹窗中为当前页面开启，点击网页上的「关闭」或导航到其他页面即可退出。右键菜单、键盘快捷键和弹窗里的保存入口也可以单次保存。扩展在当前浏览器本地保存原文、链接、笔记和标签。普通 HTTP 与 HTTPS 网页可以使用。浏览器内部页和编辑框里的选区不在摘录范围内。重复保存同一链接上的同一句原文会复用记录。

## 开发

在 Chromium 系浏览器加载仓库的 `extension` 目录。Node.js 22 下运行 `npm test` 执行模型和扩展回归。运行 `npm run build:preview` 生成独立网页试用页，双击 `dist/index.html` 打开。

[Chrome activeTab 权限说明](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) · [Edge 本地安装说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)
