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

Skill 是产品主入口：它通过跨目录启动器调用 Node CLI，由当前 Agent 完成源码阅读和讲解，不默认调用独立模型适配器。`context.ts` 拥有有来源的范围上下文，`lesson.ts` 拥有草稿合并，`markdown.ts` 拥有学习文档，`simulation.ts` 拥有实验参数边界；这些能力均在 core，复用 Project 契约、图查询和实验纯函数。CLI 仅负责参数与文件，React 阅读器是按需展示层。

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

扫描器以来源内容 hash 组合生成材料 ID；每个文件保留 SHA256。Git revision 可获得时保留，存在未提交改动时增加 `+working-tree`；无 Git 时标记 `unversioned`。这些是快照，没有自动拉取和增量重建；verify-sources 比较当前文件与快照，给出 current/stale/unverified 及受影响对象。它检查字节与行号，不证明语义。

外部图谱在导入时生成本地 `n:索引` ID，同时在 `originalId` 保留上游 ID。不会合并两个导出图，也不会根据同名标签猜测节点等价。来源绝对路径转换为带索引的展示路径，不自动访问本机对应文件。

学习进度使用材料 ID、版本、节点和概念内容计算本地 fingerprint，避免不同内容轻易复用旧答题状态。它不是密码学摘要，也不承担数据完整性证明。

## 4. 扫描器

扫描只读取文本、解析 AST 和查询 Git 元数据，不安装依赖、不导入或执行目标代码。按排序后的目录遍历，跳过隐藏项、依赖/构建目录和软链接；不读取 `.gitignore` 作为忽略规则。

JS/TS 处理相对 `import`、顶层命名 function/class/interface。同一文件内同名声明共用一个符号节点，支持函数重载和 interface 声明合并；函数实现或 class 的说明优先。调用关系只对可按名称找到的标识符调用建立候选边，标记为推断。没有完整类型检查、路径别名、运行时注入、动态导入、成员分派或跨语言调用解析。其他语言和 Markdown 保留来源快照及文件/文档节点。

限制为 150 个候选文件、单文件 80000 字节、合计 6 MiB、目录深度 12。超出文件数或合计预算会失败，大文件和含 NUL 的二进制文件跳过并记录。空目录、无支持扩展名，或所有候选文件被跳过时返回错误，不生成空材料。

## 5. 图查询与展示

搜索使用标签、职责和层信息进行大小写归一化的关键词匹配。有向路径用 BFS，不把边反向理解；它是图上可达性，不能证明某次请求真实经过该链路。

地图采用确定性三列布局，样例使用明确的教学位置；没有力导向后台计算。默认隐藏 `contains` 关系的子节点，全部模式显示所有类型。一次绘制前 48 个匹配节点，搜索与路径仍使用全量数据。地图、长代码在自身区域内滚动。

### 语义图解

文件关系地图与教学图解分别服务检索和理解。Diagram 由当前 Agent 阅读依据后创作，使用 architecture/flow/mechanism 阅读角色，按内容选 architecture/flow/sequence/state/comparison 绘制形式。旧 v1 缺少 diagrams 时默认空数组。

`diagram-schema.ts` 拥有结构与引用契约；`diagram-layout.ts` 拥有文字测量、节点/分组几何、端口、带距离与转弯代价的正交路由和关系标签定位；`diagram-svg.ts` 只生成受控 SVG。自由构图 pos/width 由作者按主链路安排；旧 lane/rank 仍可读取。节点语义类型决定颜色与符号，不能靠配色替代关系。标签留在关系附近，空间不足或节点碰撞会明确失败。

`applyDiagrams` 合并并重验 Project，重复 ID 须显式替换。context 返回相关图解，范围裁剪仅保留引用完整的图解及图专属来源。DiagramReader 复用内置渲染器，提供切图、SVG 下载、来源定位及 steps 与对象的双向聚焦，键盘可选步骤，窄屏在图框内滚动。

`src/node/guide.ts` 拥有统一 contract → evidence → render → browser → references → publish 管线。finalize 使用 node/evidence.ts 核验当前文件、node/svg-check.ts 在无网络无脚本的已有 Chromium 中检查实际字形；任一阶段失败不发布。verification.json 绑定材料与 SVG/PNG/Markdown 指纹，check 检查后续变化。收据不签名，visualReview 明确 not-requested。guide 是兼容入口，未请求的浏览器/来源检查明确 skipped。完整项目至少有架构、流程、机制；focused 至少一张。

node/archify.ts 是显式本地编译器适配，支持 architecture/workflow/sequence/lifecycle 的原生校验和构图，提取受控独立 SVG 后仍走字形检查。comparison 拒绝，自调用仅在可保真时映射为入站消息后的内部动作注释。不会默认安装依赖或启动额外模型。HTML 继续用内置渲染器，不声称与 Archify 像素一致。

## 6. 实验模型

纯函数接受参数，返回 `Simulation`：时间帧、汇总指标、结论、假设。每帧包含时间、说明、示意业务计数、等待和完成状态；界面只负责展示与播放。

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

`test:skill` 在独立且含空格/中文的目录复制最小运行时，通过临时安装的完整 Skill 调用；禁止 TCP/fetch，清除额外模型配置，开始时没有任何构建/HTML。完成默认闭环后才加入阅读器源码，通过实际 build-html 入口构建并验证可选 HTML；另验复制 Skill 后通过 AHATRACE_ROOT 指定运行时。它验证命令与数据边界，不证明所有 Agent 的自动发现或自由生成质量。

旧材料、环境变量和浏览器存储的兼容约定见 [使用指南](USAGE.md)。材料契约版本保持为 1，新导出模板的数据容器为 `ahatrace-data`。

构建输出为 `dist/`、`dist-portable/`，可携带演示生成到 `dist-examples/`。测试收据位于 `.local/verification/`，Playwright 截图与 trace 位于其测试输出目录；这些目录均不提交。

## 11. 本轮能力边界

sourceRefs 由 core/evidence.ts 统一定义，可用于节点、关系、概念、导览、整图、图内对象与讲解步骤；范围裁剪和上下文提取必须保留其依赖。扫描 JS/TS 时为声明、导入和候选调用记录真实行范围。source.hashScope 区分文件与片段，片段在移除正文后仍需 endLine。

reading-plan.ts 根据入口命名、依赖与层信息提出入门/深入计划，不等同于 UA 的完整语义分析。Graphify/UA 目前接入的是保真数据适配，尚未内置其分析引擎。Graphify 可选解析引擎、多语言深层解析、评分/多义查询、增量缓存与重建仍待后续实现；本轮来源失效检测不能称为增量更新。
