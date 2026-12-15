# 知识体系阅读 / Knowledge-system reader

项目版入口：**学习树 → 知识体系 → 新的方向**。这是独立的内容模型与阅读流程；已有资料学习树和理想学习树保持原样。用户描述希望理解的方向，得到全局解释、领域导读、问题节点的综合解释与知识关系。每个问题点都能直接打开；数学、实现或历史细节在同一篇正文中展开。论文用于说明依据和继续阅读，不是节点唯一的交付内容。

Project-build entry: **Learning tree → Knowledge system → New direction**. This is an independent content model and reading workflow; existing material and ideal trees remain intact. A goal produces an overview, area guides, synthesized answers, and relationships. Every question is directly accessible, with mathematical, implementation, or historical details expanding in the same article. Papers support explanations and further reading rather than being the only deliverable.

## 按阅读顺序导出 / Export in reading order

已完成的知识体系可以从页眉选择 **长 PDF**。导出先保存正在编辑的笔记，再按目录依次展开全景、领域导读、问题和深入段落。关联解释在两端都出现后收录一次，最后列出正文引用的资料。搜索、当前选中节点和折叠状态不影响导出。正文、公式和小纸条共用阅读界面的排版。超长内容等比缩放到一张连续长页，文字仍可搜索。

Select **Long PDF** in a completed knowledge system. Export saves pending edits and follows the outline through the overview, area introductions, questions and optional detail. Each connection appears once after both endpoints, with cited sources collected at the end. Search, selection and collapsed sections do not limit the output. The export shares the reader’s layout for text, math and inline notes. Oversized content scales proportionally onto one searchable sheet.

## 原文配图 / Figures from source PDFs

适应学习和知识体系的写作流程在输入含图号时提示模型判断图能帮助理解哪一步。模型在正文中引用原图编号，说明比较对象与判断依据。程序依据原文页或摘录编号找到对应资料，联合资料包会还原成员文件及其实际页码。知识体系还会核验已保存 PDF 的摘要值，并在研究阶段抽取的同一组页面中查找原图。

When the supplied text includes a figure number, the adaptive and knowledge-system writers consider whether the visual clarifies a specific step. The writer cites the original number and explains what to compare. The harness resolves cited pages or excerpt IDs to the source, including physical pages of individual bundle members. For a knowledge system it checks the saved PDF digest and searches the same pages sampled during research.

本地 PDF 渲染器根据可读取的下方图注、版面与可见像素裁图。段落旁显示图注、来源和页码。正文和打印共用同一个配图方案。图片不写入笔记正文、编辑历史或发送给模型的消息。扫描件、缺少可识别图号的资料、复杂版式和来源冲突可能没有配图。图像识别效果可用 `node tests/browser/atlas-pdf.mjs` 在构建后验证，测试采用自制图表与隔离资料库。

The local PDF renderer uses selectable captions below figures, layout geometry and visible pixels to crop a source graphic. Reading and print views use the same placement, caption, source and page number. Images stay out of the stored text, edit history and model messages. Scans, unnumbered graphics, complex layouts or conflicting sources may yield no figure. After building the project, run `node tests/browser/atlas-pdf.mjs` to check both views with a synthetic chart and an isolated workspace.

## DeepSeek 小样本对照 / DeepSeek pilot

`npm run eval:atlas-deepseek` 默认离线重放，重新核验保存的回复和评分。只有显式加上 `-- --live` 才使用本机配置的官方 DeepSeek 接口，运行付费的两主题评测。`-- --live --resume --out <目录>` 复用同一轮进度。每轮最多发出 40 个请求，含续跑和重试，这一限制只用于该实验。

`npm run eval:atlas-deepseek` replays archived replies and checks the scores offline by default. Adding `-- --live` explicitly starts a paid two-topic experiment using the configured official DeepSeek API. Use `-- --live --resume --out <directory>` to resume the same run. Its 40-request ceiling includes resumed attempts and retries and applies only to this experiment.

实测 38 次请求，共 33,215 token。针对同一份旧稿的四道迁移题，DeepSeek 在两种问法下都答对了其中两题，Qwen 为零。换成 DeepSeek 新稿后，DeepSeek 仍稳定答对两题。样本只说明这批问题对读者模型敏感，尚未证实改稿提高了真人的理解能力。

The pilot used 38 requests and 33,215 tokens. Across four transfer cases on identical older prose, DeepSeek solved two consistently under both wordings and Qwen solved none. DeepSeek still solved two consistently on its own new prose. These cases show sensitivity to the reader model. They do not establish a gain in human understanding.

## 讲解稳定性基准 / Explanation stability benchmark

运行 `npm run eval:atlas-benchmark` 即可在本地生成总览和三份逐题报告。默认回放 `evals/atlas/benchmark/replay.json` 中的自拟材料评测记录，不读取私人笔记、应用设置或 API 密钥。命令最后一行会打印 `index.html` 路径。

