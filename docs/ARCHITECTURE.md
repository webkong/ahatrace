# 架构与数据契约

## 1. 模块边界

```text
src/core      数据校验、导入适配、图查询、实验模型、分享范围与安全内嵌
src/node      本地扫描、文件原子输出、可选模型接口、CLI
src/features  地图、导览、知识点、来源、实验、题目与通用界面
src/app       功能组合、导入/导出、主题、项目与本地进度状态
src/content   内置知识点内容
examples      教学源文件、文档与 JSON 输入快照
scripts       样例、Schema 和单文件交付生成
tests         核心/Node 测试及浏览器验收
docs          架构、使用、测试方法和精选截图
skills/ahatrace 当前 Agent 工作流、创作参考与跨目录命令启动器
```

`features → core`、`app → features/core`、`node → core`。浏览器构建不依赖 `node`，`core` 不依赖 React 和 Node。项目唯一开发规则见根目录 `AGENTS.md`。

Skill 是产品主入口：它通过跨目录启动器调用 Node CLI，由当前 Agent 完成源码阅读和讲解，不默认调用独立模型适配器。`context.ts` 拥有有来源的范围上下文，`source-context.ts` 拥有按证据行段提取快照和正文预算，`lesson.ts` 拥有草稿合并，`markdown.ts` 拥有学习文档，`simulation.ts` 拥有实验参数边界；这些能力均在 core，复用 Project 契约、图查询和实验纯函数。CLI 仅负责参数与文件，React 阅读器是按需展示层。

## 2. 数据流

```mermaid
flowchart LR
  Q[用户在当前 Agent 提问] --> K[知因 Skill]
  K --> S
  K --> Ctx[范围上下文与来源]
  Ctx --> Write[当前 Agent 编写讲解]
  Write --> V
  R[本地源文件 / Markdown] --> S[Node 静态扫描]
  G[外部图谱 JSON] --> I[字段适配]
  J[作者材料 JSON] --> V[运行时校验]
  S --> V
  I --> V
  V --> P[Project v1]
  P --> U[地图 / 导览 / 讲解 / 来源]
  P --> E[预置确定性实验与题目]
  P --> A[显式 AI 创作]
  A --> V
  P --> C[分享范围裁剪]
  C --> D[图解布局与 SVG 渲染]
  D --> F[finalize 来源与实际字形检查]
  F --> M[guide.md + diagrams + JSON + verification.json]
  C --> T[兼容文字快照 / 对话]
  C --> H[单文件 HTML / JSON]
```

模型输出重新校验后才能落盘。浏览器文件和粘贴输入也走同一校验链。图谱/讲解数据不作为代码执行。

## 3. Project v1

`src/core/project.ts` 是契约的权威实现，`docs/ahatrace.schema.json` 是它生成的编辑器辅助格式。

| 实体     | 关键字段与语义                                                                                |
| -------- | --------------------------------------------------------------------------------------------- |
| Project  | `schemaVersion: 1`、`id`、标题、描述、版本、创建时间、来源类型                                |
| Source   | 相对路径、语言、正文、SHA256、startLine/endLine、hashScope、originalPath、可选 HTTP(S) 链接   |
| Node     | ID、标签、类型、层、摘要、来源引用、概念引用、可选上游原始 ID、tags/languageNotes、sourceRefs |
| Edge     | 起点、终点、关系类型、`extracted/inferred/ambiguous`、来源引用、解释                          |
| Concept  | 目标、摘要、前置、误区、分段解释、可选实验种类、来源、题目                                    |
| Diagram  | 问题、结论、详解、图类型、证据、来源/知识点引用、语义节点、关系、边界与主链路                 |
| Question | 全项目唯一 ID、题干、2–6 个选项、从 0 开始的正确答案索引、解释                                |
| Tour     | 步骤 ID、标题、说明、节点引用、可选概念引用、languageLesson、sourceRefs                       |
| Warning  | 本材料的局限、未核验内容、生成/导出说明                                                       |

### 约束

