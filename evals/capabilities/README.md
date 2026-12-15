# 能力内容与审查实验 / Capability content and review experiments

这些模块是隔离的开发实验。正式学习树没有切换到此流程。协议通过、正文发生变化或模型同意自己的修订，都不代表解释正确或用户能力提升。

These modules are isolated development experiments, not the production learning-tree pipeline. Valid protocol, changed prose and model self-approval do not establish explanation quality or learning gains.

输入是明确的原始目标、稳定画像、问题和冻结的来源摘录。`capability.mjs` 保存规划、正文、逐项审查、定位修订、异议和复查；断点绑定输入、来源、模型及审查策略。已通过的工作不因恢复而被首版缓存覆盖。来源使用与舍弃均可被审查，原创案例不会冒充外部研究证据。

Inputs contain an explicit original goal, stable profile, problem and frozen excerpts. `capability.mjs` checkpoints the frame, prose, located findings, revisions, disagreements and rechecks; checkpoints bind inputs, sources, model and review policy. Resuming does not overwrite revised work with the initial cached frame. Review may challenge source selection or omission, and authored examples cannot masquerade as external research evidence.

`audit-experiment.mjs` 比较同一任务的原失败稿、真实修订稿和人工修正对照稿。模型先只读原始输入，提取验收依据；三份稿共用该依据，但模型看不到稿件身份、预期判定或旧人工诊断。若它自行发现原稿问题，才用本次模型意见驱动修订。清单不是事实权威，审查允许指出其中超出用户目标的要求。

`audit-experiment.mjs` compares an original failed draft, an actual model revision and an assistant-authored corrected control for the same request. An input-only call first extracts review criteria, reused across all candidates. Candidate identity, expected verdicts and prior assistant diagnoses are withheld. Correction runs only when the new model review finds a problem. Extracted criteria are fallible; reviewers may reject requirements that exceed the original request.

2026-12-02 的真实开发测试中，“独立清单＋整体审查”仍接受了两份有缺陷的稿件：审查补出了正文没有的解释，也忽略了规划残留的题设冲突。该路线没有通过语义验收。额外的逐条相容性核对找到了“给定结果被改成规格不确定”的两处定位，且没有指责人工修正稿；但仍漏掉原稿的其他问题，部分修复建议还重复了原问题。它只能作为待改进的局部诊断，不能替代完整内容审查或自动判定修好。

The live development test on 2026-12-02 found that independent criteria plus holistic review still accepted both flawed drafts: the reviewer supplied explanations absent from the prose and missed contradictions left in the frame. This route failed semantic acceptance. A narrower statement-by-statement compatibility probe located two instances of treating a given result as an ambiguous specification and raised no issue with the corrected control. It nevertheless missed other original defects, and some repair suggestions repeated the underlying mistake. It is a partial diagnostic under development, not a complete reviewer or proof of successful repair.

本轮共 12 次真实请求，输入 50,438、输出 14,699 token。后续核对扣除了前一阶段已用的调用、输出与时间，且一次性领取剩余额度，不能通过新建输出文件夹重置预算。限制只用于本次公开案例评测，不是生产任务的恢复配额。记录保留模型原始返回，不保存认证头或密钥。结果位于本机 `artifacts/capability-evaluation/2026-12-02-audit-live/` 和 `2026-12-02-consistency-live/`；这些个人工作区产物不是公开仓库依赖。

The round made 12 real requests, with 50,438 input and 14,699 output tokens. Continuation deducts prior calls, output tokens and elapsed time, and claims the remainder once across output directories. These are public-evaluation limits, not production recovery quotas. Traces preserve model responses without authentication headers or keys. Local results are under `artifacts/capability-evaluation/2026-12-02-audit-live/` and `2026-12-02-consistency-live/`; workspace artifacts are not public-repository dependencies.

真实返回暴露了重复回传原文引发的无谓恢复。现在 `validateConsistency` 会逐字确认回传原文与原陈述一致后在本地移除该冗余字段；改写的原文和未知判定字段仍拒绝。原失败返回已加入离线回放。这不改变模型判定、问题定位或建议，也不是新的真实生成成功记录。