Run `npm run eval:atlas-benchmark` to generate an overview and three item reports. The default run replays synthetic observations from `evals/atlas/benchmark/replay.json` offline. It reads no private notes, app settings or API keys. The last output line gives the path to `index.html`.

六个主题各有两个条件不同的情境。写作请求只含原例和讲解要求，读者看不到答案标记。判断和理由均有三个选项，程序按预先写定的答案分别计分。每道题先单独呈现，再与另外两个主题混批，随后在同一批中轮换两组选项，使每个正确选项各占一次 A、B、C。四次都答对判断与理由才算稳定。两个情境都稳定才算整个主题通过。

Each of six topics has two scenarios with different conditions. The writer receives only the source example and teaching task. Readers cannot see the answer key. Code scores decisions and reasons separately against prewritten keys, with three options for each. Every question appears alone, in a batch with two other topics, then in the same batch with two rotations. Each correct option occupies A, B and C once across the three batch presentations. Stability requires both answers to be right in all four presentations. Both scenarios must be stable for a topic to pass.

固定记录来自本机 Qwen3 8B 和 llama.cpp b13304，温度为 0，种子为 17。三版共用无笔记和原始材料两组对照。139 条归档请求中包含一次因自拟内容缺少真实来源而触发的格式修正。用量按归档请求计算，不包括开发时未进入归档的重复请求。原模板、增加核对要求、用样稿展示输出格式的稳定答对数分别为 3、3、2，满分 12。三版都没有成对通过的主题。两种实验写法仅保留在 `evals/atlas/benchmark/variants.mjs`。

The archive uses local Qwen3 8B with llama.cpp b13304 at temperature 0 and seed 17. The three variants share the no-note and source controls. The 139 archived requests include a format correction after a synthetic example claimed unsupported attribution. Token totals exclude development retries outside the archive. Stable scores were 3, 3 and 2 out of 12 for the original, additional checks and the structured sample. No topic passed both scenarios consistently. Both experimental variants live only in `evals/atlas/benchmark/variants.mjs`.

下面的命令分别回放原有模板、运行本地模型对照、从已有记录继续。只有 `--local` 允许请求 `127.0.0.1:18472` 上已运行的兼容模型，默认模型别名为 `qwen3:8b`。输出目录每次使用新路径。离线回放会检查请求指纹，遇到变化就停止。重新生成时，`--reuse` 只复用完全匹配的请求。`--compare` 重新计算旧记录的得分，并拒绝不同题库、读者协议或模型别名的对照。

The commands below replay the original, run a local comparison and resume from prior observations. Only `--local` enables requests to an already running compatible service at `127.0.0.1:18472` with the alias `qwen3:8b`. Use a fresh output directory each time. Replay checks request fingerprints and stops on changes. In local mode, `--reuse` skips only identical requests. `--compare` rescores previous responses and rejects mismatched suites, reader protocols or model aliases.

```sh
npm run eval:atlas-benchmark -- --variant current --out artifacts/atlas-benchmark/reference
npm run eval:atlas-benchmark -- --local --compare artifacts/atlas-benchmark/reference/report.json --out artifacts/atlas-benchmark/trial
npm run eval:atlas-benchmark -- --local --reuse artifacts/atlas-benchmark/trial/trace.json --out artifacts/atlas-benchmark/resumed
```

这一组数据只检验知识体系主文初稿。题目和写作目标都是自拟的，未运行检索、整篇审查或协作编辑。原有模板有 9 题会随选项位置改变答案，说明模拟读者本身并不稳定。改模板时要核对具体段落及题目回退，不能用单次答对数推断真实读者的学习效果。

This suite evaluates first drafts with authored tasks and examples. It does not run retrieval, whole-document review or collaborative editing. Nine questions under the original template changed their decision or rationale when the choices moved. That instability belongs in the interpretation of the simulated reader. Inspect the prose and item regressions before changing a template. Single-run accuracy cannot establish human learning outcomes.

## 讲解复核与审查器校准 / Explanation review and reviewer calibration

运行 `npm run eval:atlas-audit` 可离线回放三种写法，生成独立的 `index.html`、逐项结果 `audit.json` 和可复用的审查记录 `audit-trace.json`。报告分别展示事实、讲解步骤和迁移题。每个主题先给一份评测后由助手编写的试改稿，再展开原始材料、各版初稿、段落依据和匿名对照。试改稿不参与本项审查，仅在下一节单独测量。

Run `npm run eval:atlas-audit` to replay all three variants offline. It writes a standalone `index.html`, item results in `audit.json` and reusable review observations in `audit-trace.json`. The report separates facts, explanatory steps and transfer questions. Each topic opens with a revision written by the assistant after evaluation. The source, drafts, paragraph evidence and blind comparisons are expandable. Only the separate experiment below evaluates these revisions.

