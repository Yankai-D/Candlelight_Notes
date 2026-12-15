# 知识导读与学习主线 / Knowledge guides and learning routes

本文记录理想学习树内的导读与路线实现。新的独立阅读入口及其内容协议见 [知识体系阅读](knowledge-atlas.md)；它保留已有树，不继续依赖递归展开到论文末端来交付解释。

This document records guides and routes within ideal learning trees. See [the independent knowledge-system reader](knowledge-atlas.md) for the new entry and content protocol. It preserves existing trees and delivers explanations without requiring recursive navigation to paper leaves.

## 当前生成方式 / Current generation flow

项目源码中新建和主动重建的树使用 `knowledge-2026-12-04.1`：目标与知识骨架 → 完整总览、全部主干解释与知识关系 → 承接上层问题的节点解释和资料核对 → 建议学习顺序 → 内容与衔接审查。路线是知识体系的派生视图，不再以减少节点或阶段数作为质量目标。首次构建就保存浅层解释；查看总览、主干、节点及关系不调用模型，进一步追问才使用已有的持久化讲解流程。

New and explicitly rebuilt trees in the project source use `knowledge-2026-12-04.1`: goals and structure → overview, every branch explanation, and relationships → deeper node explanations and source matching → suggested learning order → content and continuity review. The route is derived from the knowledge system; fewer nodes or stages are not quality targets. Shallow explanations are saved during construction. Browsing them makes no model calls; additional questions use the existing durable explanation workflow.

总览与主干一次规划共享概念和分工；节点生成接收真实保存的上层解释、相邻分支和关系。关系区分前置、替代、互补、延伸，其中仅前置限制学习顺序。导读的来源引用绑定实际摘录编号，引用存在不代表内容已经证明正确。总览、全部主干和根知识节点的正文进入全局审查；更深节点只在该次审查中检查问题与父层的衔接，不宣称所有深层推导已验证。正文使用与笔记一致的 Markdown/数学编译器。

The overview and branches share a concept plan. Node generation receives saved upper-level explanations, neighboring branches, and relationships. Prerequisites, alternatives, complements, and extensions are distinct; only prerequisites constrain order. Guide references bind to retrieved excerpt IDs, which establish provenance rather than correctness. Global review reads the overview, all branch guides, and root knowledge-node prose; for deeper nodes it checks question continuity, not every derivation. Rendering uses the same Markdown and math compiler as notes.

审查问题分别定位导读、节点或路线。路线事实核对不能撤销导读问题；导读单独修订时保留正确节点和资料，随后复核改变的解释，即使派生路线没有变化。有效导读先落盘，后续中断不要求重新生成。旧树打开时不转换；旧版未完成任务继续原有内容模式，主动重建才进入新模式。没有新增产品调用次数限制。

Review findings target the guide, nodes, or route separately. Route audit cannot dismiss guide findings. Guide-only repairs preserve accepted nodes and sources and trigger a recheck even when the derived route stays unchanged. Accepted guides are checkpointed before expansion. Historical trees are not converted on open; unfinished legacy jobs retain their content mode until explicit rebuild. No new product call quota was added.

本轮验证使用模拟模型与隔离浏览器：覆盖解释生成顺序、共享上下文、无额外调用的浏览、局部修订、重启续作、伪造引用、关系校验和旧版本兼容。没有运行真实模型的新版教学质量评测。`scripts/evaluate-ideal-tree.mjs` 已增加浅读收益、逐层承接和关系准确性的人审标准；下述 49 次 RL 调用属于之前的路线版本，不能作为新版导读效果证据。

This round uses mocked models and an isolated browser to check generation order, shared context, call-free browsing, scoped repairs, restart recovery, fabricated citations, relationship checks, and legacy compatibility. The new teaching content has not undergone live-model evaluation. `scripts/evaluate-ideal-tree.mjs` adds human-review criteria for shallow understanding, progressive depth, and relationship accuracy. The 49 RL calls described below concern the previous route version, not the new guide's effectiveness.

## 原学习主线实现记录 / Earlier route implementation

本轮只修改项目源码。新建、显式重建采用 `route-2026-12-03.1`，打开已完成的历史学习树不会自动补生成或消耗调用。安装版没有在本轮替换。

This change applies to project source. New and explicitly rebuilt trees use `route-2026-12-03.1`. Opening a completed historical tree does not trigger generation or model usage. The installed release was not replaced in this round.

## 实际行为 / Behavior

