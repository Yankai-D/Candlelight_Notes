# 烛光笔记 Candlelight Notes 0.1.60

Windows x64 预发布版。升级前请保存笔记并退出应用。安装包未签名，请在运行前核对文末的 SHA-256 校验值。

Windows x64 prerelease. Save your notes and quit the app before upgrading. The installer is unsigned. Check the SHA-256 digest below before running it.

## 论文题名与发表信息 / Paper titles and publication details

新生成的论文笔记可以用方法简称配一句中文论点。少数经典论文只保留简称。没有专名时，标题会说明研究对象和方法。副标题保留论文原题，优先采用首页明确标注的会议与年份，并在有依据时补充 Oral、Poster 或 Spotlight。

New paper notes can pair a method name with a short finding in Chinese. A few landmark papers use only their familiar name. For papers without one, the title describes what was studied and how. Subtitles retain the original title and use explicit conference and year information from the first page. Presentation types such as Oral, Poster and Spotlight require supporting evidence.

在「资料库 → ··· → 重新核对题名」可单独更新一份已有自动题名。此操作调用一次配置的模型，不会重新生成正文或改动原文件。批量核对仍在「设置 → 笔记命名」中。

Use Library → ··· → Recheck title to update one automatically named note. This makes one request to the configured model and leaves the note body and original file intact. Batch updates remain available under Settings → Note naming.

## 审查与恢复 / Review and recovery

程序在本机修正常见的 JSON 结构和公式转义问题。当复查结果相互矛盾时，系统会让审查模型核对原文和修改结果。调用记录分别列出诊断请求、正文修订、本地修正、模型补丁与重新请求，便于核对用量。

The app handles common JSON structure and math escaping errors locally. When a follow-up review contradicts itself, the reviewer checks the source and the revised passage again. Run logs distinguish diagnostic requests, content revisions, local corrections, model patches and retries.

## 阅读与导出 / Reading and export

阅读器简化了笔记页首。导出长 PDF 时，末页会根据最后一段内容裁去多余空白。

The reader has a simpler header. Long PDF exports trim excess space below the final paragraph.

## 验证与致谢 / Verification and credits

本版通过 339 项针对性自动化测试和 10 项桌面检查。从安装包解压出的 36 个文件均与测试版本逐字节一致。发布测试使用隔离目录和模拟模型。

This build passed 339 targeted automated tests and 10 desktop checks. All 36 files extracted from the installer matched the tested application byte for byte. Release tests used isolated directories and simulated model responses.

公开版本仅附带三份已署名的 OpenIntro 描述性统计选编，不含个人资料、笔记或 API Key。详见[致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.60/ACKNOWLEDGEMENTS.md)。

The public build includes three credited OpenIntro descriptive statistics selections. It excludes personal materials, notes and API keys. See [Acknowledgements and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.60/ACKNOWLEDGEMENTS.md).

**安装包校验值 / Installer SHA-256**

`dc7dd9a7e16de36f81d5ad2f71375c674f56c4aafcbd87c6877c057e5348dec0`