助手读完 18 篇初稿后、运行盲审前，为每篇标注两项事实和两项解释。72 项标注只适用于对应主题且正文指纹相同的稿件，未经真人专家独立验证。未涉及与明确冲突分开统计。第一个打印算例里，开始时刻推迟 10 分钟，完成时刻推迟 5 分钟，因此打印时长缩短 5 分钟。程序只对明确、同单位的整数偏移做复算，无法解析的表达不计入复算结果。

After reading the 18 drafts and before blind review, the assistant annotated two factual checks and two explanatory steps per draft. These 72 observations apply only to the exact text fingerprint and topic. They have no independent human adjudication. An omitted fact is counted separately from a contradiction. In the first printing example, the start moved 10 minutes later while completion moved 5 minutes later, shortening execution by 5 minutes. The arithmetic check handles only explicit integer offsets in a common unit and abstains on unparsed statements.

审查归档含 72 次单稿盲审和 54 次匿名对照，共 123,201 个 token。模型为本机 Qwen3 8B。单稿盲审调换检查项顺序，事实冲突要求两次都指向标注的同一段，讲解缺口要求两次都判为缺失。它定位了 7 处冲突中的 1 处，13 个缺口中没有一个稳定检出。两篇初稿交换位置后，还原稿件身份，48 项比较中有 27 项改判。六组对照稿还分别测试了改错一句、删去一步及两稿完全相同的情况。当前结果仅用于诊断，未接入自动改写或发布流程。

The local Qwen3 8B review archive contains 72 single reviews and 54 blind comparisons totaling 123,201 tokens. Single reviews reverse the order of checks. Both runs must identify the same annotated paragraph for a contradiction or agree that a step is missing. The reviewer located 1 of 7 contradictions and consistently detected 0 of 13 gaps. After restoring draft identities, 27 of 48 comparisons changed when the drafts traded places. Six matched sets also test a changed fact, a deleted step and two identical texts. These diagnostics do not trigger automatic edits or releases.

下例第一条生成完整报告，第二条仅复核一份基准记录。`--trace` 使用写作与阅读基准的 `trace.json`，`--reuse` 使用复核的 `audit-trace.json`。仅 `--local` 允许访问上述本地模型来补齐缺失的审查请求，`--local --fresh` 从头审查。两种模式都不会重新生成初稿或读取应用密钥。使用新的输出目录。

The first command generates the full report. The second reviews a single benchmark run. Use the writing and reading benchmark's `trace.json` with `--trace` and a review's `audit-trace.json` with `--reuse`. Only `--local` enables the loopback model described above for missing review requests. Use `--local --fresh` to rerun all reviews. Neither mode regenerates drafts or reads application keys. Use a new output directory.

```sh
npm run eval:atlas-audit -- --out artifacts/atlas-audit/reference
npm run eval:atlas-audit -- --trace artifacts/atlas-benchmark/reference/trace.json --variant current --reuse artifacts/atlas-audit/reference/audit-trace.json
```

## 试改稿与应用题 / Revision and application study

使用 `npm run eval:atlas-revisions` 生成独立的离线报告。试改稿写成前，助手已看过旧题。固定六篇试改稿后，助手另写十二道没有选项的应用题。每题包含两问，两种表述下的两问都答对才算稳定。每个主题再换条件考一次，两题都稳定才算整组通过。无笔记、原始材料、原稿、试改稿四组的请求只改变正文，读者看不到答案、组名或同一主题的另一道题。

Run `npm run eval:atlas-revisions` to create a standalone offline report. The assistant had seen the original questions when it wrote the revisions. After freezing all six revisions, it authored twelve additional problems without answer choices. A stable response must get both quantities right in both phrasings. Each topic has two conditions and must pass both to count as a pair. Only the passage changes between no notes, source, original draft and revision. The reader never sees the answer key, group label or companion question.

按照上述四组顺序，旧题稳定答对 2、3、3、2 题，新题直答为 1、2、2、2 题，每列满分 12。观察首轮表现后追加两种诊断。要求先列依据再填数时，稳定答对 1、4、1、3 题。依据只供查阅，不参与计分。试改稿在这三种设置中都没有成对通过的主题。两种新题协议重复使用相同题目，不可合并为 24 个独立样本。

In that order, stable scores were 2, 3, 3 and 2 on the original questions and 1, 2, 2 and 2 on the direct application questions, each out of 12. Two diagnostics followed the first run. Requesting a brief statement of the relevant data or arithmetic before the two values yielded 1, 4, 1 and 3. Only the values are scored. No topic passed both conditions with the revisions in any setting. Both numeric protocols use the same problems and cannot be pooled as 24 independent observations.

另用两项自拟规则，独立提取后继估值的系数与每五单中的搬运单数。每项使用三种文本，分别保留和交换标签，另测无材料与缺一条规则。任务比例 8 组全对，后继估值系数答对 4 组。报告中的互动小纸条按给定规则计算，便于比对取值错误和计算错误。它们没有接入正式笔记。结果限于本地 Qwen3 8B，同一助手撰写试改稿与新题，没有独立命题或真人学习试验。