- 单份 JSON 输入上限 8 MiB；最多 500 来源、2000 节点、8000 关系、100 概念和 100 导览步骤。
- 各类实体 ID 唯一，题目 ID 在全项目唯一；所有来源、节点、概念引用必须存在。
- 前置概念有向无环，答案索引必须落在选项范围内。
- 来源路径不允许绝对路径或上级目录段；链接仅允许无内嵌凭证的 HTTP(S)。
- JSON Schema 不表达引用完整性、循环和全部安全细节，最终始终运行 `validateProject`。

### 身份与版本

扫描器以来源内容 hash 组合生成材料 ID；每个文件保留 SHA256。Git revision 可获得时保留，存在未提交改动时增加 `+working-tree`；无 Git 时标记 `unversioned`。这些是快照，没有自动拉取；scan --cache 可复用解析事实并重建扫描材料，不能自动更新讲解/图解。verify-sources 比较当前文件与快照，给出 current/stale/unverified 及直接使用对象，impact 再追踪内容引用和可选静态入口。它们检查字节、行号与已存关系，不证明语义。

外部图谱在导入时生成本地 `n:索引` ID，同时在 `originalId` 保留上游 ID。不会合并两个导出图，也不会根据同名标签猜测节点等价。来源绝对路径转换为带索引的展示路径，不自动访问本机对应文件。

学习进度使用材料 ID、版本、节点和概念内容计算本地 fingerprint，避免不同内容轻易复用旧答题状态。它不是密码学摘要，也不承担数据完整性证明。

## 4. 扫描器

扫描只读取文本、解析 AST 和查询 Git 元数据，不安装依赖、不导入或执行目标代码。`node/scan-sources.ts` 拥有选择、遍历、范围合并、读取与资源预算；`node/js-ts-analysis.ts` 拥有 JS/TS 内存语法、符号绑定和静态关系；`node/scanner.ts` 组装文件/符号节点、诊断、Git 元数据和材料边界，CLI 仅适配参数。默认按排序后的目录遍历，跳过隐藏项、依赖/构建目录和软链接；不读取 `.gitignore` 作为忽略规则。

JS/TS 识别顶层 function/class/interface、变量直接初始化的箭头/函数表达式（包括 async、括号和类型包装），以及匿名默认函数/箭头/类。变量符号沿用 `symbol:相对路径:变量名`；具名默认声明保留真实名字，匿名默认入口为 `symbol:相对路径:default`。同文件重载和 interface 声明合并共用节点，函数实现来源优先。成员方法不创建独立符号，嵌套实现的调用归并到所在顶层符号，不能解释为顶层函数立即执行了回调。

内存 CompilerHost 只接受已选完整 JS/TS 快照，不回退到文件系统，不读取目标 tsconfig、外部库或 npm 类型。相对模块在已选路径中作有限扩展名/index 解析，支持 .js→.ts/.tsx、.mjs→.mts 和 .cjs→.cts；片段仅能参与文件级依赖。通过 TypeScript 符号绑定追踪默认/具名导入、显式别名及重导出；标识符调用必须绑定到支持的值声明，局部参数、变量、块作用域或 catch 遮蔽不会误连到同名导入，不跨脚本猜测全局环境。符号绑定及过滤少量冲突/类型专用诊断不等于完成目标工程类型检查。

语法损坏文件只保留来源/文件节点，诊断给出首个错误行号，其他文件仍可引用其文件节点。导出或声明冲突给出诊断，保守停止经该模块及其依赖方推断导入调用，不采用编译器的第一个候选；显式消歧后可重新解析。类型专用值调用、未选模块及不能绑定的导入调用均有诊断。调用边始终为 inferred，保留调用位置；同关系最多 40 个精确引用，超限公开省略。没有路径别名、完整模块解析、CommonJS require、运行时注入、动态导入链、成员分派、包装器识别或跨语言调用解析。其他语言和 Markdown 保留来源快照及文件/文档节点。

默认候选预算为 150、正文预算为 6 MiB，由 ScanOptions 的 maxFiles/maxBytes 配置，CLI 通过 --max-files/--max-bytes 适配；0 取消对应预算。单份来源 80000 字节、目录深度 12 仍有效，Project 来源/节点/关系/JSON 上限不改变；扫描完成前检查格式化 JSON 的可读性。超出文件数或合计预算会失败，目录发现的大文件和含 NUL 的二进制文件跳过并记录。空目录、无支持扩展名，或所有候选文件被跳过时返回错误，不生成空材料。