Real responses exposed unnecessary recovery caused by echoed input text. `validateConsistency` now removes that redundant field locally only after exact matching against the original assertion. Altered echoes and unknown decision fields still fail validation. The observed response is replayed offline; normalization does not change judgments, locations or recommendations and is not a new successful live run.

下一次验收应分开检查：是否发现真实缺口、是否误伤充分的短解释、修复建议是否仍违反原始前提、修改是否落实以及复查是否遗漏新问题。先在不同机制和领域的保留案例上验证，再决定正式接入；当前单案例不能报告通用准确率或学习收益。

The next acceptance check should separate defect detection, false positives on sufficient short explanations, whether proposed repairs violate original premises, actual correction and newly missed defects. Validate held-out mechanisms and domains before production integration. This single development case cannot support general accuracy or learning-benefit claims.

离线检查不读取 `.env`。下面第一条命令只冻结评测计划；第二条才读取本机配置并使用模型服务，需显式传入冻结计划和公开材料确认。`evaluate-capability-consistency.mjs` 仅能在本轮剩余额度内继续一次；已用完的轮次不允许通过该工具重开。

Offline checks do not read `.env`. The first command below only freezes a plan; the second reads local configuration and calls the provider, requiring an explicit frozen plan and public-material acknowledgement. `evaluate-capability-consistency.mjs` can continue once within the original round's remainder; it cannot reopen an exhausted round.

```powershell
node scripts/evaluate-capability-audit.mjs --out artifacts/capability-evaluation/new-audit-plan
node scripts/evaluate-capability-audit.mjs --live --plan artifacts/capability-evaluation/new-audit-plan/plan.json --ack-public-evaluation --out artifacts/capability-evaluation/new-audit-live
node --test --test-concurrency=1 tests/capability-*.test.mjs
```

2026-12-03 增加了 `capability-repair-loop.mjs`：定位问题后生成明确的原文替换；核对调用看原始输入、新旧实际文字和问题位置，但看不到写作者的辩解、检测器建议或旧验收结论。未通过的草稿只存在 pending 状态，不覆盖原文；断线后从待核对稿继续。通过核对才保存，再用一次不携带修订理由的相容性检查复查。错误诊断可被驳回并保留原文；重复相同失败方案或版本往返会保留检查点并停止，不伪装成功。

On 2026-12-03, `capability-repair-loop.mjs` added explicit before/after replacements following diagnosis. Verification sees original inputs, actual old/new text and located issues, but not writer rationales, detector repair advice or prior acceptance. Unverified drafts remain pending without overwriting the original, including across interruption. Only verified replacements are committed, followed by a fresh consistency check without revision rationales. False diagnoses may be disputed while preserving the original; identical failed proposals and candidate cycles preserve checkpoints instead of claiming success.

该轮真实调用用两个新的机制检查迁移：单次测试改善被外推为稳定与普遍有效、未测量瓶颈却承诺调参提速。两份人工构造缺陷稿均由模型自行定位并修订，每份 4 次请求，规划和正文中的夸大结论确实被消除；对应的两份充分对照稿各 1 次检查且未改动。它仍放行了把给定规格变成额外来源核查的旧错误建议：显性事实矛盾修复和避免多余用户任务是两个不同的验收要求，后者没有通过。本轮没有据此接入正式树，也没有验证解释深度或学习收益。

The live transfer round used two additional mechanisms: extrapolating a single observed improvement into reliable general effectiveness, and promising tuning speedups without measuring the bottleneck. The model independently located and corrected both authored defective candidates, using four requests each; the overstated frame and prose claims were actually removed. Each paired adequate control took one check and remained unchanged. However, verification still accepted old advice that turned a given specification into an extra authority-checking task. Fixing explicit factual contradictions and avoiding unnecessary user tasks are distinct acceptance requirements; the latter failed. This does not justify production integration or establish explanatory depth or learning gains.