In a separate diagnostic the reader extracted two fictional rules, the weight on the next state and the number of moving jobs per five tasks. For each rule it received three texts with normal and exchanged labels plus absent and incomplete controls. It passed all eight task-mix checks and four of eight weight checks. Two interactive examples in the report compute from the specified rules to help separate input errors from calculation errors. They are confined to the report. Results cover local Qwen3 8B only. The same assistant wrote the revisions and new problems, with no independent item design or human learning trial.

默认回放验证原基准记录和新增的 232 条记录，其中旧题试改稿 24 次、两种应用题各 96 次、规则提取 16 次，新增归档用量 133,954 个 token。`--local` 用本地服务重跑新增实验，旧题对照组仍从原归档读取。`--reuse <trace.json>` 可复用同一实验的匹配请求。结果保存在新建的 `artifacts/atlas-revisions` 子目录中。

Default replay validates the original benchmark and 232 additional observations, comprising 24 revision requests for the original questions, 96 per application protocol and 16 rule extractions. The incremental archive totals 133,954 tokens. Use `--local` to rerun these observations on the loopback service. The historical controls for the original questions still come from the original archive. Use `--reuse <trace.json>` to replay matching requests from this experiment. Each run creates a new subdirectory of `artifacts/atlas-revisions`.

## 内容与执行 / Content and execution

知识体系同时是一份可协作的笔记。总览、领域导读、问题解释、展开细节与关系说明均可直接编辑。把光标放到段落或选中文字后，点击「提问 / 编辑」：回答先预览，可贴入可编辑的小纸条，也可按要求改写选区或当前段落。公式、正文和纸条复用现有笔记编辑器及统一格式编译器。页眉按钮可以折叠资料夹，保留知识地图与正文。

The knowledge system is also a collaborative notebook. Overviews, area guides, explanations, expanded details, and relationships are directly editable. Place the cursor in a paragraph or select text, then choose “Ask / Edit”. Preview answers before inserting an editable annotation or rewriting the selection or paragraph. Prose, formulas, and annotations share the existing note editor and format compiler. A header button collapses the folder sidebar while retaining the knowledge map and prose.

编辑自动保存为对应正文区域的独立版本，不覆盖初次生成的来源内容；原始引用不自动证明后续修改。保存使用区域版本号和请求编号，拒绝陈旧覆盖并支持重复请求；未确认保存的草稿保留在本机浏览器，重新进入时可恢复。导出、切换节点和重新整理前先等待保存。构建中暂停后可编辑，重新整理产生独立版本。已保存编辑随知识体系 JSON、完整备份和资料迁移保留；本机未保存草稿不属于完整备份。

Edits autosave as independent section revisions without overwriting generated source content; original citations do not automatically support later edits. Section revisions and mutation identifiers prevent stale overwrites and make save retries idempotent. Unconfirmed drafts stay in the local browser and can be recovered on reopening. Export, node navigation, and rebuilding wait for saves. Pause ongoing generation before editing; rebuilding creates an independent edition. Saved edits travel with atlas JSON, full backups, and workspace migration; unsaved browser drafts are not part of full backups.

规划先定义每个问题的独立认识增量，再复核目标覆盖、分工和重复。导航只有领域与问题两层，细节属于正文。分层不等于限制知识广度，也不以减少节点数作为质量标准。生成接收稳定画像，不把用户资料库或已读记录默认当作背景，更不会在创建时把个人资料全量发给模型。

Planning defines each question's independent contribution, then reviews coverage, division of scope, and duplication. Navigation has two levels—areas and questions—with details inside articles. This does not cap conceptual breadth or treat fewer nodes as success. Generation uses the stable profile, not the user's entire library or reading history; creating a system does not automatically send personal files to the model.

执行顺序是：问题规划 → 结构复核 → 检索并实际读取来源 → 按领域综合正文 → 生成全局解释与关系 → 内容审查 → 定向修订与复核。综合调用可以对照多份材料，并知道其他领域的分工；它使用独立协议，不套用论文翻译或复习讲义模板。规划、来源、各领域正文、审查和待复核状态分别保存；打开与切换已保存内容不调用模型。

Execution follows planning → structural review → source discovery and reading → area synthesis → overview and relationships → content review → targeted revision and recheck. Synthesis can compare multiple sources and sees neighboring scope. It uses an independent protocol rather than paper-translation or lecture templates. Plans, sources, accepted areas, reviews, and pending rechecks are checkpointed separately. Browsing saved content makes no model calls.

核心类型为 `plan.areas[].topics[]`、`areas[id].lead/topics[].summary/details[]` 和 `map.overview/relations`。段落区分来源主张、综合推断与解释性例子，引用绑定实际来源及摘录编号。关系区分前置、替代、互补、延伸。结构示例由代码序列化，输出 JSON Schema 直接来自同一套验证类型，避免提示格式与软件校验分离。正文与原有学习笔记共用 Markdown、数学编译和渲染链。

