# 进阶分析与评估

在需要多语言解析、增量复用、中文符号映射、受众导览或学习评估时读取。所有 runner 路径仍从安装的 Skill 位置解析，输入和输出相对目标项目。

## 多语言与缓存

- 默认 builtin 仅对完整 JS/TS 快照绑定，其他语言不猜调用。
- 显式 `scan . --engine graphify --graphify-root <受信安装目录> --python <已有环境> --cache <缓存目录> -o <材料>` 增加 Python/Rust/C#/Go/Java AST。已验证 Graphify 0.9.105，其他版本先运行项目专项验收；不自动安装环境。JS/TS 保持内置解析。
- 只传入选定完整快照，片段/未选依赖不交给外部引擎。隔离语言域，不通过同名猜跨语言 FFI；宏、反射、运行分派须人工查证。检查语法失败、缺包、未解析端点和覆盖诊断，不把省略当不存在。
- `--cache` 也适用于 builtin。JS/TS 重绑变动依赖组件；Graphify 对变动语言域保守重绑，其他语言复用。新增、删除、重命名只按本轮选择组装，不把历史缓存实体并回图。不自动重写解释/hash；旧图文仍须 impact → 补读 → 更新草稿 → 新目录 finalize。
- 缓存含解析线索，按本地源码材料保管；损坏时明确清理重扫。Graphify 固定工作目录占用时不并发覆盖；确认进程已退出后再清理遗留目录。

中文检索使用显式词表，例如 `{"合并请求":["loadSingleflight"]}`，通过 `search ... --query 合并请求 --vocabulary <词表文件>`。展开词必须来自当前图的实际词汇，结果公开 expansion 与同名候选；不自动选第一项。query 多词仍为 AND，各词备选为 OR。核对节点后才 context/plan --nodes，不宣称使用 embedding 或通用语义搜索。

## 语义导览

先从来源确认用户任务和职责，分别编写结构、业务、机制视角，不用目录名充当业务事实。`tour --draft <草稿> -o <材料>` 合并 `{steps:[...]}`，每步沿用 id/title/description/nodeIds/sourceRefs，可关联 conceptId，并增加：

```json
{
  "learning": {
    "view": "mechanism",
    "audience": "experienced",
    "question": "失败后状态如何释放？",
    "diagramIds": ["actual-diagram-id"],
    "prerequisites": [],
    "example": "首次失败后再读同一 Key。",
    "checkpoint": "指出清理路径及它没有提供的保证。"
  }
}
```

必须提供精确来源、至少一张已有图、有效知识点前置。view 为 structure/business/mechanism，audience 为 all/newcomer/experienced。已有 ID 默认拒绝，明确更新才 --replace。入门强调职责和数据传递，深入强调前提、异常与取舍；实际路径、例子和检查点须不同。`plan --audience` 检查范围/省略，`guide/finalize --audience` 把对应导览写入成品。没有语义导览时计划仍是结构候选，需要创作，不冒充已理解业务。

## 机制、任务与评估

lesson 的可选 mechanism 包含：problem；claims（id/statement/basis/sourceRefs/limitation，basis 为 source/inference/observation）；counterexample（condition/prediction/reason）；transferQuestionIds（引用显式 kind=transfer 题）；validation（method/result/limitation，method 为 source-review/project-test/teaching-model）。教学模型验证需关联已支持 experiment。来源会进入 context、impact 与指南；字段通过不等于断言为真。完整 Schema 由安装运行时 docs/ahatrace.schema.json 提供。

题目 kind 可为 recall/transfer，未标记旧题按理解题。开放 tasks 每项包含 id、kind=understanding/transfer、prompt、expectedOutcome、rubric（id/criterion）。设计真实链路分析、反例时间线或改动产物任务，评分项必须可观察，不能以主观赞词评分。

- `assess <材料> --phase pre|post|transfer -o <任务包>` 输出无答案题与 responseTemplate；不把材料的参考答案一并交给参与者。
- 真实记录填写唯一 id、匿名 participant、actor=human/agent/fixture、materialFingerprint、startedAt/finishedAt、answers（questionId/choice，从0计数）。开放任务 taskResponses 附 response、reviewer、evidence（相对 path/sha256）及每个 criterionId 的 passed/reason。
- `score <材料> --draft <单条记录> --evidence-root <产物根目录>` 核验指纹并复算；`evaluate ... --draft <原始记录数组>` 输出逐人配对的正确率、耗时差与迁移表现。不能用已计算分数替代原始记录。
- 不代填真人答案、时间或评分。产物 hash 只证明当前字节，语义评分由记录者负责；工具不执行产物。缺阶段、错指纹、漏题或重复记录须处理后再交付。
- 没有真人数据时保持零真人与 learningEffect=unverified。机器/夹具验收只证明功能链路；前后测重复作答和无随机对照限制必须随报告说明，不将分数差称为因果收益。

## 成品语义与视觉复核

先对已生成包执行 review-template，核对每张 SVG/PNG、指南和原始来源，再填表。reviewer 包含实际 id 与 actor=agent/human；reviewedAt 为实际 ISO UTC 时间，limitation 写明自查、静态范围、未验证运行行为等边界。每张图 checks 的 mainPath/exceptions/sources/readability 各有 result 与 evidence，写具体结论、行号或实际图中对象，不能只写“通过”。只有 exceptions/sources 可在理由充分时填 not-applicable；主链路与可读性必须实际检查。任一 failed 应先修正材料再生成新表。

模板保存本次 materialHash 和 artifacts，不能移用其他版本。review <包目录> --draft <表.json> -o <新目录> 生成包含 review.json 的新包，保留原包；check 会复核指纹、逐图覆盖和状态一致性。Agent 复核通过不等于真人、独立专家或学习效果验证，未签名记录不证明复核者身份。
