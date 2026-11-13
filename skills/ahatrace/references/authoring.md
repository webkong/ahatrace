# 材料与命令契约

仅在需要保存讲解、处理范围或扩展参数时读取。`<runner>` 指 Skill 目录内 `scripts/ahatrace.mjs` 的绝对路径。

## 输入、查询与输出

- scan 的输入是根目录；不传 --source 时扫描该目录，遍历跳过隐藏项、软链接、依赖/构建目录，支持的扩展名由 CLI 控制。根目录本身可以位于隐藏创作目录内。--max-files 默认为 150，--max-bytes 默认为 6291456；均接受非负安全整数，0 取消对应预算。500 来源、2000 节点、8000 关系与 8 MiB JSON 契约上限仍有效；超限按模块拆分，不静默截断。warnings 区分候选/读取/跳过文件、来源快照数与实际正文预算。
- scan 可重复 --source 选择相对文件、目录或 file.ts:20-60（闭区间）；路径相对同一扫描根目录，不能绝对、包含上级目录或经过软链接，不支持 glob、不自动补入未选依赖。显式文件可读配置、隐藏项和依赖文本；目录遍历规则不变。重复文件去重，整文件优先，相交/相邻行段合并，每文件最多 30 个片段。无效或不可读取的显式文件明确失败，保留已有输出。每份来源限 80000 字节，片段原文件限 8 MiB；片段保留真实 startLine/endLine、换行与 excerpt hash，同文件共享文件节点和 sourceRefs，不解析片段符号/调用。核验与 finalize 的 --repo-root 仍指统一扫描根目录。
- import 接受知因、UA、Graphify JSON；validate 验证完整材料。单份输入最多 8 MiB。
- impact --repo-root 复用来源核验并计算复核范围，默认传播直接来源到知识点/前置依赖、导览和图解/图内对象；--include-callers 另回溯静态入口及直接受影响关系的端点。basis 为 source/reference/structure，triggerStatus/triggerSourceIds 属于触发来源，via 仅是一条关联依据，不宣称对象错误。报告先完整传播，再按 --limit 1–200 展示（默认 50），summary/truncated 保留省略信息；异常未引用来源与歧义关系明确报告。成功报告即使需要复核也返回 0；缺根目录、无效输入/参数返回非零并保留已有输出。它不改写正文、hash 或图解，不做语义判定/增量重建。补读并修改草稿后重新 finalize 到新目录。
- impact 默认没有源码正文。--include-diff 在 sources[].diff 返回 unchanged/compared/unavailable；需用保留正文且 hash 匹配的本地创作材料，不能从去正文成品恢复历史。compared.hunks 的 before/after 含 startLine、lineCount、text、truncated，零行数为插入/删除锚点；片段固定原行号窗口，不重定位。precision: coarse 表示超过 1000000 行对齐单元预算后，公共首尾间整体替换，并非最小修改量。单侧输入最多 160000 字符，每来源最多 20 块、3000 字符正文，全报告正文最多 24000 字符，totalHunks/omittedHunks/truncated 公开省略；预算耗尽仍保留已展示块的位置。缺基线、读取失败等通过 reason 说明，不能把 unavailable 或被省略部分当作未变化，也不能用差异过滤复核对象。报告含源码时保留本地。
- search --query 按 ID/原始 ID、名称、来源路径、标签、职责与语言说明作词面排序，返回逐词 signals、score、totalMatches/truncated 和裁剪前同名 ambiguities。空格分词需全部匹配，限 300 字符/12 个去重词；不支持正则或语义搜索。结果默认 12、--limit 1–50。显式 --include-source 才检索已保存正文，尊重节点 sourceRefs 范围并返回 sources[].snippets 的真实行号、UTF-16 列号（1 起，结束列不含）及 hitColumn。每词每来源取范围内首个命中；每结果每来源最多 3 个窗口，每窗口最多 600 字符，同来源在响应内合计 3000、全局 24000 字符，省略/截断/缺正文明确报告。正文搜索不访问本地文件，核验新鲜度仍用 verify-sources。分数不是正确概率；同名用路径核对后再将明确 nodeId 传给 context/plan。无匹配或非法参数失败，旧输出保留。
- context 可选 `--query`、`--nodes id,id`、`--from id --to id` 三种互斥范围，按是否提供判定，空值不能绕过；不指定时选前 12 个节点，允许空知识材料的概览。`--limit` 为 1–50；空白/无匹配查询、空/无效节点、空/不可达/过长路径明确失败并保留旧输出；节点按首次出现去重。scope 给出 mode、selectedNodeIds、omittedNodeIds、选中子图的 matchedEdges/returnedEdges/omittedEdgeIds，顶层 matchedNodes 是裁剪前候选数，truncated 表示节点/关系省略；scope.ambiguities 在裁剪前列出同名 label/nodeIds，不能将返回一个节点当作已消歧，需用 search 核对再 --nodes。diagnostics 提醒多候选与省略。相关图解同时按整图 nodeIds/conceptIds 和图内 projectNodeId 匹配，返回完整图解与证据；范围报告不保证语义完整。
- context 默认仅含来源元数据。`--include-source` 按所选节点、范围内关系、相关知识点及图解各层 sourceRefs 提取已保存快照，相交/相邻范围合并；无引用才取快照开头。sources[].selection 为 references/file-start，requestedRanges 是请求范围，snippets 带真实 line/endLine、UTF-16 column/endColumn（1 起，结束列不含）、text 与局部 truncated。兼容 excerpt 用 `\n…\n` 分隔不连续段；每来源最多 3000、总计 24000 字符，分隔符也计预算。来源 truncated 表示请求证据未完整提供；omittedRanges 区分 missing-content、outside-snapshot、budget（可为部分行），需补读，不能据此推断实现完整。默认不读当前文件，新鲜度另行核验。最多输出 200 条范围内关系；顶层 truncated 只表示节点/关系裁剪。
- plan 可附 `--query` 或 `--nodes id,id`（互斥）限定锚点，分别追踪锚点的依赖和调用入口，不扩展入口的无关依赖。关键词复用 context 的名称、摘要与职责层匹配，`--question` 只提供任务描述。无匹配、非法节点或超过 50 个锚点直接失败，已有输出保留；多个匹配保留并提示消歧。默认新手最多 8 步、熟练读者 6 步，`--limit 1–50` 可调整。步骤携带节点已有的 sourceRefs；scope 返回锚点、结构相关节点、已安排数量、省略节点、truncated 与歧义关系 ID。聚合步骤按节点及来源引用上限拆分。结构相关不保证问题已完整回答，省略或歧义需补读源码。
- impact、search、context、simulate、markdown 默认 stdout，也支持 `-o`。stdout 为单个 JSON 或 Markdown，没有混入成功日志。
- `markdown` 和 `export` 均支持 `--concept id` 或 `--nodes id,id`，两者互斥。概念会附带必要前置；nodes 表示节点子图，本身不保证顺序构成有向路径。
- guide/finalize 同样支持 --concept 或 --nodes，空值/同时提供明确失败；必须传完整 Project，不用 context 结果冒充材料。显式范围默认 focused、无范围默认 project，可用 --mode project 继续要求三类图；无相关图不发布。保留完整图解和必要前置，整图必需引用不全则省略；仅图内 projectNodeId 关联也能保留整图，范围外可选项目链接移除但证据保留。局部包附 scope.json，kind/conceptId/requestedNodeIds 与各类 includedIds/omittedIds 记录实际范围，随图文一起纳入收据指纹；guide.md 注明局部边界。先校验整份输入，再仅核验范围保留的来源，图解/前置证据过期仍阻断；范围外未核验不等于未变化。guide 无浏览器兼容路径和默认去正文行为不变。
- Markdown/HTML 默认移除来源正文，保留讲解、来源路径与 hash。`--include-source` 会附带范围内完整正文。
- guide/finalize 对保留概念显式关联的内置 experiment 自动生成 experiments.json（同模型去重），指南附固定单变量对照的参数、指标、结论、完整假设与复算命令。singleflight 只变 enabled，retry 只变 idempotent，ttl 固定 seed=42 只变 jitter；无模型则 skipped。check 复算完整结果并核对材料身份/概念绑定与可见结果区，旧无实验报告包仍兼容。报告未运行目标代码，不是项目测试或生产性能；需要其他参数时另用 simulate，不自动覆盖成品。
- 单文件输出原子替换；输入、参数、引用或生成失败时旧输出保留。更新同 ID 讲解需要 `lesson --replace`。finalize 统一验收并附 verification.json，check 除文件指纹还核对每张图的独立图片引用及引用文件是否纳入收据，围栏代码块/注释不算配图；有 scope.json 时核对保留 ID 与材料一致、清单不重复/交叉、请求范围和图型模式有效。重新计算指纹不能掩盖这些结构矛盾；未签名收据不证明语义、防伪或省略 ID 的原始归属。guide 保留无需浏览器的兼容路径，收据明确跳过实际字形检查。图文包只写新目录，已有目录拒绝覆盖；图解字段与实际渲染验收见 [图解契约](visual-authoring.md)。