Core types are `plan.areas[].topics[]`, `areas[id].lead/topics[].summary/details[]`, and `map.overview/relations`. Paragraphs distinguish source claims, synthesis, and illustrations, referencing real source and excerpt IDs. Relationships distinguish prerequisites, alternatives, complements, and extensions. Examples are serialized by code and output JSON Schemas derive from the validation types. Prose shares the existing note Markdown and math compilation/rendering pipeline.

恢复复用现有有状态执行层：格式错误保留解析位置、未闭合容器与结构摘要，供控制器定位和修补，而不是只报告“JSON 不正确”。内容审查意见须引用对应对象的实际原话。局部复核把可修改目标与只读参考上下文分开，并将允许的对象编号写入该次输出约束，避免修改一段后又审查全篇。重复或循环修订会保留正文和待核对意见；它不等于所有问题都已解决。产品没有增加调用次数额度，评测脚本的额度只约束该次测试。

Recovery reuses the stateful execution layer. Syntax failures retain parser positions, unclosed containers, and a structural outline so the controller can locate and patch a fault instead of receiving only “invalid JSON.” Review findings must quote actual target prose. Local rechecks separate editable targets from read-only context and constrain the permitted target IDs, preventing a local correction from restarting a global review. Repeated or cyclic revisions retain prose and unresolved findings; this does not mean every issue is resolved. No product call quota was added; evaluation budgets apply only to their test runs.

## 讲解样稿与独立阅读 / Reference passages and independent reading

新建或重建时，结构复核给每个主题选择概念、机制、比较或工程判断中的一种主讲法。同一批写作只使用相关的[自拟样稿](../shared/atlas-explanation-reference.mjs)，局部重写只使用本题的样稿。主题的主讲法决定如何组织解释，画像只决定要补充哪些前提。

On creation or rebuild, structural review selects concept, mechanism, comparison or diagnosis for each topic. Writing uses only the relevant [authored passages](../shared/atlas-explanation-reference.mjs) for that batch. A local revision takes the example for its own topic. The approach guides how to explain the subject. The profile informs which prerequisites to cover.

写作时模型先交付 `mainExplanation`，再决定是否需要 `optionalDepth`，最后写导读。保存时转换为原有的 `summary` 和 `details`。结构复核另设一道改变条件的问题。独立阅读只接收画像、问题和主文。写作者、编辑和常规审查都看不到这道题和参考答案。

The writer supplies `mainExplanation`, then `optionalDepth`, then an introduction. Storage keeps the existing `summary` and `details` fields. Structural review proposes a changed-condition question. The independent reader receives the profile, question and main text. The author, editor and editorial reviewer never receive the probe or its answer key.

每批最多六个主题。读者作答后增加两次独立核对，长内容可能提前分批。`reading-check` 只比较问题、回答和参考答案。`reading-basis` 在看不到考题的情况下定位正文里的操作或因果关系。程序核对摘录确实存在。答错且主文有依据时只标记为待核实。答对但原文跳步时仍会提请审查。审查若要驳回缺口，需要引用对应主文的依据。三个阶段分别保存检查点，只改展开内容时可复用结果。辅助核对在协议恢复后仍不可用时，系统记录降级事件并保留常规审查。

Each batch covers up to six topics and may split earlier for long inputs. Two checks follow the reading. `reading-check` compares the question, reader answer and fallible key. `reading-basis` locates an operation or causal link without seeing the probe. Code checks the quoted text. A wrong answer with a supported step is inconclusive. Even a correct answer can trigger review of an omitted step. Dismissing a gap requires a quote from the corresponding main text. The three stages checkpoint separately and can be reused after detail-only edits. Exhausted auxiliary protocol recovery is logged and the regular editorial review remains available.

首次审查还有一种情况值得追查。独立读者自报有依据，正文里确实有操作或推导，但作答与参考的结论冲突，且两边都能定位到原话。此时 `transfer-diagnose` 定位回答中第一次出错的操作。计算失误、无法定位或证据不足时保留原稿。已有明确数字冲突的主题仍由事实审查处理。

First review also investigates a specific disagreement. The reader claims support and the text demonstrates a step, but the answer conflicts with the key and both conclusions have traceable quotes. In that case `transfer-diagnose` locates the first faulty operation. Arithmetic slips, unlocated claims and inconclusive diagnoses leave the draft intact. Explicit numerical conflicts still go to factual review.

`transfer-explain` 只接收正文、原讲解目标、插入位置和由错误类别与方法类别选出的指导语。诊断原话、检验题和参考答案均不进入补写请求。候选段落只在临时稿中出现。复读使用相同的题目和读者画像，必须引用新增段落。计算类问题由 `transfer-verify` 按编号选取作答中的原句，确认回答完整且正确后，才在原分析段之后插入一段综合解释。原段和来源保留，整稿仍经过编辑审查。复核期间不会反复触发试补。

