# 烛光笔记 Candlelight Notes 0.1.64

Windows x64 预发布版，包含 0.1.63 的章节识别修复。升级前请保存笔记并退出应用。安装包未签名，请核对随附的 SHA-256 校验值。

This Windows x64 prerelease includes the chapter recognition fix from 0.1.63. Save your notes and exit the app before upgrading. The installer is unsigned. Check the supplied SHA-256 digest.

## 章节修复 / Chapter repair

改进编号问句、跨行标题和同页章节的识别。旧笔记存在跳号且能从原文确认边界时，打开笔记可选择「修复章节并生成」。程序先保存历史版本，再重新生成拆分涉及的章节，并继续尚未完成的章节。修复需要模型连接。

The reader recognizes numbered questions, wrapped headings and sections sharing a page. When the source confirms a gap in an older outline, choose Repair chapters and generate. The app saves a snapshot, regenerates the affected sections and continues any unfinished work. Repair requires a model connection.

## 生成时间与阅读界面 / Generation time and reading controls

资料库显示笔记最近一次成功生成的本地时间。资料和同级文件夹按最近生成时间排序，父文件夹计入下属资料。手动编辑、添加小纸条、恢复历史和切换版本都不刷新时间。阅读侧栏简化为阅读方式选择，模板仍在设置中。

The library shows local completion times. Documents and sibling folders are ordered by the latest successful generation across editions and nested folders. Edits, annotations, restores and switching editions preserve that time. Reading controls now focus on mode selection. Templates remain in Settings.

## 原文速览 / Paper overview

适用的适应学习笔记在全文保存后，结合论文原题、摘要、首版笔记和各章证据生成一篇可独立复制的短文。通常额外请求一次模型，校验未通过时至多再修订一次。失败时保留已保存的正文，首版可从修改记录找回。纯翻译和独立讲义不执行这一步。

After an eligible adaptive paper is saved, the app combines the original title, abstract, initial draft and evidence from across the notes into a short article you can copy. This normally uses one extra model request and at most one correction. A failed overview leaves the saved notes intact. The first draft remains in history. Translation and standalone study guides skip synthesis.

经典论文匹配原题和作者时可使用 BatchNorm 等通用名称。其他自动题名保留可核对的论文原题和发表信息。

Recognized titles and authors allow established names such as BatchNorm. Other automatic titles retain verifiable original titles and publication details.

## 验证与致谢 / Verification and credits

公开版仅附带三份已署名的 OpenIntro 描述性统计选编，不含个人笔记、原始论文和 API Key。速览测试样稿根据[公开论文](https://arxiv.org/abs/2602.07729)自行编写。项目的[致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.64/ACKNOWLEDGEMENTS.md)列出资料和第三方组件。

The public build includes three credited OpenIntro selections on descriptive statistics. It excludes personal notes, original research PDFs and API keys. The overview test uses an independently written example based on a [public paper](https://arxiv.org/abs/2602.07729). See the [credits and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.64/ACKNOWLEDGEMENTS.md) for sources and third-party components.
