# 烛光笔记 · Candlelight Notes

> 流光旁烛，知识成林

> Let light reach further; let knowledge grow into a forest.

导入论文、课件或讲义，让 AI 由浅入深、张弛有度地讲解学习资料，与你共同维护一份可编辑的学习笔记。选中内容即可追问、补充讲解或局部改写；“小纸条”融入正文，成为学习过程的一部分。

Import papers, slides, or lecture notes and build editable learning notes with AI. Explanations connect the bigger picture with local details. Select a passage to ask questions, add explanations, or revise it; inline explanation notes become part of the document.

学习树整理已有资料，也可围绕目标规划理想学习路径。知识节点区分阅读和实践，支持寻找可获取的论文、导入本地并继续学习。

Learning trees organize existing materials and can map an ideal path toward a goal. Nodes distinguish reading from practice, helping you find accessible papers, import them locally, and continue learning.

作者：[Yankai-D](https://github.com/Yankai-D) · [项目仓库](https://github.com/Yankai-D/Candlelight_Notes)

Author: [Yankai-D](https://github.com/Yankai-D) · [Repository](https://github.com/Yankai-D/Candlelight_Notes)

## 下载与使用 / Download and use

[下载 Windows x64 安装包和对外源码](https://github.com/Yankai-D/Candlelight_Notes/releases/tag/v0.1.65)。0.1.65 为预发布版本。安装后从桌面或开始菜单打开「烛光笔记 Candlelight」，无需安装 Node 或浏览器。

[Download the Windows x64 installer and public source](https://github.com/Yankai-D/Candlelight_Notes/releases/tag/v0.1.65). Version 0.1.65 is a prerelease. Launch Candlelight from the desktop or Start menu. Node and an external browser are not required.

改进编号问句、跨行标题和同页章节的识别。旧笔记存在跳号且能从原文确认边界时，打开笔记可选择「修复章节并生成」。程序先保存历史版本，再重新生成拆分涉及的章节，并继续尚未完成的章节。修复需要模型连接。

The reader recognizes numbered questions, wrapped headings and sections sharing a page. When the source confirms a gap in an older outline, choose Repair chapters and generate. The app saves a snapshot, regenerates the affected sections and continues any unfinished work. Repair requires a model connection.

窗口高度不足时，学习树会先收紧顶部留白。章节检查可发现编号缺口。双栏 PDF 的原文对照按阅读进度平滑前移。未生成笔记的资料置顶，最近导入的排在前面。已生成笔记按生成时间排序。

In shorter windows, the study tree trims the upper margin before adding a scrollbar. Chapter checks detect missing section numbers. Source tracking follows reading progress across two-column PDFs. Materials without generated notes come first, newest imports first. Generated notes are ordered by generation time.

小纸条跟随发出请求时选中的段落，等待时移动光标不会改变插入位置。小纸条支持 Markdown 强调。展开已完成的处理面板后可以关闭它，右上角仍可查阅调用记录。

Inline notes stay with the passage selected when the request was sent, even if the cursor moves. They support Markdown emphasis. You can dismiss the expanded completion panel and reopen the records from the top right.

适用的适应学习笔记在全文保存后，结合论文原题、摘要、首版笔记和各章证据生成一篇可独立复制的短文。通常额外请求一次模型，校验未通过时至多再修订一次。失败时保留已保存的正文，首版可从修改记录找回。纯翻译和独立讲义不执行这一步。

After an eligible adaptive paper is saved, the app combines the original title, abstract, initial draft and evidence from across the notes into a short article you can copy. This normally uses one extra model request and at most one correction. A failed overview leaves the saved notes intact. The first draft remains in history. Translation and standalone study guides skip synthesis.

速览结合摘要和全文证据，从研究问题讲到关键观察、推理和结论。新生成的速览用文字解释数学关系，保留有依据的数值与单位。正文和小纸条仍支持公式。

Overviews draw on the abstract and evidence across the paper to explain the question, key observations, reasoning and conclusions. New overviews describe mathematical relationships in words and retain supported measurements and units. Regular notes and annotations still support equations.

「复制速览」首行保留发表信息和原题，随后是正文，末行附上可核实的 arXiv 链接。复制时会去掉重复标题、公式和个人小纸条，原笔记保持不变。若 PDF 缺少本地编号，应用可用原题关键词查询 arXiv，在本机核对标题与作者。无法确认时省略链接。

Copy overview places the publication details and original title above the prose, followed by a verified arXiv link. Copying omits duplicate titles, formulas and personal annotations and leaves saved notes intact. For PDFs without a local identifier, the app can query arXiv using title keywords and check the title and authors locally. It omits unverified links.

经典论文匹配原题和作者时可使用 BatchNorm 等通用名称。其他自动题名保留可核对的论文原题和发表信息。

Recognized titles and authors allow established names such as BatchNorm. Other automatic titles retain verifiable original titles and publication details.

在资料库打开「批量管理」，勾选项目后选择「移动到」。选择文件夹可以批量归类，选择「未分类」可以移出原文件夹。此操作只更新资料库归属，原文件在磁盘上的位置保持不变。

Open bulk management in the library, select items and choose Move to. Choose a folder to group items or Uncategorized to remove their folder assignment. This changes the library organization and leaves files in place on disk.

首次引导可填写学习画像和 DeepSeek 连接，也可直接跳过，之后在设置中调整。“?”、F1 和桌面帮助菜单提供分主题指南。发行包仅附三份描述性统计公开选编及完整署名，不含作者的 Key、画像、个人资料或笔记。

Initial setup offers a learning profile and DeepSeek connection; either step can be skipped and revisited in settings. The “?” button, F1, and desktop Help menu provide topic-based guidance. The distribution includes only three public descriptive-statistics selections with attribution, excluding the author's key, profile, personal materials, and notes.

导入支持文字 PDF、Word（DOCX）、PowerPoint（PPTX）、HTML/HTM、Markdown 和 TXT；JSON 用于恢复笔记备份。可批量选择文件或整个文件夹，保留嵌套资料包。批量默认只保存原件，在首次阅读或创建独立笔记时才提取正文，不逐文件生成 AI 笔记；单文件也可选择仅添加资料。

Import supports text-based PDF, Word (DOCX), PowerPoint (PPTX), HTML/HTM, Markdown, and TXT; JSON restores note backups. Import multiple files or whole folders while retaining nested bundles. Batch import saves originals by default and extracts text when first reading a material or creating an independent note, without generating notes for every file. Single-file import offers the same option.

旧版 DOC/PPT 需另存为新格式，扫描件需要外部 OCR。选择文件后，点击窗口外部或按 Esc 不会丢失填写内容；停止导入会先保存当前文件。原件保存成功不代表正文一定可解析，具体边界见 [导入格式](docs/import-formats.md)。

Legacy DOC/PPT files require conversion, and scans require external OCR. After selecting files, clicking outside the dialog or pressing Esc does not discard entered requirements. Stopping an import finishes saving the current file. Saving an original does not guarantee successful text extraction; see [import formats and limits](docs/import-formats.md).

资料和笔记默认保存在“文档／烛光笔记”，每次导入前确认位置。设置 → 资料存储提供完整备份、恢复、回收站和统一迁移，可将原文、笔记和学习树迁移到独立空目录。模型连接保存在本机 `.env`；卸载清除 Key，保留资料文件。真实生成会将相关资料、目标与上下文发送到用户配置的模型服务。

Materials and notes default to “Documents/烛光笔记,” with the destination confirmed before each import. Settings → Material storage provides backup, restore, a recycle bin, and migration of originals, notes, and trees to a separate empty directory. Model settings are stored locally in `.env`; uninstalling removes the key and retains material files. Live generation sends relevant materials, goals, and context to the user's configured model service.

安装版启动后检查 GitHub 公开版本，可打开下载页、稍后处理或跳过新版；帮助菜单支持手动检查。已有安装目录会原样复用。更新不会自动下载或执行安装包。

The desktop application checks public GitHub releases on startup. You can open the download page, defer, or skip a version, with a manual check in Help. Existing installation directories are reused. Updates do not automatically download or execute installers.

## 源码运行 / Run from source

需要 Node.js 24、npm 和 Git。浏览器版 PDF 导出与界面测试需要 Chrome、Edge 或 Chromium；Linux 还需中文字体。

Source builds require Node.js 24, npm, and Git. Browser-based PDF export and UI tests require Chrome, Edge, or Chromium; Linux also needs Chinese fonts.

```sh
npm ci
npm run dev:public
```

打开 <http://127.0.0.1:5173>。公开入口校验并准备随仓库附带的三份材料，不写入 Key。Windows PowerShell 若阻止 `npm.ps1`，使用 `npm.cmd`。Key 在应用设置中填写，配置字段见 [.env.example](.env.example)。

Open <http://127.0.0.1:5173>. The public entry point verifies and prepares the three bundled resources without writing a key. Use `npm.cmd` if Windows PowerShell blocks `npm.ps1`. Enter your key in application settings; fields are documented in [.env.example](.env.example).

`npm run dev` 使用调用者已有的本机资料配置。两种入口共用完整应用代码，个人配置、缓存、笔记和生成记录均被 Git 忽略。

`npm run dev` uses the caller's existing local material configuration. Both entry points share the complete application code. Personal configuration, caches, notes, and generation records are ignored by Git.

## 产品与 harness / Product and harness

### 知识体系与导出 / Knowledge systems and export

在「学习树 → 知识体系」中，可以先读全局脉络，再逐层展开问题。选中段落或放置光标即可编辑、提问或插入小纸条。导出时按阅读顺序展开为长 PDF，保留已保存的修改、公式、小纸条和配图。

Open Knowledge Systems under Learning Tree to read the overview and explore individual questions. Edit a passage, ask a question, or add an inline note from the selection or cursor. Long PDF export expands the system in reading order and includes saved edits, equations, annotations, and figures.

### 原文对照与保存 / Source inspection and saving

「回到原文」支持 50% 到 300% 缩放。可以使用加减按钮或 Ctrl 加滚轮，点击百分比复位。放大后可拖动查看细节。适应学习和知识体系可引用能可靠定位的 PDF 原图，扫描件和缺少可识别图注的页面可能没有配图。

Zoom from 50% to 300% in the source viewer using the buttons or Ctrl and the mouse wheel. Click the percentage to reset, or drag to inspect a magnified page. Adaptive notes and knowledge systems can include figures located in source PDFs. Scans and pages without recognizable captions may lack figures.

阅读位置与正文修改分开保存，单纯翻页不再触发整篇笔记重存。保存遇到冲突或中断时，可以找回草稿并处理冲突。

Reading position is tracked separately from edits, so navigating pages no longer resaves the entire note. Draft recovery and conflict handling help preserve edits when saving is interrupted.

### 论文命名 / Paper naming

完整保存笔记后，程序可按原文和笔记摘录生成短标题。常见形式是方法简称加一句中文论点。没有专名时，标题说明研究对象和方法。副标题保留原题，结合首页和匹配的出版记录显示会议、年份及报告形式。

After a complete note is saved, the app can generate a short title from the paper and excerpts from the note. It usually pairs the method name with a short finding in Chinese. For papers without a named method, it explains what was studied and how. The subtitle retains the original title and uses the first page and matching publication records to identify the venue, year and presentation type.

在「资料库 → ··· → 重新核对题名」更新单篇自动题名，或在「设置 → 笔记命名」批量核对或关闭自动命名。每份资料的开头和笔记摘录会发送给配置的模型，能定位的论文原题会用于查询 OpenReview 和 Crossref。核对题名不重写笔记正文，也不改变磁盘文件名。

Recheck one automatic title from its library menu, or go to Settings → Note naming to update a batch or disable automatic naming. The configured model receives the opening of the source and short note excerpts. Identified paper titles are used to query OpenReview and Crossref. Renaming preserves the note body and filenames on disk.

### 资料库与桌面版 / Library and desktop app

资料库支持批量移除记录或移入回收站。Windows 桌面版通过本机管道访问本地服务，改善离线启动，并修复安装器误判应用仍在运行的问题。

The library can remove multiple records or move them to the trash. The Windows app uses a local pipe for desktop communication, improving offline startup. The installer also handles stale process records more reliably.


- 连续长文阅读、章节定位、原文跟随、三种视觉主题，以及正文、小纸条和 PDF 共用的数学渲染。

  Continuous reading, chapter navigation, synchronized sources, three visual themes, and shared math rendering across main text, inline notes, and PDF.
- 翻译与适应性讲解独立保存；内置长文讲述、结构化讲义、题目讲解三套模板，支持自定义模板，通常总计最多五套。

  Translation and adaptive explanations are saved independently. Three built-in templates cover narrative explanations, structured lectures, and worked exercises, with custom templates bringing the normal total to at most five.
- 学习目标、稳定画像、来源范围和模板快照分别约束生成；画像改变铺垫深度，核心文风保持稳定。题解按小题原文、简短思路和必要解法组织，优先遵守仅提示或仅答案等要求。

  Goals, stable learner profiles, source scope, and template snapshots constrain generation separately. Profiles change prerequisite depth while retaining the core style. Exercises retain each subquestion, a concise approach, and the necessary solution, respecting requests for hints or answers only.
- 模板选择先判断任务，再判断资料类型；不一致结果进入同一任务的诊断与恢复流程。缺少题面或数据时明确缺项，不编造数值；当前不自动获取外部数据或运行统计代码。见 [学习任务](docs/learning-tasks.md)。

  Template routing considers the task before document genre; mismatches enter diagnosis and recovery within the same task. Missing questions or data are reported rather than invented; external datasets and statistical code are not fetched or executed automatically. See [learning tasks](docs/learning-tasks.md).
- “调整并重新生成”合并学习目标与修改意见，原正文和小纸条保留为历史版本；长期偏好在“设置 → 模板风格”中调整。

  “Adjust and regenerate” combines goal changes with revision feedback, retaining previous text and inline notes in history. Long-term preferences belong in Settings → Template style.
- 整份笔记共享进度与诊断记录，不再设置隐含的调用、恢复或正文修订次数额度。默认仅异常或可疑结果触发模型审查；问题须有实际定位与依据，定向修订后复查，通过后保存。正常输出仍经过结构、来源和公式校验。

  Each note-generation task shares progress and diagnostic records without implicit call, recovery or content-revision quotas. Model review runs only on anomalies or suspicious output by default. Findings need actual targets and evidence; targeted revisions are rechecked before saving. Normal output still receives structural, source and math validation.
- 联合笔记区分跨文件来源定位号与原文件页码。引用异常优先按可核对引文修复，否则只修引用元数据；恢复失败后暂停后续章节，保留完成内容，继续时跳过已完成章节。

  Multi-source notes distinguish cross-file reference IDs from original page numbers. Citation errors use verifiable quotations or targeted metadata repair. Missing external inputs or repeated non-progress preserve completed content; continuation reuses accepted stages.
- 共享锁、短暂网络故障有限重试；保存重试复用同一结果，诊断记录失败不否决有效生成。关键数据持续无法保存时保留原数据并暂停。见 [运行时 harness](docs/operational-harness.md)。

  Shared-file locks and transient network failures receive bounded retries. Save retries reuse the same result; diagnostic logging failures do not invalidate successful generation. Persistent essential-storage failures preserve existing data and pause the task. See the [operational harness](docs/operational-harness.md).
- 嵌套资料包与独立笔记复用原始资料正文；资料学习树和可重建、删除的理想学习树支持整理与规划。原文与笔记配套保存，支持缺失原文关联、冲突另存和生成请求追溯。

  Nested bundles and independent notes reuse extracted originals. Material trees and rebuildable, deletable ideal trees support organization and planning. Originals and notes stay together, with source relinking, conflict copies, and generation records.

架构见 [架构说明](docs/architecture.md)，演示路线见 [项目 walkthrough](docs/project-walkthrough.md)。讲述模板和长期使用反馈是持续维护的产品资产，证据与局限见 [产品质量](docs/product-quality.md)。

See the [architecture](docs/architecture.md) and [project walkthrough](docs/project-walkthrough.md). Explanation templates and long-term usage feedback are maintained product assets; evidence and limits are documented in [product quality](docs/product-quality.md).

0.1.42 重置复习讲义规划：从学习目标确定需要掌握的知识、方法、关键推理和代表题，再选择证据并整章写作。来源字数只影响阅读批次，不再决定要拼接多少段正文；重复或无关材料可有理由地省略，所选原页可按需展开。已有讲义通过“调整并重新生成”采用新规划。见 [讲义契约](docs/lecture-style.md)与 [跨章教学安排](docs/teaching-plan.md)。

Version 0.1.42 resets revision-handout planning around learning goals: choose the knowledge, methods, decisive reasoning and representative problems, select evidence, then draft a whole chapter. Source volume controls reading batches rather than prose fragments to concatenate. Repeated or irrelevant material may be omitted with reasons; selected pages can be expanded on demand. Existing handouts adopt the new plan through explicit adjustment and regeneration. See the [handout contract](docs/lecture-style.md) and [cross-chapter teaching plan](docs/teaching-plan.md).

## 验证与构建 / Verification and builds

```sh
npm run check
npm run prepare:materials
# Windows x64: build the desktop installer
npm run package:desktop
```

`check` 使用隔离数据与模拟供应商，不读取个人 Key。源码保留测试、原创校准材料、公开材料选编及版本化开发实验，供复核重放。历史本机修订号仅标识证据来源，不代表其旧提交已包含在公开 Git 历史。

`check` uses isolated data and mock providers without reading personal keys. Tests, authored calibration cases, public selections, and versioned development experiments are retained for replay. Historical local revision IDs identify evidence sources; those private commits are not included in public Git history.

[0.1.65 版本说明](docs/releases/v0.1.65.md)与[发布验证](PUBLICATION.md)列出了本版改动和验证范围。安装包未签名。请在安装前核对 SHA-256 校验值。远程检查结果见 [GitHub Actions](https://github.com/Yankai-D/Candlelight_Notes/actions)。

See the [0.1.65 release notes](docs/releases/v0.1.65.md) and [publication notes](PUBLICATION.md) for changes and verification scope. The installer is unsigned. Verify its SHA-256 checksum before installation. See [GitHub Actions](https://github.com/Yankai-D/Candlelight_Notes/actions) for remote checks.

安装包放在 Releases，不进入 Git 历史；源码快照附来源清单，发行资产附 SHA-256。自用开发历史、运行数据与临时产物不属于公开仓库。

Installers are distributed through Releases rather than Git history. Source snapshots include provenance manifests, and release assets include SHA-256 checksums. Private development history, runtime data, and temporary artifacts are excluded.

## 致谢与许可 / Acknowledgements and licensing

详见 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。感谢 EasyRead、DeepTutor 的产品思路参考，以及 React、Tiptap、PDF.js、MathJax、Electron 等开源组件。

See [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md). Thanks to EasyRead and DeepTutor for product-design references, and to open-source components including React, Tiptap, PDF.js, MathJax, and Electron.

描述性统计选编与样稿的作者、来源、改编说明和 CC BY-SA 许可见 [材料署名](materials/descriptive-statistics/ATTRIBUTION.txt)和 [课程说明](examples/course/README.md)。原创 Attention 示例用于演示与回归；论文开发探针保留出处和原文定位，不附用户导入的整篇论文。

Authors, sources, adaptations, and CC BY-SA terms for the statistics selections and samples are documented in [material attribution](materials/descriptive-statistics/ATTRIBUTION.txt) and the [course notes](examples/course/README.md). The authored Attention example supports demonstrations and regression tests. Paper-based probes retain sources and passage locations without bundling users' imported papers.

项目代码的开源许可证尚未指定，本次不自动添加 MIT、Apache 或其他许可证。第三方组件和学习材料各自的声明继续适用。

An open-source license for the project code has not yet been selected. This release does not add an MIT, Apache, or other license. Third-party components and learning materials retain their respective terms.