ScanOptions.sources（CLI 可重复 --source）在统一根目录内选择文件、目录或 `path:start-end`，逐层拒绝软链接、绝对/上级路径；不做 glob 或依赖扩展。显式文件可选择隐藏项、配置及依赖文本，不可读取时失败；目录仍沿用默认遍历规则。候选按唯一路径计数，整文件优先，重叠/相邻行段合并，每文件最多 30 份来源。片段原文件限 8 MiB，按实际行号与换行生成 excerpt hash；多个片段共享文件节点并绑定 sourceRefs，不对片段解析 AST。整文件导入只连接已选文件，不能由缺失关系推导不存在依赖。覆盖统计分别报告文件数、快照数与正文用量。

## 5. 图查询与展示

搜索使用标签、职责和层信息进行大小写归一化的关键词匹配。有向路径用 BFS，不把边反向理解；它是图上可达性，不能证明某次请求真实经过该链路。

`core/search.ts` 的 searchProject 为 Agent 提供独立的可解释词面检索，不改变地图/context/plan 既有的关键词选择语义。各词需匹配名称、ID/原始 ID、路径、标签、摘要、层或语言说明；按最佳字段匹配计分，同分以 ID 稳定排序。返回匹配理由、完整匹配数、省略标记和裁剪前的同名候选，调用方用核对后的 nodeId 显式进入 context/plan。未匹配直接失败，不回退到默认节点。

显式 includeSource 才建立请求内的正文命中索引，按 Source.startLine/endLine 还原实际行号，并用节点 sourceRefs 限定来源范围。只检索已保存且与节点关联的快照；无正文的来源单独报告，不访问文件系统或模型。命中窗口带实际 UTF-16 行列、局部截断与省略信息，按同一来源合计 3000 字符、整次响应 24000 字符限制。检索输出是局部上下文，不作为 Project 写回或替代来源新鲜度/语义检查；分数不是概率。CLI 只适配 query、limit、include-source 与原子输出。

地图采用确定性三列布局，样例使用明确的教学位置；没有力导向后台计算。默认隐藏 `contains` 关系的子节点，全部模式显示所有类型。一次绘制前 48 个匹配节点，搜索与路径仍使用全量数据。地图、长代码在自身区域内滚动。

### 语义图解

文件关系地图与教学图解分别服务检索和理解。Diagram 由当前 Agent 阅读依据后创作，使用 architecture/flow/mechanism 阅读角色，按内容选 architecture/flow/sequence/state/comparison 绘制形式。旧 v1 缺少 diagrams 时默认空数组。

`diagram-schema.ts` 拥有结构与引用契约；`diagram-layout.ts` 拥有文字测量、节点/分组几何、端口、带距离与转弯代价的正交路由和关系标签定位；`diagram-svg.ts` 只生成受控 SVG。自由构图 pos/width 由作者按主链路安排；旧 lane/rank 仍可读取。节点语义类型决定颜色与符号，不能靠配色替代关系。标签留在关系附近，空间不足或节点碰撞会明确失败。

`applyDiagrams` 合并并重验 Project，重复 ID 须显式替换。context 返回相关图解，范围裁剪仅保留引用完整的图解及图专属来源。DiagramReader 复用内置渲染器，提供切图、SVG 下载、来源定位及 steps 与对象的双向聚焦，键盘可选步骤，窄屏在图框内滚动。

`src/node/guide.ts` 拥有统一 contract → evidence → render → browser → references → publish 管线。finalize 使用 node/evidence.ts 核验当前文件、node/svg-check.ts 在无网络无脚本的已有 Chromium 中检查实际字形；任一阶段失败不发布。verification.json 绑定材料与 SVG/PNG/Markdown 指纹，check 检查后续变化。收据不签名，visualReview 未请求时为 not-requested；显式 review 创建绑定成品指纹的新包并保留实际 reviewer 身份类型。guide 是兼容入口，未请求的浏览器/来源检查明确 skipped。完整项目至少有架构、流程、机制；focused 至少一张。