`transfer-explain` receives only the prose, original teaching criterion, insertion point and guidance selected from a closed set of error and method categories. The diagnosis text, probe and key stay private. A fresh reading with the same question and profile must cite the provisional addition. For calculations, `transfer-verify` selects numbered sentences from that response. Only a grounded correct answer permits insertion of a synthesis paragraph after the original evidence. The draft retains all original paragraphs and sources and still receives editorial review. Rechecks cannot recursively trigger this trial.

针对因果、比较等非计算问题，`transfer-apply` 先用原稿复读。它只能看到画像、主文和新问题，需要指出新情形中的对象、依据段落、判断和理由。`transfer-assess` 只看问题、作答与参考，分别核对判断和理由。程序检查摘录确实存在。两项都通过且原文定位一致时保留原稿。若两次定位不同，编辑会在同一次常规审查的 `jointEvidence` 中逐段说明已有内容，再检查合起来是否仍缺关键一步。复读者的答案不进入审稿或正文。

For causal and comparative questions, `transfer-apply` first rereads the unchanged text. It receives only the profile, main paragraphs and new question, then identifies the changed subject, supporting passage, decision and rationale. `transfer-assess` sees the question, response and key, grading the decision and rationale separately. Code checks that quotes exist. A sound answer with matching passage locations leaves the text intact. When the two locations disagree, the regular editor summarizes both paragraphs in `jointEvidence` before deciding whether a step is still missing. The reader’s answer stays out of the review and prose.

初判正确或不完整时，还有一种只读检查。使用本地分词，若新题和参考共有至少两个正文没有的词，回答又用了至少两个只在旧例中出现的词，就复读核对。只计去重后长度至少为二、包含字母或汉字的词。合理类比也可能触发，改写成同义词也可能漏过。这个信号只能要求核对，无权触发补写。

An initially correct or incomplete answer can trigger a read-only check. Local segmentation looks for two distinct terms shared by the question and key but absent from the prose, and two terms carried into the answer from the prose alone. Terms must contain letters and be at least two characters long. Valid analogies can trigger this heuristic and paraphrases can evade it. It never authorizes an edit.

同类问题单批追加请求数通常为计算一至四次、概念判断一至六次、只读核对一至两次。不同类型会分组，长文拆批和协议恢复也会增加请求。运行 `npm run eval:atlas-transfer -- --local --example --reasoning` 可以在本机模型上测试自拟材料，生成 `index.html`。用 `--reuse <目录>` 替换 `--local` 时仅回放完全相同的请求。`report.json` 的 `accounting` 包含复用的原始用量，`usage` 只含本轮实际调用。

For one homogeneous batch, extra requests normally range from one to four for numerical checks, one to six for conceptual checks and one to two for read-only checks. Mixed groups, long inputs and recovery can increase the count. Run `npm run eval:atlas-transfer -- --local --example --reasoning` with a local model to generate `index.html` for the synthetic examples. Replace `--local` with `--reuse <directory>` to replay identical requests only. In `report.json`, `accounting` includes reused calls at their original cost in tokens and `usage` records only new calls.

评测另做两种对照。策略比较会在采纳后更换一次任务比例。工程判断会固定首次作答、判卷与原文定位，比较批量和单独复读。此次本地 Qwen3 8B 在提示使用案例里，成批时能指出基础差异，单独时仍然沿用游戏难度解释。两种对照都不会在应用中额外执行。调试样例用来发现失效情形，不能据此推断教学效果或跨模型稳定性。

Two evaluation-only comparisons change the task mix after adoption in the policy example and compare batched versus separate rereading while holding the first answer, grade and passage lookup fixed. In the hint-use example, local Qwen3 8B identified prior ability in a batch but reverted to game difficulty in isolation. These examples expose failure modes. They do not establish human learning gains or stability across models.

工程判断类主题还会提取成对观测。程序只对主文里确实出现的简单十进制数或百分数计算差值，比较部分明确写出的中文幅度关系。分组、口径与因果仍靠模型和人核对。没有抽出指标、单位含混、隐含比较或需要统计推断时，这一计算不能证明结论。模型之间共享权重时也可能重复犯错。

Diagnosis topics also extract paired observations. Code computes differences only for literal simple decimals or percentages and checks a limited set of explicit Chinese comparisons of magnitudes. Group identities, measurement definitions and causal claims still require judgment. Missing observations, ambiguous units, implicit comparisons and statistical inference fall outside this arithmetic check. Separate calls to the same model can repeat the same mistakes.

局部修订只接受存在问题的段落编号，按原位置一次性合并替换。没有来源摘录时不允许提供引用。有来源时按本次的来源与摘录编号限定可选范围。复查重新阅读当前版本，不传递上一次的批评。新增的可选拓展不触发持续重写，事实错误仍可触发修订。

Revision accepts only the affected paragraph IDs and applies replacements against the original positions. No citations are allowed without excerpts. Otherwise available source and excerpt pairs constrain the choices. Rechecks read the current text without the previous verdict. Optional additions do not trigger further rewrites. Factual errors remain actionable.

