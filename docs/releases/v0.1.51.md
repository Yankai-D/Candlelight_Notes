# 烛光笔记 Candlelight Notes 0.1.51

本次 Windows x64 预发布汇集了自 0.1.48 以来的更新。升级前请保存笔记并退出应用。安装包未签名，请核对随附的 SHA-256 校验值。

This Windows x64 prerelease includes changes since 0.1.48. Save your notes and quit the app before upgrading. The installer is unsigned. Verify the download against the accompanying SHA-256 checksum.

## 按章节阅读 / Reading by section

新导入的 PDF 会结合书签、标题编号、字号和正文位置识别章节。摘要和引言可以共用一页，跨页的长章节也能保留为一个阅读节点。没有可靠标题时，阅读路线会把相邻内容归入「正文」。

Candlelight uses bookmarks, heading numbers, type size and text positions to identify PDF sections. An abstract and introduction can share a page, and a long section can remain a single navigation entry. When no heading is reliable, the reader groups adjacent text under a neutral body heading.

已生成的旧笔记保留正文、小纸条、历史版本和阅读位置。阅读路线会尝试用已有引文定位到段落，无法区分的标题会合并显示。打开旧笔记不会因此重新生成内容。

Existing notes retain their text, inline notes, history and reading position. The reading route uses saved quotations to find paragraphs and groups headings when the exact boundary is uncertain. Reopening a note does not regenerate it to apply this change.

## 论文讲解的上下文 / Context across sections

适应学习的长文模板会参考文章结构、开篇问题、上一章结尾和相关前文。程序在本机选取短片段，随本章的生成请求发送给所选模型。此步骤会增加少量输入，不单独调用模型。引文仍须来自本章原文。纯翻译保持独立。

The adaptive narrative template can use the outline, opening question, previous section’s ending and relevant earlier passages. The app selects short excerpts locally and sends them to the configured model with the current request. This adds some input tokens without a separate planning call. Quotations still require evidence from the current section. Translation stays independent.

## 资料命名与生成记录 / Naming and generation records

已生成笔记的资料支持自动命名，可在设置中批量处理。阅读器右上角的生成记录可按整次任务导出分析，便于查看各阶段的用量、重试和恢复情况。

Materials with generated notes support automatic naming, including a batch action in Settings. From the upper-right corner of the reader, export the full generation run to inspect usage, retries and recovery by stage.

公开版附带三份已署名的 OpenIntro 描述性统计选编，不含个人资料、笔记或 API Key。详见[致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.51/ACKNOWLEDGEMENTS.md)。

The public build includes three credited OpenIntro descriptive statistics selections. It excludes personal materials, notes and API keys. See [Acknowledgements and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.51/ACKNOWLEDGEMENTS.md).