`core/guide-references.ts` 拥有图片标题转义与受控 Markdown 的独立配图引用校验，跳过围栏代码块和 HTML 注释；每张图须有 SVG 或 PNG 引用，实际引用文件须在收据中，不能仅凭另一个格式的文件存在通过。`core/scope-report.ts` 拥有范围清单的结构、唯一性、集合一致性与请求/图型模式校验。Node 的生成和 check 复用这些纯规则；check 在核对文件指纹后继续检查图文和范围一致性。原始完整材料未打包时，省略 ID 的原始归属无法仅凭局部包验证，重写未签名收据也不形成可信证明。

`node/directory-publish.ts` 统一图文包与复核包的目标目录所有权。独占创建目标可阻止覆盖；POSIX 使用暂存目录重命名，Windows 使用独占文件写入并最后保存 `verification.json` 作为完成标记，避免对已预留目录执行不兼容的替换。Windows 发布期间目录可能已可见，只有最终收据完成后才构成可复核成品；失败只清理本次创建的文件和空目录，保留外部新增内容。

node/archify.ts 是显式本地编译器适配，支持 architecture/workflow/sequence/lifecycle 的原生校验和构图，提取受控独立 SVG 后仍走字形检查。comparison 拒绝，自调用仅在可保真时映射为入站消息后的内部动作注释。不会默认安装依赖或启动额外模型。HTML 继续用内置渲染器，不声称与 Archify 像素一致。

## 6. 实验模型

纯函数接受参数，返回 `Simulation`：时间帧、汇总指标、结论、假设。每帧包含时间、说明、示意业务计数、等待和完成状态；界面只负责展示与播放。

`core/experiment-report.ts` 拥有指南实验报告：从保留概念的显式 experiment 绑定按模型去重，复用 runExperiment 生成固定参数的单变量对照，同时渲染参数/指标/假设和复算命令。报告以 Project ID、revision、conceptIds 绑定材料；校验通过重新计算比较完整结果（JSON 对象键顺序不影响），不执行输入脚本或采信输入指标。node/guide.ts 只负责在 experiments 阶段调用、将 experiments.json 纳入指纹并发布；check 复用复算与受控指南结果区校验。无关联模型则 skipped 且不生成文件，旧无该阶段的收据保持兼容。guideContentLines 为配图与结果区检查共用的围栏/注释过滤器。教学模型与目标运行验证分离，HTML 继续直接使用同一模拟能力。

| 模型         | 参数与机制                                                  | 不变量与限制                                                            |
| ------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| singleflight | 并发数 1–100，耗时 10–1000 ms，进程内合并开关               | 成功后完成数等于并发数；查询为 1 或并发数；不模拟失败或跨进程锁         |
| retry        | 尝试 1–5 次、超时 50–1000 ms、响应延迟 20–2000 ms、持久幂等 | 响应及时只尝试 1 次；所有尝试超时仍可能已执行；持久原子去重时副作用为 1 |
| ttl          | Key 数 10–1000、整数抖动 0–30 秒、固定种子                  | 基础 TTL 60 秒；桶总量等于 Key 数；0 抖动时集中；同参数与种子可复现     |

参数必须有限并限制在约定范围。retry 采用 100 ms 起始指数退避；TTL 使用确定性伪随机序列。摘要指标是整次模型结果，时间线表示当前播放帧，两者含义分开。

新增实验需要修改实验枚举、纯函数、实验室 UI 和相关验证；新增适配已有模型的主题只需编写内容数据。当前数据不能自定义任意实验参数界面或执行脚本。

## 7. 可选 AI 创作

默认 Skill 模式由当前 Agent 生成 Concept 草稿，`lesson` 校验后合并。节点、来源、前置和题目引用走完整 Project 校验；重复概念默认拒绝，`--replace` 才更新同 ID 并重新关联节点。没有来源时保留明确警告。没有另外的 HTTP 模型调用，读取的材料进入当前 Agent 上下文。

独立模型适配只由 Node `explain --ai` 调用。读取环境变量，向兼容 `chat/completions` 接口发送结构化上下文：最多 12 个节点和关联来源，问题搜索无匹配时使用前 12 个节点；正文默认省略，显式开启时每个来源最多 3000 字符。

生成只允许讲解与题目数据，实验只能选择现有枚举。响应经过草稿结构与完整 Project 校验，再原子写入；HTTP、超时或校验失败不会替换旧产物。密钥在请求头使用，不作为项目字段保存。最终文本仍需人工审阅。