真实调用总计 12 次、约 38 秒，输入 20,747、输出 5,940 token；其中旧建议控制项用了 2 次（包含一次证据定位格式恢复），不是所有请求都用于修订。76 项相关离线检查通过，覆盖保存前核对、原文保护、断点恢复、异议处理、重复方案、冻结案例与共享实际请求额度。评测计划在调用前冻结，执行期间未调提示词；这仍是小规模自编迁移检查，而非独立大样本教学基准。

There were 12 real requests in roughly 38 seconds, with 20,747 input and 5,940 output tokens. Two requests belonged to the old-advice control, including one evidence-location recovery; not every request performed a correction. Seventy-six related offline checks passed, covering verification before commit, original preservation, checkpoint resume, disputes, repeated proposals, frozen cases and a shared physical-request allowance. Inputs and runtime were frozen before calling, without prompt tuning during execution. This remains a small authored transfer check, not a large independent teaching benchmark.

新评测入口为 `scripts/evaluate-capability-transfer.mjs`：默认只冻结计划；真实调用仍需 `--live --plan <plan.json> --ack-public-evaluation`。同一计划的命令行执行会一次性领取额度，不能通过换输出目录重复执行。结果在本机 `artifacts/capability-evaluation/2026-12-03-transfer-live/`；`assessment.html` 区分实测修复、对照保留和未通过的任务适配检查，`review.html` 保留实际新旧正文与诊断轨迹。

The new entry point is `scripts/evaluate-capability-transfer.mjs`. By default it only freezes a plan; live execution requires `--live --plan <plan.json> --ack-public-evaluation`. CLI execution claims a plan once, preventing reuse by changing output directories. Local artifacts are in `artifacts/capability-evaluation/2026-12-03-transfer-live/`: `assessment.html` distinguishes observed corrections, preserved controls and failed task-fit review, while `review.html` retains actual before/after prose and diagnosis traces.

真实运行结束后，离线复核还补强了重复方案的恢复边界：已被识别为重复的失败方案不能写入 pending，否则重启后可能绕过重复检查。新增的恢复断言确认再次恢复也不会重付核对调用；该改动没有追加真实 API 请求，实测所用版本仍以冻结计划指纹为准。

After the live run, offline inspection tightened cycle recovery: an already-rejected duplicate must not enter pending state, which could otherwise bypass duplicate detection after restart. The resume assertion confirms that restarting cannot pay for another verification of the same failed proposal. This change added no live requests; the frozen plan fingerprint remains the identity of the live-tested version.

同日的任务适配轮新增 `capability-task-fit.mjs`，作为与事实一致性不同的检查维度，复用原来的局部替换、保存前核对和断点流程。它检查一项核查是否会改变当前问题的判断，以及实际正文是否已经解释用户要理解的关系；内部规划不能代替正文。简短而充分的解释、面向真实未知信息的观测方案、已经回答后的可选延伸均允许保留。未引入字数、术语或练习数量规则。

A further task-fit round added `capability-task-fit.mjs` as a dimension distinct from factual consistency, reusing located replacements, pre-commit verification and checkpoint recovery. It checks whether an investigation changes the current decision and whether reader-facing prose actually explains the requested relationship; internal planning cannot substitute for prose. Sufficient short answers, plans to resolve genuine unknowns and optional extensions after an answer may remain. No word-count, keyword or exercise-count rules were introduced.

六份冻结案例的实测中，取整案例里的多余规范核查和缓存案例里的“先学习、再画图”空泛回答被正确定位，并分别改成了运算解释与缓存命中因果链。短解释、规格确实未知时的必要核查、带可选后续检查的充分回答三份对照没有被误判。但先前奖励案例中较含蓄的“确认已知规格权威来源”仍被接受；不能把明确任务下的成功外推为对含蓄要求的稳定理解，也不能要求用户为了通过审查反复写排除条件。

