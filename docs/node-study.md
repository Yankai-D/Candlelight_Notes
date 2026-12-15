# 节点短讲解 / Node explanations

交付日期：2026-12-03。此轮修改项目源码；现有安装版与 GitHub 发行包没有被替换。

Delivered on 2026-12-03 in the project source. The installed application and GitHub release artifacts were not replaced.

## 使用 / Use

进入“学习树 → 理想学习树”，打开已完成学习路径中的知识或阅读节点，选择“生成短讲解”。可以直接使用节点目标，也可以展开“指定想弄懂的问题”。已经保存的内容再次打开不产生模型调用；“调整这段讲解”用于改变问题并重新整理，替换完成前保留当前版本。暂停、服务重启和丢失启动响应都有恢复与去重处理。

Go to Learning tree → Ideal learning tree, open a knowledge or reading node in a completed path, and generate its explanation. Use the node's objective or specify a question. Reopening saved content makes no model request. Adjusting the explanation creates a replacement while retaining the published version. Pauses, service restarts, and lost start responses support recovery and deduplication.

## 执行与证据 / Execution and evidence

`node-study.mjs` 将用户原始目标、稳定画像、节点问题，以及该节点直接关联的已读取来源交给内容流程。来源最多取四份相关摘录；未相关的个人资料不进入请求。正文、摘要和本地摘录保留不同身份；节点规划是选题参考，不是事实来源。没有外部材料时可以给有边界的概念解释与明确标注的构造例子，不能编造论文或实验结果。

`node-study.mjs` passes the original goal, stable profile, current question, and directly related retrieved evidence into the content workflow. At most four relevant excerpts are selected; unrelated personal materials are excluded. Body text, abstracts, and local excerpts retain their provenance. Node plans are topic suggestions, not factual evidence. Without external material, bounded conceptual explanations and explicitly constructed examples are allowed, but fabricated papers or experimental results are not.

执行顺序是规划、写作、内容核对、任务适配核对。发现具体问题后才局部替换；新构造的例子另外推演操作前后状态。修订后的正文先独立核对，再重新检查受影响的维度。核对意见本身可以被反驳；同一替换被再次提出时，对当前分歧做一次独立复核，误判不能强迫作者继续改写。已裁定的同一分歧不会反复调用，版本来回循环也不算进展。正式流程没有新增固定的总调用次数上限；用户可以暂停，单次网络请求有超时。

The workflow frames the problem, writes, reviews content, and checks whether the result answers the task. Located issues trigger targeted replacements; constructed examples additionally undergo a state-transition walkthrough. Revised prose is independently verified before affected dimensions are checked again. Repeated identical proposals trigger independent adjudication of the current dispute: false criticism must not force further rewrites. An adjudicated identical dispute is reused, and revision cycles do not count as progress. The product workflow adds no fixed total-call quota. Users can pause and individual network requests time out.

替换协议接受完整段落或目标段内唯一的精确片段。片段由程序定位后扩展为完整替换，保留其余文字；错引、重复片段和未知位置会被拒绝。初次问题之外的关联修改可以显式回应，不能因此遗漏原有问题。程序不执行模型输出的属性路径、脚本或界面代码。所有正文复用现有 Markdown／数学编译器。

Edits accept either a full target paragraph or one uniquely matching exact substring within it. The program expands a local edit while preserving surrounding text; incorrect quotations, ambiguous matches, and unknown targets fail. Related collateral edits may have explicit responses without dropping the original findings. Model-provided property paths, scripts, and UI code are never executed. All prose uses the existing Markdown and math compiler.

检查点保存草稿、具体诊断、待核对替换、核对结果和输入指纹。前端只收到已发布正文、来源说明、阶段和统计，不接收原始来源全文或内部检查点。用户明确重新整理才开始替换；模型或资料变化不能悄悄复用未完成草稿。

Checkpoints retain drafts, located diagnoses, pending edits, verification results, and input fingerprints. The UI receives published prose, source descriptions, status, and counters rather than raw source text or internal checkpoints. Replacements require an explicit regeneration action. Changed models or materials cannot silently reuse an unfinished draft.