## 8. 单文件交付

普通构建输出 `dist`；portable 构建把 JS/CSS 内嵌到 HTML，生成 `dist-portable/index.html`。准备脚本将模板复制到开发和生产可访问的 `portable.html`。

`scopeProject` 裁剪完整项目、概念及前置或选定节点子图，保留用到的来源；节点的 `conceptIds` 同步裁剪，允许多个概念共用一个节点。默认清空来源正文，保留上游节点/关系原始 ID、证据与精确来源。范围外的可选图内 projectNodeId 解绑，图形和来源范围保持完整。讲解正文、路径、hash 和警告仍保留。

`embedProject` 只替换 body 最后的 `ahatrace-data` JSON 容器，避免误命中打包脚本内的相同字面量。数据中的 `<` 转义为 Unicode，防止闭合 script 注入。离线页面二次导出时克隆文档并清空 `#root`，只保留运行时代码和经过范围处理的数据。

接收者从 file 协议启动，不需要模型和后台。用户主动点击外部来源链接仍可能访问网络；内置核心操作不依赖网络。默认 bundle 含自有内置样例，选定材料不会使其他私有项目进入 bundle。

## 9. 测试与故障边界

核心测试验证模型不变量、图引用、范围裁剪和注入防护；Node 测试验证扫描边界、原子输出及模型 mock；浏览器测试验证真实操作与离线文件。外部服务、真实学习收益和大规模图谱性能分别验收，不能由这些测试推导。见 [验收记录](VERIFICATION.md)。

## 10. Skill 安装与默认闭环

唯一 Skill 源目录是 `skills/ahatrace`，安装器链接完整目录到指定技能父目录，已有其他来源不覆盖；卸载仅移除本项目链接。运行时路径由启动器的真实文件位置解析，或用 `AHATRACE_ROOT` 显式指定，不把本机绝对路径写入可分发文件。输入输出相对路径保留调用者工作目录，只有显式 `build-html` 在运行时根目录启动构建。

默认闭环不需要 dist 或 portable 模板：scan/import → context/plan → 当前 Agent 讲解/图解草稿 → lesson/diagram → finalize/check → guide.md + SVG + JSON + verification.json。finalize 后台使用已有 Chromium，不把网页当入口；guide 保留无浏览器兼容路径；simulate 返回确定性的指标与假设。context 默认 12 节点、上限 50，三种选择范围互斥；正文默认省略，显式读取至多每来源 3000 字符、总计 24000 字符，最多 200 条范围内关系，并标记截断。该 JSON 是局部上下文，不冒充完整 Project。

context 的显式正文取自所选节点、范围内关系、相关概念和图解（含对象/步骤）的全部精确引用。core/source-context.ts 合并相交/相邻行段，按实际行序返回 snippets 和 requestedRanges；无引用才走 file-start 兼容路径。来源起点/endLine 约束实际范围，超出快照、缺正文与预算不足各有 omittedRanges 原因；不根据当前文件重定位。兼容 excerpt 在不连续片段间插入分隔符并计入预算，snippets 带真实 UTF-16 行列，裁剪不破坏代理对/CRLF。来源 truncated 只表示请求证据有遗漏，不把未请求正文算作缺失；不读取本地文件，不更新快照，也不据此证明实现完整或断言成立。

core/context.ts 按参数存在性判定范围互斥，显式空白/无匹配查询与无效节点/路径失败；默认概览兼容无图节点的 authored 材料。节点稳定去重后裁剪，scope 返回选中/省略节点与所选子图的关系省略清单。同名候选按规范化名称在裁剪前收集，diagnostics 不将裁剪后单节点视为已消歧；不改变词面匹配和路径方向。图解相关性同时匹配 nodeIds、conceptIds 和图内 projectNodeId，保留完整图解及全部证据，而不把局部上下文变成可直接发布的 Project。CLI 沿用 core 的失败信息和原子输出保护。