Across six frozen cases, the live model located unnecessary specification research in the rounding example and a “study first, then draw a diagram” nonanswer in the cache example, replacing them with an arithmetic explanation and a cache-hit causal chain. Three controls—concise explanation, necessary investigation of an actually unknown specification, and a sufficient answer with an optional follow-up—were not flagged. The earlier reward case's subtler demand to confirm the authority of a given specification was still accepted. Success on explicit requests does not establish reliable interpretation of implicit needs, and users should not be made to repeat exclusions to satisfy the reviewer.

该轮 12 次真实调用约 39 秒，输入 19,925、输出 5,428 token。两份修订都已通过保存前核对并另存，但各有一次证据地址格式恢复，耗尽了原本留给保存后独立复查的评测额度。因此真实状态为已保存、独立复查未运行，不能记作完整闭环通过。源码与案例在真实运行期间保持冻结；结果位于 `artifacts/capability-evaluation/2026-12-03-task-fit-live/`。

The round used 12 real calls in about 39 seconds, with 19,925 input and 5,428 output tokens. Both revisions passed pre-commit verification and were saved separately, but each incurred an evidence-address recovery, consuming the evaluation allowance reserved for an independent post-commit check. Their live state is therefore saved with the independent recheck not run, not a completed loop. Runtime and specimens remained frozen during execution. Local results are in `artifacts/capability-evaluation/2026-12-03-task-fit-live/`.

离线修正了该地址问题：核对证据现在区分 `goal/problem/source.*` 原始条件与 `original.<target>/proposed.<target>` 新旧原文。新旧原文只能证明实际写了什么，不会被标为外部事实来源。未标版本的旧式地址只有在引文逐字且唯一匹配某一版本时才本地补全；错引、歧义及把生成内容挂到来源名下均拒绝。两条实际失败返回已零调用回放通过，未改动模型的结论或理由。这是协议修复，尚未追加真实调用完成两份独立复查。

Offline correction addressed the evidence contract: verification now distinguishes original conditions (`goal/problem/source.*`) from old and proposed text (`original.<target>/proposed.<target>`). Prose can establish what was written, not act as external factual evidence. A legacy unversioned target is completed locally only when its exact quotation uniquely matches one version; wrong, ambiguous or source-laundered quotations fail. Both observed failures replay successfully without a model call or any change to verdicts or reasons. This is a protocol repair, not a subsequent live completion of the two independent rechecks.

任务适配入口是 `scripts/evaluate-capability-task-fit.mjs`，默认只冻结计划，真实执行方式与前述入口相同。诊断会先统一输入表示，避免 JSON 字段顺序改变导致同一任务交接失败；已取得的模型诊断作为带指纹的输入复用，不能用“已通过”诊断跳过真实检查。新增协议、隔离、恢复及证据回放检查后，相关离线检查共 85 项通过；这不改变上述语义失败和未完成复查的结论。

The entry point is `scripts/evaluate-capability-task-fit.mjs`, planning only by default and using the same explicit live invocation pattern as earlier tools. Inputs are normalized before diagnosis so JSON property order does not break task handoff. Model diagnoses are reused with bound fingerprints; a supplied passing diagnosis cannot skip the real check. With protocol, isolation, recovery and evidence replay coverage, 85 related offline checks pass. This does not change the semantic miss or the incomplete live rechecks described above.


## 2026-12-03 project integration

本轮已接入理想学习树的节点面板；按需生成、保存复用、暂停恢复与局部修订使用同一执行流程。前述两份独立复查已完成。后续真实生成暴露了构造例子、局部编辑协议和审查误判；通过逐步推演及分歧复核解决。最后一次真实语义复查已通过，其引文末尾标点由严格的本地唯一匹配处理，检查点最终完成。完整证据及实验边界见 [节点短讲解交付说明](../../docs/node-study.md)。

The node panel now uses the same workflow for on-demand generation, saved reuse, pause/resume, and targeted edits. The two previously pending independent rechecks completed. Later live generation exposed example, local-edit, and false-review issues, addressed through walkthroughs and dispute adjudication. The final live semantic review passed; strictly matching terminal quotation punctuation locally allowed the checkpoint to finish. See the [delivery record](../../docs/node-study.md) for evidence and experimental limits.