目标约定与骨架先明确起点、取舍和真正必要的依赖。节点展开与资料匹配后，`route` 阶段把一个问题涉及的知识、阅读和应用合为学习阶段，引用已有节点和实际资料。`also` 是可展开的相关细节，不是需要全部提交的作业列表。主线明确优先内容、阅读范围、衔接理由和继续学习的标准；前端直接定位节点并提供上下阶段导航。

The contract and outline establish starting assumptions, trade-offs, and necessary dependencies. After node expansion and source matching, the `route` stage groups related knowledge, reading, and application around a problem, referencing existing nodes and retrieved sources. `also` identifies expandable details rather than mandatory assignments. Each stage specifies priorities, reading scope, connections, and readiness; the UI navigates directly to the corresponding nodes and adjacent stages.

分支目标不再是排他的标签：一个算法实现可以同时服务理解与评估。未知目标仍拒绝。已证明属于先修分支的节点引用被编译为显式跨分支依赖；候选地址和检索提示在工具边界规范化，不重写教学内容。主线批量检查引用、来源归属、先修顺序和目标覆盖；这些是可执行性检查，不是教学质量评分。

Branch goals are no longer exclusive labels: implementing a method may also support understanding and evaluation. Unknown goals still fail. Proven prerequisite references compile into explicit cross-branch dependencies; discovery hints and candidate URLs are normalized at the tool boundary without rewriting learning content. Route checks report reference, provenance, dependency-order, and coverage problems together. These establish operational validity, not educational quality.

审查以最终选择的主线为范围，不把目录里的每项练习重新变成必做。重要意见通过独立 `route-audit` 核对是否与实际安排一致：确认后才修改，误判撤回，不能确认的意见保留为建议。跨阶段冲突只修主线并复查，遇到相同或循环版本保留最后审查过的规划与未解决意见。检查点保存全部阶段，重启复用已接受结果；补查来源不改已匹配资料或重写主线。这里没有新增产品调用次数上限。

Reviews assess the selected route rather than treating every catalogue exercise as compulsory. Independent `route-audit` checks important criticisms against the actual plan: confirmed issues can trigger revision, false criticisms are withdrawn, and uncertain ones remain suggestions. Cross-stage conflicts revise only the route before rechecking. Repeated or cycling versions preserve the last reviewed plan and unresolved issues. Checkpoints survive restart, and source supplementation preserves matched readings and the route. No new product-wide call quota is introduced.

## 验证与边界 / Verification and limits

离线回归覆盖主线合并、跨分支依赖、伪造来源、局部修订、审查误判、修订后的新冲突、复查中断恢复、旧版本兼容与补查保留。浏览器使用隔离资料库与模拟 API，检查实际节点定位、阶段内细节、前后导航，以及桌面和手机布局。生产构建通过，保留原有大 chunk 提示。

Offline regressions cover grouped stages, cross-branch prerequisites, invented sources, scoped revision, false criticism, newly exposed conflicts, interrupted rechecks, historical compatibility, and source preservation. Browser checks use an isolated library and mocked APIs to verify actual node navigation, related details, previous/next navigation, and desktop/mobile layouts. Production builds pass with the existing large-chunk warning.

公开 RL 案例使用虚构本科画像和空资料库，共经历 49 次实际模型请求，包括开发期间失败、恢复与复核，并非一次干净运行的成本。中途人工审阅指出重复作业和概念混同，记录在 `evals/ideal-planning/rl-observed-review.json`；后续从检查点继续。最终保存 6 个阶段，事实核对撤回一条不成立的重要批评，仍保留 4 条建议。此例验证了规划和修订链路，不证明普遍规划质量、学习收益或成本优势。

The public RL case uses a synthetic undergraduate profile and an empty library. It made 49 real model requests across development failures, recovery, and rechecks—not the cost of a clean run. Human review identified redundant assignments and a conceptual conflation, recorded in `evals/ideal-planning/rl-observed-review.json`; later work resumed checkpoints. The final saved route has six stages; factual audit dismissed one unsupported important criticism and retained four suggestions. This case demonstrates orchestration and revision, not general planning quality, learning gains, or a cost advantage.

实测正文在 `artifacts/ideal-planning/2026-12-03-rl-live/review.html`，完整状态与用量在同目录。记录包含公开资料来源，未读取或发送个人资料库。复用命令先运行 `node scripts/evaluate-ideal-planning.mjs` 查看输入；`--live` 才会调用模型，评测额度只用于独立脚本。

The actual generated route is in `artifacts/ideal-planning/2026-12-03-rl-live/review.html`, alongside state and usage records. Source attribution is retained, and no personal library was read or sent. Run `node scripts/evaluate-ideal-planning.mjs` to inspect the input; only `--live` calls a model. Evaluation allowances apply solely to this standalone script.