## 当前 Agent 编写讲解

先读取 context 和实际来源，再生成草稿；不把 JSON 写作委托给另一个模型接口。草稿是一个完整 Concept 外加 `nodeIds`，示例：

```json
{
  "id": "lesson:shared-promise",
  "title": "为什么共享同一个 Promise 能合并回源？",
  "summary": "同一进程内，用 Key 对应的在途 Promise 让多个调用者等待同一次查询。",
  "goal": "能说明它的合并条件与进程边界。",
  "prerequisites": [],
  "misconception": "进程内 Map 不能保证多个进程全局只查询一次。",
  "explanation": [
    {
      "title": "先检查在途任务",
      "body": "根据实际读取的源码描述检查、登记和清理顺序，引用真实路径与行号；不要照抄此占位说明作为事实。"
    }
  ],
  "experiment": "singleflight",
  "sourceIds": ["s:0"],
  "nodeIds": ["file:cache.ts"],
  "questions": [
    {
      "id": "lesson:shared-promise:q1",
      "prompt": "四个独立进程使用各自的 Map，能保证合计只回源一次吗？",
      "options": ["能", "不能"],
      "answer": 1,
      "explanation": "各进程拥有独立内存，合并只在各自进程内发生。"
    }
  ]
}
```

sourceIds/nodeIds 由实际 context 获取。Concept 可附 sourceRefs=[{sourceId,line,endLine?}] 精确引用；Source 的 hashScope 为 file 或 excerpt，片段必须保留真实 startLine/endLine。分享移除正文后，仍靠范围与 hash 核验片段。verify-sources --repo-root 返回 current/stale/unverified 及受影响对象，不能把字节一致当作断言语义已核实。id、题目 id 在材料内唯一；前置必须存在且无环；答案从 0 开始。实验可省略，只接受现有三种。未知顶层草稿字段拒绝；完整契约由运行时校验。没有来源时允许空 sourceIds，但工具会补充未核实警告，不能伪造来源 ID。

