# 烛光笔记 Candlelight Notes 0.1.48

本次 Windows x64 预发布修复了原文缩放闪烁、审查记录不完整和部分重复诊断问题。升级前请保存笔记并退出烛光笔记，再运行安装包。安装包未签名，请核对随附的 SHA-256 校验值。

This Windows x64 prerelease addresses flicker during PDF zoom, incomplete review records, and redundant diagnostics. Save your notes and quit Candlelight before upgrading. The installer is unsigned. Check the download against the included SHA-256 checksum.

## 原文对照 / Source viewer

连续缩放时保留当前画面。缩放暂停后，应用在后台绘制高清页面，完成后一次替换。过期的绘制结果不会覆盖当前视图。

The current page stays visible as you zoom. Once zooming pauses, the viewer renders a sharper page offscreen and swaps it in when ready. Stale renders cannot overwrite the current view.

## 继续生成 / Resuming a note

修复了审查草稿恢复后仍被判为记录不完整的问题。若上次结果已在服务端通过，但客户端没有成功接收，可在原任务中继续生成。保留的检查点与任务、正文和模型匹配时，应用会重新校验并复用结果。主动发起的新任务仍独立生成。

A repaired review draft now counts toward the review record. If the server accepted a result but the client missed it, resume the same task. When a saved checkpoint matches the task, content, and model, Candlelight validates it again and reuses the result. A new generation request still starts independently.

## 减少重复诊断 / Reducing repeated diagnostics

程序会在本地处理能确定的标点错误和缺失关联，一次报告多处复查冲突。模型按需读取原文，减少重复发送工具输出。原有证据检查继续生效。新增的本地诊断统计只记录字段类别、问题数和请求字符数，不包含笔记原文。实际用量取决于资料和模型响应。

Candlelight fixes unambiguous punctuation and missing links locally, reports multiple review conflicts together, and lets the model retrieve evidence as needed. It avoids repeating tool output and keeps the existing evidence checks. New local diagnostic counters record field categories, issue counts, and request lengths without note text. Actual usage depends on the material and model responses.

公开版只附带三份描述性统计选编及署名，不含个人资料、笔记或 API Key。详见 [致谢与许可](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.48/ACKNOWLEDGEMENTS.md)。

The public build includes three credited descriptive statistics selections. Personal materials, notes, and API keys are excluded. See [Acknowledgements and licenses](https://github.com/Yankai-D/Candlelight_Notes/blob/v0.1.48/ACKNOWLEDGEMENTS.md).