独立调用仍可能依靠模型已有知识，多个题目共享一次调用也可能互相影响。原句定位只能约束审查依据。读者是否真的学会，需要另行验证。

The reading model can still draw on prior knowledge, and items in one batch may influence each other. A quote anchors a judgment to the text. Learner outcomes require separate evaluation.

## 存储与边界 / Storage and limits

新建体系增加 `topic.teaching`：画像允许假定的起点、主文必须讲清的问题、展示过程的例子，以及理解主文后才需要深入的问题。取消“几个精炼自然段”的默认篇幅暗示；`summary` 为兼容字段名，实际交付完整节点讲解。必要公式、陌生前提和因果步骤留在主文。作者自拟的[解释样稿](../shared/atlas-explanation-reference.mjs)用于约束讲述组织，不是来源证据或真实模型评测结果。

New systems add `topic.teaching`: assumed starting knowledge, questions the main prose must explain, a process-revealing example, and genuinely deeper questions. The default suggestion of a few concise paragraphs is removed; `summary` is a compatibility field name for a complete explanation. Necessary formulas, unfamiliar premises, and causal steps stay in the main prose. An [author-written reference](../shared/atlas-explanation-reference.mjs) guides organization; it is neither source evidence nor a live model-evaluation result.

新体系按最多两个问题一批写作，逐批保存。摘录按具体问题选择，写作仅接收本批关联的来源及摘录。审查读取完整主文与展开内容，逐项记录必须讲清的问题、对应段落、理由与缺口。缺口进入定向修订并复核。旧检查点继续使用原有审查数据协议，已完成正文不自动重写。

New systems write and checkpoint at most two questions per batch. Writing receives excerpts selected for that batch. Review reads full main and expanded prose, recording each required explanation, paragraph anchors, reasons, and gaps. Gaps enter targeted repair and recheck. Legacy checkpoints retain their original review-data contract, and completed prose is not automatically rewritten.

完整写作与审查可能增加模型用量，目前尚无新规则的真实成本和教学收益数据。离线测试验证分批中断续接、展开正文送审、遗漏覆盖记录被拒绝、解释缺口进入修订及复核记录合并。测试使用预设模型响应，不代表实际讲解质量已达到用户预期。

More complete writing and review may increase model usage. Offline tests cover batch resume, detail-prose review inputs, missing coverage rejection, gap-directed repair, and merged rechecks. Their authored model replies do not establish that generated explanations meet users' expectations.

运行 `npm run eval:atlas-teaching` 可离线回放一段故意删掉关键推理的告警分析。加 `-- --local` 使用本机 18472 端口的 llama.cpp 服务和 Qwen3 8B 权重（别名 `qwen3:8b`，关闭思考模式），采用原生结构输出。A 为基础要求，B 只增加样稿，C 使用固定规划与正式写作规则，D 审查 C，必要时修订一次并复查。本机模式另测删段稿与完整稿，最多 18 次请求。加 `--repair` 可观察缺段稿的真实修订，最多 24 次。单独使用 `-- --live` 会调用已配置的 DeepSeek 官方连接，限 A 至 D，最多 12 次请求，可能计费。报告不含规划生成、资料检索或整树构建。

Run `npm run eval:atlas-teaching` for an offline omission replay. Add `-- --local` for a local llama.cpp server on port 18472 with Qwen3 8B (alias `qwen3:8b`, reasoning off) and native structured output. A uses basic instructions. B adds a reference passage. C uses a fixed plan and production writing rules. D reviews C, revising and rechecking once if needed. Local runs include both omission controls with up to 18 requests. Add `--repair` to test repair of the omitted passage with up to 24 requests total. Using `-- --live` separately calls the configured DeepSeek endpoint for A through D only, with up to 12 potentially billable requests. Usage excludes planning, retrieval and whole-atlas construction.

`npm run eval:atlas-transfer` 默认只保存三组自拟材料。加 `-- --local --example` 测试同一结论下删除推理的影响、完整稿配错误回答以及策略比较新稿。`--reuse <目录>` 只复用模型名与输入消息完全相同的记录，并重新运行当前校验。`usage.json` 只记录本次新请求。控制稿用于调试，不能当成独立测试集。

`npm run eval:atlas-transfer` exports three authored pairs offline by default. Add `-- --local --example` to test missing steps with identical conclusions, an intact text paired with a wrong answer and a new policy comparison draft. `--reuse <directory>` revalidates saved responses only when model name and input messages match. `usage.json` records newly issued calls only. These controls were used in development and are not an independent test set.

独立数据保存在现有学习树存储目录下的 `knowledge-atlases/`，包含检查点和读取的来源附件，并纳入学习空间备份、恢复与迁移。重新整理创建新版本；删除不会删除已经导入资料库的原文与笔记。读取、导出、删除无需模型连接，但仍需要本地会话鉴权与有效的学习空间身份。