lesson 将新概念关联到 nodeIds 指定的节点。替换时保留其他概念，按新 nodeIds 更新这个概念的关联。随后对完整 Project 校验，包含题目、来源、前置和导览引用。

只有通用概念且无仓库材料时，Agent 可直接写 Project JSON：`schemaVersion: 1`、唯一 id、title、description、revision（如 authored-v1）、ISO createdAt、`sourceKind: authored`、sources/nodes/edges/tour 数组、concepts 和 warnings。concepts 中不带 nodeIds。无来源时明确标记，再运行 validate；需要主题来源时向用户取得或在其授权范围内检索，不拿自行编写的解释充当独立证明。

## 实验参数

| 模型         | 参数（省略则采用默认值）                                                                  | 关键边界                                               |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| singleflight | concurrency=12（1–100），duration=120（10–1000 ms），enabled=true                         | 单进程、同 Key、同时到达、成功回源                     |
| retry        | attempts=3（1–5），timeout=200（50–1000 ms），latency=450（20–2000 ms），idempotent=false | 服务端立即提交，延迟的是响应；幂等是假定持久、原子去重 |
| ttl          | keys=200（10–1000），jitter=10（0–30 秒），seed=42（1–2147483646）                        | 基础 TTL 60 秒，每 Key 到期当秒访问一次；只分散峰值    |

数值要求范围内整数，布尔值必须是真正 JSON boolean；未知参数、非有限数值或未知模型直接失败。重复使用同样参数可得到同样结果。
