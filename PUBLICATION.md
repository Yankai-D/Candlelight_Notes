# 烛光笔记 Candlelight Notes 0.1.62

Windows x64 预发布版，包含 0.1.61 和 0.1.62 的改动。升级前请保存笔记并退出应用。安装包未签名，请核对随附的 SHA-256 校验值。

This Windows x64 prerelease includes changes from 0.1.61 and 0.1.62. Save your notes and quit the app before upgrading. The installer is unsigned. Verify the download against the accompanying SHA-256 checksum.

## 自动修复与逐章保存 / Automatic recovery and chapter saves

审查发现依据不足时，程序会回到当前段的原文，按审查意见重新整理，再独立复核。诊断模型要求补充材料时，程序会先尝试仍可用的内部修复方法。审查回复被截断时，会在原有输出长度限制内请求一次精简复核。

When a review finds insufficient evidence, the app returns to the relevant source passage, rewrites the affected segment and checks it independently. If the diagnostic model asks for more information, the app tries available recovery methods. A truncated review gets one concise retry within the same output limit.

如果仍无法核实某一章，原有内容会保留，程序继续处理后续章节。整理结束后可查看未写入的章节。已完成的章节无需重跑。账户余额不足、调用达到明确上限或连接中断等情况仍会暂停任务。

If a chapter still cannot be verified, the app preserves its previous content and moves on. You can see which chapters were withheld after processing. Completed chapters stay saved. An exhausted account balance, an explicit usage limit or a lost connection can still pause the run.

## 参考文献和附录目录 / References and appendix contents

使用适应学习的长文模板时，程序会识别仅含参考文献、目录和页眉的章节，在本地生成原文页码索引，避免为这些页面调用模型。与目录相邻的附录正文仍会正常处理。明确要求整理书目或目录、以及纯翻译时，程序保留相应原文。

In adaptive narrative notes, the app can recognize sections containing only references, contents entries and page headers. It creates links to the source pages locally, with no model call. Adjacent appendix text is still processed. Translation and explicit requests to cover the bibliography or contents retain the relevant source text.

## 资料库批量移动 / Moving multiple items

在资料库打开「批量管理」，勾选项目后选择「移动到」。选择文件夹可以批量归类，选择「未分类」可以移出原文件夹。此操作只更新资料库归属，原文件在磁盘上的位置保持不变。

Open bulk management in the library, select items and choose Move to. Choose a folder to group items or Uncategorized to remove their folder assignment. This changes the library organization and leaves files in place on disk.

## 随附资料与致谢 / Included materials and credits

公开版本仅附带三份已署名的 OpenIntro 描述性统计选编，不含个人资料、笔记或 API Key。详见[致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.62/ACKNOWLEDGEMENTS.md)。

The public build includes three credited OpenIntro descriptive statistics selections. It excludes personal materials, notes and API keys. See [Acknowledgements and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.62/ACKNOWLEDGEMENTS.md).