Independent state lives under `knowledge-atlases/` within the existing tree-storage directory, including checkpoints and fetched assets. Workspace backup, restore, and migration include it. Rebuilding creates a new edition; deletion does not delete sources or notes already imported into the library. Reading, export, and deletion require no model connection but retain local authentication and workspace identity checks.

来源可能只有摘要或抽样正文，界面展示读取范围与具体摘录。引用存在只能证明来源定位有效，不能证明推断成立。新体系审查总览、领域导读、主文与展开内容；旧检查点的审查仍受其当时提供的文本范围限制。知识收益、长期能力迁移和研究判断力仍需要人审与后续使用验证。

Sources may provide only abstracts or sampled text; the reader displays extent and actual excerpts. A valid reference proves provenance, not the truth of an inference. New systems review overviews, area guides, main prose, and expanded details; legacy review remains limited to the text originally supplied. Knowledge gains, long-term transfer, and research judgment still require human review and use-based evaluation.

## 验证 / Verification

离线测试覆盖完整生成、来源绑定、无调用浏览、真实语法位置传递、同次操作自动恢复、局部修订、重启续作、暂停、删除、版本保留、接口权限、备份和迁移。隔离浏览器验证 1440/1280 桌面与 390 手机宽度、直接打开末端问题、原地公式展开、关系跳转、搜索、离线重开、重建和删除；模型返回由测试替身提供，这些结果是工程证据。

Offline tests cover generation, evidence binding, call-free browsing, actionable syntax diagnostics, recovery within one operation, scoped revision, restart, pause, deletion, editions, HTTP permissions, backup, and migration. Isolated browser tests cover desktop widths 1440/1280 and mobile width 390, direct question access, inline mathematical details, relationships, search, offline reopening, rebuild, and deletion. Browser model replies are mocked; these establish engineering behavior.

真实生成评测使用公开的信息检索问题和虚构本科画像，不使用个人文件。初次测试暴露了 JSON 嵌套和局部审查范围问题；修正后从原检查点继续，失败记录没有删除或冒充成功。运行 `node scripts/evaluate-knowledge-atlas.mjs` 可先查看评测输入；`--live` 才使用本机连接，`--max-calls` 限制该轮实际模型请求，最长八分钟；`--resume <checkpoint.json>` 在新的输出目录续测同一公开案例。结果、用量与可读审阅页分别保存在 `report.json`、`usage.json`、`review.html`。实际质量需阅读生成结果判断，不能用通过结构校验替代。

Live evaluation uses a public information-retrieval question and a fictional undergraduate profile, with no personal files. Initial runs exposed JSON nesting and local-review scope failures; corrected runs resume their checkpoints without hiding failed evidence. Run `node scripts/evaluate-knowledge-atlas.mjs` to inspect inputs first; `--live` uses the local model connection, `--max-calls` caps actual requests for that run, and the time limit is eight minutes. `--resume <checkpoint.json>` continues the same public case in a new output directory. Outcomes, usage, and readable output are saved as `report.json`, `usage.json`, and `review.html`. Content quality must be judged from the generated explanation, not inferred from structural acceptance.

2026-12-06 的四轮调试共计 41 次实际模型请求，输入 435,868 token、输出 51,979 token。前三轮分别停在格式恢复、后续领域格式恢复、局部审查范围；最终一轮复用已保存正文，以 5 次请求完成修订与复核，状态为 complete，保存 3 个领域、7 个问题点，模型未留下 important 意见，保留 5 条 suggestion。这是不同代码修订间的连续调试，不能据此估算新建一个体系的正常成本。可读样例在本地 `artifacts/knowledge-atlas/2026-12-06-public-r4/review.html`。

The four debugging runs on 2026-12-06 used 41 actual model requests, 435,868 input tokens, and 51,979 output tokens. The first three stopped during syntax recovery, later-area syntax recovery, and local-review scope validation. The final run reused saved prose and completed revision/recheck in five requests, saving three areas and seven question nodes with no remaining model-rated important findings and five suggestions. These are debugging continuations across code revisions, not a normal creation-cost benchmark. The readable local sample is `artifacts/knowledge-atlas/2026-12-06-public-r4/review.html`.

人工抽查认为样例已经具备“先讲认识、再看依据”的可读形态，问题概括约 666–1,230 字符；但基础机制仍混用了偏应用的论文，部分概括对具体语料和评价口径的限定不够明确。模型审查通过没有消除这些质量局限。本轮没有做 RL 全领域覆盖、人类学习收益或跨模型教学优势的验证。

Manual spot-checking found a readable explanation-first structure, with question summaries of roughly 666–1,230 characters. However, some foundational explanations rely on narrowly applied papers, and certain overview claims need clearer dataset and evaluation-metric qualifications. Model-review acceptance did not eliminate these quality limitations. This round did not validate full-field RL coverage, human learning gains, or cross-model teaching superiority.
