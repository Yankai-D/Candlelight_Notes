# 烛光笔记 Candlelight Notes 0.1.52

Windows x64 预发布版。升级前请保存笔记并退出应用。安装包未签名，建议在运行前核对下方的 SHA-256 校验值。

Windows x64 prerelease. Save your notes and quit the app before upgrading. The installer is unsigned. Check its SHA-256 digest below before running it.

## 学习树与阅读位置 / Tree layout and reading position

资料学习树会根据窗口实际可用高度调整间距和标签。空间不足时，枝叶区可以单独滚动，根部的文件夹和学习画像依然可用。新笔记从页首打开，标题和生成按钮直接可见。已有阅读位置会保留。

The materials tree adjusts spacing and labels to the available window height. In short windows, the branches scroll independently so folders and the learner profile stay within reach. New notes open at the top with the title and generation controls visible. Existing reading positions are preserved.

## 笔记标题与导入 / Headings and imports

阅读器、PDF 和 Markdown 导出会合并重复的章节标题，包括常见的中英文对应标题。原有正文和批注仍可编辑。PDF 章节识别也会排除部分误识别为附录标题的正文引用。

The reader, PDF export and Markdown export consolidate repeated chapter titles, including common English and Chinese equivalents. Existing text and annotations remain editable. PDF outline detection also filters out in-text references that could be mistaken for appendix headings.

生成笔记时可以继续导入单份或多份本地资料。导入本身不会调用模型，新加入的文件也不会改变当前任务引用的资料范围。

Import one or more local files while a note is being generated. Importing files makes no model calls and leaves the current task's source selection unchanged.

## 生成恢复 / Generation recovery

程序会在本机修复可明确判断的格式错误，已通过校验的局部修订可以保留，只请求补齐遗漏的段落。证据编号与手抄引文或页码发生冲突时，系统会单独复核原文。进行中任务的导出记录会显示最近的请求或事件时间。

The app repairs unambiguous formatting errors locally. When a revision omits a paragraph, it can retain validated edits and request only the missing change. Conflicting evidence identifiers, quotations or page numbers trigger an independent source check. Exports of active runs now reflect the latest request or event.

## 验证与致谢 / Verification and credits

本版通过 278 项针对性自动化测试和 9 项桌面检查。从安装包提取的 36 个文件均与测试副本逐字节一致。验证使用了隔离环境，未调用真实模型。

This build passed 278 targeted automated tests and 9 desktop checks. All 36 files extracted from the installer matched the tested application byte for byte. Verification used an isolated environment without live model calls.

公开版仅附带三份已署名的 OpenIntro 描述性统计选编，不含个人资料、笔记或 API Key。详见[致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.52/ACKNOWLEDGEMENTS.md)。

The public build includes three credited OpenIntro descriptive statistics selections. It excludes personal materials, notes and API keys. See [Acknowledgements and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.52/ACKNOWLEDGEMENTS.md).

**安装包校验值 / Installer SHA-256**

`e9b7b1a466c15352795e400338ebe2061d0dfebb082eed6c5440d0cc242fc235`
