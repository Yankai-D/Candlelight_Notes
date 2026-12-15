# 烛光笔记 Candlelight Notes 0.1.47

本次 Windows x64 预发布汇集了自 0.1.42 以来的更新。已有用户可先备份学习空间，退出应用后运行安装包。安装包未签名，请在下载后核对随附的 SHA-256 校验值。

This Windows x64 prerelease includes changes since 0.1.42. If you are upgrading, back up your workspace and close the app before running the installer. The installer is unsigned. Verify the download against the included SHA-256 checksum.

## 知识体系与导出 / Knowledge systems and export

在「学习树 → 知识体系」中，可以先读全局脉络，再逐层展开问题。选中段落或放置光标即可编辑、提问或插入小纸条。导出时按阅读顺序展开为长 PDF，保留已保存的修改、公式、小纸条和配图。

Open Knowledge Systems under Learning Tree to read the overview and explore individual questions. Edit a passage, ask a question, or add an inline note from the selection or cursor. Long PDF export expands the system in reading order and includes saved edits, equations, annotations, and figures.

## 原文对照与保存 / Source inspection and saving

「回到原文」支持 50% 到 300% 缩放。可以使用加减按钮或 Ctrl 加滚轮，点击百分比复位。放大后可拖动查看细节。适应学习和知识体系可引用能可靠定位的 PDF 原图，扫描件和缺少可识别图注的页面可能没有配图。

Zoom from 50% to 300% in the source viewer using the buttons or Ctrl and the mouse wheel. Click the percentage to reset, or drag to inspect a magnified page. Adaptive notes and knowledge systems can include figures located in source PDFs. Scans and pages without recognizable captions may lack figures.

阅读位置与正文修改分开保存，单纯翻页不再触发整篇笔记重存。保存遇到冲突或中断时，可以找回草稿并处理冲突。

Reading position is tracked separately from edits, so navigating pages no longer resaves the entire note. Draft recovery and conflict handling help preserve edits when saving is interrupted.

## 资料库与桌面版 / Library and desktop app

资料库支持批量移除记录或移入回收站。Windows 桌面版通过本机管道访问本地服务，改善离线启动，并修复安装器误判应用仍在运行的问题。

The library can remove multiple records or move them to the trash. The Windows app uses a local pipe for desktop communication, improving offline startup. The installer also handles stale process records more reliably.

公开版只附带三份注明来源的 OpenIntro 描述性统计示例。使用 AI 功能请在设置中配置自己的模型连接。

The public app includes three attributed OpenIntro descriptive statistics samples. Configure your own model connection in Settings to use AI features.

发布包不含个人资料、画像、笔记、API Key、.env、私人运行记录或缓存。仅包含三份附署名许可的 OpenIntro 描述性统计选编，以及原创或注明来源的开发夹具。公开历史 JSON 中的 selfUse 记录被移除，历史模型试验保留事实与局限，不改写成新版本的成功证据。详见 [致谢与材料许可](ACKNOWLEDGEMENTS.md)。

The distribution excludes personal materials, profiles, notes, API keys, .env, private runtime records and caches. It includes three attributed OpenIntro descriptive-statistics selections and authored or attributed development fixtures. Historical selfUse JSON entries are removed. Earlier model trials retain their actual findings and limitations, without being rewritten as evidence of current success. See [acknowledgements and material licensing](ACKNOWLEDGEMENTS.md).

源码入口为 `npm ci`、`npm run dev:public`，完整检查为 `npm run check`。Windows x64 构建先运行 `npm run prepare:materials`，再运行 `npm run package:desktop`。打包要求干净 Git 工作区；从源码 ZIP 开始时先初始化 Git 并提交。源码 ZIP 不含 Git 历史。

Run `npm ci` and `npm run dev:public` from source, and `npm run check` for full verification. Build the Windows x64 installer with `npm run prepare:materials` followed by `npm run package:desktop`. Packaging requires a clean Git worktree; initialize Git and commit first when starting from the source ZIP. The ZIP excludes Git history.