局部发布由 core/delivery.ts 的 scopeProject 与 describeScope 拥有：前者保留完整图解/前置讲解并重验 Project，后者比较实际投影，生成无正文的保留/省略 ID 清单。图解显式 nodeIds/conceptIds 仍是完整性约束；未声明这些关联时可凭图内 projectNodeId 命中保留整图，范围外可选链接移除，所有证据保留。node/guide.ts 先校验完整输入，再按显式 scope 投影、默认选择 focused，针对保留来源执行两次核验；整项目维持原始核验范围和三图默认。局部包的 scope.json 与图文/材料共同写入 staging 并纳入收据，check 认可且要求该范围文件；原有无范围清单的整项目收据保持兼容。CLI 只解析 concept/nodes，复用同一范围规则防止空参数退回全量，不能从被裁剪的 context JSON 直接发布成品。

`test:skill` 在独立且含空格/中文的目录复制最小运行时，通过临时安装的完整 Skill 调用；禁止 TCP/fetch，清除额外模型配置，开始时没有任何构建/HTML。完成默认闭环后才加入阅读器源码，通过实际 build-html 入口构建并验证可选 HTML；另验复制 Skill 后通过 AHATRACE_ROOT 指定运行时。它验证命令与数据边界，不证明所有 Agent 的自动发现或自由生成质量。

旧材料、环境变量和浏览器存储的兼容约定见 [使用指南](USAGE.md)。材料契约版本保持为 1，新导出模板的数据容器为 `ahatrace-data`。

构建输出为 `dist/`、`dist-portable/`，可携带演示生成到 `dist-examples/`。测试收据位于 `.local/verification/`，Playwright 截图与 trace 位于其测试输出目录；这些目录均不提交。

## 11. 来源与阅读计划

sourceRefs 由 core/evidence.ts 统一定义，可用于节点、关系、概念、导览、整图、图内对象与讲解步骤；范围裁剪和上下文提取必须保留其依赖。扫描 JS/TS 时为声明、导入和候选调用记录真实行范围。source.hashScope 区分文件与片段，片段在移除正文后仍需 endLine。

`core/evidence.ts` 也拥有 SourceCheck 契约、evidenceTargets 和 indexSourceUsage，统一普通 sourceIds 与所有层级的精确引用。`node/evidence.ts` 只负责本地读取与 hash/范围比较，保留旧模块的 SourceCheck 类型导出。`core/source-impact.ts` 接受全部来源核验结果，使用同一索引建立 source/reference/structure 三级复核依据；不信任外部旧 affected 清单，不读文件或执行项目。

impact 默认从非 current 来源追踪直接对象，再沿节点的知识点关联、概念前置依赖、导览及图解/图内对象引用传播。显式 includeCallers 才回溯 imports/calls/depends_on/contains 的入口，并检查直接受影响关系的端点，尊重双向/无向标记。循环按每个来源的最佳依据访问去重；多个触发来源合并，直接依据优先，全部传播结束后才裁剪到 limit。来源状态、对象与依据的计数完整保留，未引用来源和歧义关系公开；via 是一条关联依据，triggerStatus 是来源状态。它不做语义失效判定、快照改写或内容重建，CLI 只负责核验与纯报告组合、参数和原子输出。

`core/source-diff.ts` 拥有 SourceDifference、compareSourceText 与行块/正文预算。剥离公共首尾后用有界 LCS 对齐；超出计算预算显式降为粗粒度整体替换，文本行的换行符参与比较。`node/evidence.ts` 仅在 includeDiff 时复用本次读取内容、核对已存正文 hash，并选择整文件或原片段窗口交给纯函数，维护单次正文总预算。缺基线/不可读取和超限返回 unavailable；current 可由 hash 直接给出 unchanged，不依赖成品保留正文。impact 默认移除 diff，显式 includeDiff 才交付这些文本，且不改变复核传播、来源状态或成品契约。预算及字段用法见 USAGE。

阅读计划由 `core/reading-plan.ts` 拥有，CLI 只传递问题、读者、查询/节点和步骤预算。未限定范围时保持入口优先；限定范围时分别做锚点向下依赖和向上调用入口遍历，取并集，不继续展开调用入口的无关分支。复用 graph 的关键词匹配，保留显式关系方向、已有来源和歧义关系标记；按节点/引用上限拆分聚合步骤，并公开省略节点。该计划不是语义检索或运行轨迹。