## 本轮验证 / Verification

最终相关回归为 100 项通过，覆盖内容协议、资料匹配、节点接入、局部编辑、分歧复核、证据地址与标点边界、暂停恢复、重复请求、删除时等待写入停止及旧树兼容。TypeScript 与生产构建通过。隔离浏览器验证生成、保存复用、调整问题、保留旧版本、暂停继续、启动响应丢失后的幂等重试，以及 1440、1280、390 像素宽度下的布局。浏览器测试使用合成数据并拦截外部请求，不是教学效果评估。

All 100 targeted regression checks pass, covering content contracts, source matching, node integration, local edits, dispute adjudication, evidence addresses and quotation boundaries, pause/resume, duplicate requests, deletion with writer shutdown, and existing-tree compatibility. TypeScript and production builds pass. Isolated browser tests exercise generation, saved reuse, changing questions, retaining old content, pause/resume, idempotent retry after a lost start response, and layouts at widths of 1440, 1280, and 390 pixels. Browser tests use synthetic data and block external requests; they do not measure learning effectiveness.

本轮公开构造案例累计使用 49 次真实模型请求。前轮遗留的取整与缓存讲解完成独立复查；较隐含的多余规格核查被定位并修订；正确短答案、必要核查及可选拓展对照得到保留。真实节点入口完成生成与保存，再次打开增加 0 次调用。真实生成还暴露了构造例子不自洽、局部编辑兼容、审查器误判等问题；逐步推演、局部替换和分歧复核随后在同一检查点上完成定位、修改与独立复查。

This round used 49 real model requests on public constructed cases. The previously pending rounding and cache explanations completed independent rechecks. A subtler unnecessary specification check was located and revised, while concise valid answers, necessary investigation, and optional follow-ups were retained. The real node command generated and saved content, and reopening added zero calls. Live generation also exposed inconsistent examples, local-edit compatibility issues, and a false reviewer criticism. Walkthroughs, targeted replacements, and dispute adjudication subsequently located, revised, and independently rechecked the content from the same checkpoint.

最后一次真实任务适配审查已给出通过结论，但一处引文将原句末尾分号写为句号，触发精确引文校验。最终兼容只允许同一来源内唯一匹配的句末标点，不修改字词、数字、否定或内部标点。修改后，执行器从检查点重新校验同一真实返回，零新增模型请求完成保存，最终状态为 `ready`，记录在 `2026-12-03-delivery-result`。这不同于从头重新跑一次最终代码，也不是学习收益证明：本轮没有真实学习者实验，不能宣称普遍正确率、能力提升或成本优势。开发验证额度不进入用户任务。

The final live task-fit review passed semantically, but one quotation ended with a period where the source used a semicolon, failing exact quotation validation. Compatibility now allows only a unique terminal-boundary match within the same source; words, numbers, negation, and interior punctuation remain unchanged. The execution layer revalidated that same saved real response with no new model request and completed publication as `ready`, recorded in `2026-12-03-delivery-result`. This is not a fresh full run of the final code or evidence of learning gains. No learner study was conducted, and no general accuracy or cost advantage is claimed. Development evaluation envelopes do not apply to user tasks.

本地证据位于 `artifacts/capability-evaluation/2026-12-03-delivery-*`、`artifacts/capability-evaluation/delivery-regression.log` 与 `artifacts/browser/node-study-delivery-final/`。可公开的失败返回摘录位于 `tests/fixtures/capability-local-edit-observed-v1.json`；没有密钥或用户学习资料。公开素材的原始来源与读取范围随每份记录保留，文献著作权仍归原作者。

Local evidence is under `artifacts/capability-evaluation/2026-12-03-delivery-*`, `artifacts/capability-evaluation/delivery-regression.log`, and `artifacts/browser/node-study-delivery-final/`. A publishable failure excerpt is in `tests/fixtures/capability-local-edit-observed-v1.json`, containing no credentials or personal learning material. Original sources and access scope accompany each record; rights in the cited literature remain with its authors.