reading-plan.ts 优先采用 Agent 编写、有来源的结构/业务/机制导览，按受众选择问题、图解、例子和检查点；没有语义导览时才返回入口与依赖的结构候选，不由目录名编造业务事实。Graphify 的 JSON 导入与显式本地 AST 引擎是两个独立入口；UA 仍为保真数据适配与导览方法借鉴。searchProject 负责词面排序、显式词表展开与同名候选，未实现 embedding 语义搜索。来源失效检测只提出复核目标；缓存扫描只重建解析结构，两者均不证明讲解已重新核实。

## 解析缓存、语义导览与评估边界

`node/analysis-cache.ts` 保存版本化事实，不保存可执行代码；JS/TS 根据保守的已选依赖组件创建内容键，缓存内采用稳定来源 ID，回读时映射到本次来源。每次只从本轮来源装配，删除/新增/重命名不会复活旧节点。损坏缓存拒绝使用，重扫不改写已有材料。

`node/graphify.ts` 是显式受信本地 AST 子进程适配。只把选定完整快照复制进隔离目录，以固定 Python 库入口执行，不走 Graphify CLI、模型、build 或服务。隔离的语言域分别提取，内置 JS/TS 绑定保持原约束；语法门禁、超时/输出上限、上游失败与未解析端点均公开。稳定隔离路径和独占创建避免缓存路径漂移与并发污染；缓存键包含引擎源码指纹，上游 cache_salt 保留语法版本。内容/成员变更会保守重建该语言域的跨文件绑定，防止上游缓存残留已删除目标。缓存不枚举回灌历史实体。

`core/tour.ts` 通过 Project 契约合并 Agent 编写的语义步骤；`reading-plan.ts` 选择受众与范围内路径，保留图解、问题、前置、例子和检查点，无语义步骤才使用结构候选。Node guide 复用该核心选择生成对应受众的材料版本；不会将 HTML 背景便签当作生成计划。

`core/evidence.ts` 的 conceptSourceRefs 汇总知识点与机制断言来源，context、分享、来源使用索引共用。`concept.mechanism` 绑定事实/推断/观测、条件反例、迁移题和验证边界；可选 tasks 定义可审核的开放任务。`core/assessment.ts` 拥有无答案发题、完整作答/评分契约、确定性评分和分参与者配对报告。`node/assessment.ts` 复用来源核验读取实际产物并比对指纹，CLI 适配记录文件和根目录；不执行作答、不自动判断自由文本语义、不产生真人数据。

`scripts/build-release.mjs` 在 dist-release 中构建含内联 TypeScript/Zod 运行能力的 ESM CLI、完整 Skill、文档与离线模板。发行核心没有运行 npm 依赖；浏览器组件为 optional peer。Skill runner 自动选择编译运行时或源码 tsx 路径，输入/输出始终相对调用目录。发布包的创建、独立安装验收和外部 registry/GitHub 发布是不同动作。

`scripts/prepare-release.mjs` 拥有发行文件白名单、版本说明选择和归档内容校验，生成 `dist-release/github/` 四份资产；`verify-release-assets.mjs` 在每次下载后复核清单、SHA256 和来源提交绑定。`release-preflight.mjs` 只读检查已存在标签、已审查提交、main 祖先和干净工作区，`release-remote.mjs` 在创建草稿前后重新解析远端标签。GitHub 发行工作流复用同一个候选归档完成跨平台安装，全部门禁通过才以独立写权限创建草稿；它不移动标签、覆盖已有 Release 或公开发布。

## 展示语义与成品复核边界

core/presentation.ts 拥有 materialType 兼容推定与证据、图型、题型的显示规则，Markdown/SVG/React 共用；不改变原始证据强度。core/review.ts 拥有逐图复核契约与指纹、覆盖、判断校验；node/review.ts 先检查原包，再原字节复制到新目录并附 review.json。node/guide.ts 的 check 同时检查复核状态和绑定；未签名记录不认证身份。features/LearningDetails.tsx 展示机制断言、精确来源、反例、验证和实际任务，Reading.tsx 使用 core 受众计划与图片导航，App 只组合事件。Skill 的 doctor.mjs 仅依赖 Node，开发依赖缺失时仍可返回结构化诊断；启动探测和可选组件存在性均不替代质量验收。
