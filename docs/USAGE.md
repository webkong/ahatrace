# 使用与创作指南

AhaTrace（知因）以 Skill 为主入口。本文集中说明安装、命令、材料创作和旧版兼容。

## 1. 开始使用

推荐入口是 Skill。在完整知因项目目录执行：

```bash
npm ci
npm run skill:install
```

安装器将 `skills/ahatrace` 完整目录链接到用户 Codex 技能目录；保留项目运行时目录，在新的 Agent 会话、待分析项目中输入：

```text
使用 $ahatrace 分析当前项目，解释请求入口和核心调用链，
提炼有来源的知识点，运行合适的实验，
交付包含架构、流程和关键机制配图的理解指南。
```

默认流程不需要构建、网页或额外模型密钥。当前 Agent 负责阅读来源、选择图解形式并组织讲解；工具负责扫描、范围提取、布局渲染、实验、校验及文件输出。完整项目默认交付 guide.md、diagrams/*.svg、project.json 和 verification.json，HTML 仍按需。正式 finalize 使用已有 Chromium 在后台验收，不需用户打开页面；无浏览器时可用 guide 兼容导出，收据明确跳过实际字形检查。

其他安装位置：`npm run skill:install -- --agent claude-code`、`--agent agents`（通用 `~/.agents/skills`），或 `--target /技能父目录`。安装器对同一来源幂等，不覆盖其他同名目录。卸载时使用同一组位置参数加 `--uninstall`，只删除本项目链接。

Skill 的脚本位于 `skills/ahatrace/scripts/ahatrace.mjs`。使用其绝对路径，从待分析项目目录运行；即使目标路径含中文、空格，也不会把输入解析到知因仓库。`doctor` 显示运行时位置；复制安装 Skill 时可用 `AHATRACE_ROOT` 显式指向完整开发项目或轻量发行包运行时。技能文件本身不是独立运行时，不支持只复制一个 SKILL.md 使用。

仅想体验展示效果，先执行 `npm run build` 和 `npm run demo:export`，再打开生成的 `dist-examples/ahatrace-demo.html`。修改阅读器时，在项目根目录执行 `npm run build`、`npm run dev -- --port 4173`，再打开 `http://127.0.0.1:4173/`。构建仅为阅读器和 HTML 导出准备资源。

### 不同 Agent 的分析一致性

Skill 内置 [分析与复核协议](../skills/ahatrace/references/analysis-protocol.md)，完整项目和需要保存的局部机制分析均执行：固定范围、补读截断来源、建立断言与证据对应、追踪主链路与相关异常、解释机制条件和反例、复核图文交付。工作记录位于目标项目 `.ahatrace/analysis-review.md`，不自动分享，也不属于 finalize 的指纹收据；影响结论的限制须写入最终材料。

协议统一的是覆盖和证据要求，允许不同措辞与布局。finalize/check 负责机器条件，Agent 另做语义和视觉自查，不能把自查等同于独立评审。跨 Agent 效果需要相同输入与权限下的真实对比，目前不宣称已经验证趋同。

### 界面操作

- 地图按 `/` 聚焦搜索。默认“模块”隐藏被 contains 关系归属的子节点，切到“全部节点”可搜索函数。
- 选择起点和终点后点击“追踪”，得到有向静态最短路径。无结果时不会倒转边方向。
- “为你的理解调整”可以选择阅读深度，记录背景、问题和目标。便签仅在本地保存，不会自动发给模型。
- 实验参数变化会重新计算并回到起点；单步/播放切换时间帧，重置回到默认参数。
- 每题先选择答案再“检查理解”。正确标记是本地记录，重新打开题目不会自动填上原选项。
- Tab 键可进入主要控件；开头的跳转链接按 Enter 将焦点移至主要内容。内容标签支持方向键、Home、End，弹窗支持 Escape。
- 窄屏点击左上角菜单打开导航；地图和代码可在自身区域内滚动。

## 2. CLI

所有示例都在本项目根目录运行，输出到 `.local` 的文件只用于本地创作。

```bash
npm run cli -- --help

# 读取一个小仓库/子目录，生成结构材料
npm run cli -- scan /绝对路径/项目/src -o .local/project.json

# 检查结构和引用
npm run cli -- validate .local/project.json

# 转换外部图谱
npm run cli -- import examples/imports/graphify.json -o .local/graphify.json
npm run cli -- import examples/imports/understand-anything.json -o .local/ua.json

# 输出自包含材料（先 npm run build）
npm run cli -- export examples/cache-project.ahatrace.json -o .local/cache.html

# 导出当前知识点，同时保留必要前置
npm run cli -- export examples/cache-project.ahatrace.json --concept ttl -o .local/ttl.html

# 导出选定节点及节点间关系；这组选项本身不验证节点顺序是否构成路径
npm run cli -- export examples/cache-project.ahatrace.json --nodes file:main.ts,file:api.ts -o .local/path.html

# 明确附带选定范围关联的完整来源正文
npm run cli -- export examples/cache-project.ahatrace.json --include-source -o .local/with-source.html
```

成功输出通过临时文件加 rename 完成。非法输入、模型请求失败或校验失败返回非零退出码，已有目标文件保留。

### 扫描覆盖范围

支持扩展名：JS/TS 系列、Markdown、Python、Go、C#、Rust、Java、Vue、Svelte。默认 JS/TS 有有限 AST 解析；显式 Graphify 本地引擎增加 Python/Rust/C#/Go/Java 的 AST，其余建立文件或文档节点并显示限制。

JS/TS 整文件支持顶层函数、类、接口、直接赋值的箭头/函数表达式和默认函数入口。默认/具名导入、导出别名、显式重导出与 export * 在已选完整来源间按符号绑定连接；不会把参数或局部变量遮蔽后的同名调用连到外部函数。匿名默认入口 ID 为 `symbol:路径:default`，具名默认声明仍使用实际名字。检索时附路径以消歧。可直接试用：

```bash
npm run cli -- scan examples/function-entry -o .local/function-entry.json
npm run cli -- context .local/function-entry.json \
  --from symbol:main.ts:main --to symbol:storage/store.ts:getRecord
```

此示例形成 `main → service.ts:default → getRecord` 的静态候选链，并排除同名参数 `withLocalLoader` 的误连。扫描不读取目标 tsconfig、依赖或外部类型，不执行代码；有限相对解析支持常见扩展名与目录 index。语法损坏、导出冲突、类型专用值调用和未解析导入会写入 warnings。冲突模块及其依赖方的导入调用会保守省略，显式消歧后再扫描。成员调用、memo 等包装器、require、路径别名、动态导入链和运行时分派仍需 Agent 补读。嵌套函数/回调中的调用归并到所在顶层实现，不表示回调已执行；图解应据实际机制展开。

不运行项目、不安装目标依赖。默认目录遍历跳过 dotfile、软链接以及 node_modules、dist、build、vendor 等固定目录，不按 `.gitignore` 动态配置忽略。单文件超过 80000 字节或含二进制 NUL 时跳过并记录，全部被跳过则失败；默认总量超过 6 MiB 或候选文件超过 150 时停止。`--max-files` / `--max-bytes` 接受非负安全整数，0 取消对应预算；例如 `scan ./src --max-files 400 -o .local/project.json` 或 `scan ./src --max-files 0 --max-bytes 0 -o .local/project.json`。150 是资源预算，取消预算不会提升语言解析精度。单份材料仍要求最多 500 来源、2000 节点、8000 关系和 8 MiB JSON（含转义与图数据），超出则明确失败，已有输出保留。

跨模块或大文件分析可保留统一仓库根目录，用可重复的 `--source` 精确选取相对文件、目录或文件行段：

```bash
npm run cli -- scan /绝对路径/项目 \
  --source apps/web/src/live-events.ts \
  --source apps/server/src/events \
  --source apps/server/src/requirements.service.ts:180-220 \
  -o .local/selected.json
npm run cli -- verify-sources .local/selected.json --repo-root /绝对路径/项目
```

路径按字面值读取，不支持 glob，不自动扩展未选依赖。禁止绝对路径、上级目录和经过软链接的路径；行范围仅用于文件，必须为实际存在的正整数闭区间。显式文件允许配置文本、隐藏项和依赖目录内的文本，目录选择仍按默认扩展名与忽略规则遍历。指定文件不可读取、二进制、超限或范围无效时明确失败。重复文件去重；整文件优先，相交/相邻行段合并；合并后每文件最多 30 个片段。候选预算按唯一文件计数，正文预算按实际保留的正文计数；每份来源仍限 80000 字节，片段原文件最多读取 8 MiB。

片段保留真实 startLine/endLine、换行和 `hashScope: excerpt`，移除正文后仍可核验；同文件多个片段共享文件节点和精确 sourceRefs。只建立片段的文件级节点，不从截断语法提取符号或调用；整文件的相对导入可连接到已选片段的文件节点。JS/TS 整文件的函数重载与 interface 声明合并不会生成重复节点。warnings 报告候选文件、成功读取文件、跳过文件、来源快照数及正文预算，不能把来源数称为文件总数。超过材料契约的大仓库仍按模块分别交付，尚无自动分包合并。生成 JSON 包含所选源码快照，原 JSON 需按其内容保管。

### 不依赖 HTML 的 Agent 命令

以下示例在知因仓库运行。Skill 内部通过绝对 runner 路径提供同一组命令，无需改变目标项目工作目录。

```bash
npm run cli -- context .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- context .local/project.json --from file:main.ts --to file:database.ts

# 局部问题以关键词或明确节点为锚点，沿依赖与调用入口组织阅读
npm run cli -- plan .local/project.json --query cache --question "理解缓存机制" --limit 12
npm run cli -- plan .local/project.json --nodes file:cache.ts --audience experienced

# 当前 Agent 写好草稿后合并；草稿格式见 Skill reference
npm run cli -- lesson .local/project.json --draft .local/lesson.json -o .local/learned.json
npm run cli -- diagram .local/learned.json --draft .local/diagrams.json -o .local/visual.json
npm run cli -- validate .local/visual.json
npm run cli -- finalize .local/visual.json --repo-root /原扫描根目录 -o .local/project-guide
npm run cli -- check .local/project-guide
# 单知识点/局部链路：--mode focused；需要 PNG 时：--png

# 在对话中对比实验，不必打开阅读器
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":true}'
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":false}'
npm run cli -- simulate retry --params '{"idempotent":true}'
npm run cli -- simulate ttl --params '{"keys":200,"jitter":0,"seed":42}'
```

search、context、simulate、markdown 默认写 stdout，可用 `-o` 写入文件。context 的 query、nodes、from/to 三种范围按参数是否提供判断互斥；默认前 12 节点，可用 `--limit 1–50` 调整。显式空白查询、无匹配、空/无效节点和空/不可达/过长路径明确失败并保留已有输出；不指定范围时允许空知识材料的概览。重复节点按首次出现去重。

context 的 scope 包含 mode（project/query/nodes/path）、selectedNodeIds、omittedNodeIds，以及选中节点子图的 matchedEdges、returnedEdges、omittedEdgeIds。顶层 matchedNodes 是裁剪前候选数，truncated 表示节点/关系省略。同名候选在裁剪前汇集到 scope.ambiguities（label、nodeIds）；只返回一个节点不代表唯一匹配，应先用 search 核对路径再用 --nodes 明确选择。diagnostics 提醒多候选、同名和省略；它们不代表语义完整性或运行轨迹。相关图解还会检查图内 projectNodeId，保持整图、步骤及其来源，图内其他项目链接可能位于本次节点范围之外。

context 默认只含来源元数据；`--include-source` 按所选节点、范围内关系、相关知识点和图解各层的 sourceRefs 提取已保存的证据行段，文件后部的函数也能直接进入上下文。相交/相邻范围合并；无精确引用时才回退快照开头。`sources[].selection` 为 references 或 file-start，`requestedRanges` 为请求范围，`snippets` 给出真实 line/endLine、UTF-16 column/endColumn（1 起，结束列不含）、text 与局部 truncated；不会读取当前磁盘文件。兼容字段 excerpt 用 `\n…\n` 分隔不连续片段，不是连续源码。

每来源至多 3000 字符、总计 24000 字符，包含 excerpt 的分隔符；不会拆开 emoji 代理对或 CRLF。来源级 truncated 表示请求范围未完整提供，omittedRanges 标明 missing-content（未保存正文）、outside-snapshot（超出已保存范围）或 budget（预算省略，可能只有该行的一部分）。顶层 truncated 仍仅表示节点/关系裁剪；未选择的文件其余内容不算正文截断。需要完整实现或核对当前版本时，由 Agent 按路径和真实行号补读，并用 verify-sources 核验新鲜度。

simulate 只接受对应模型的范围内整数和 JSON boolean，未知参数拒绝，返回实际参数、指标、帧、结论和假设。

plan 的 `--query` 与 `--nodes` 互斥；关键词匹配名称、摘要与职责层，`--question` 只提供任务描述，不自动检索语义。聚焦时分别追踪锚点的依赖与调用入口，不展开入口的无关依赖；多个匹配全部保留并提示消歧，无匹配直接失败。默认新手 8 步、熟练读者按职责层聚合为最多 6 步，`--limit 1–50` 调整上限。步骤附已有精确来源；返回的 `scope` 说明锚点、相关节点、歧义关系和因步骤预算省略的节点。`scope.truncated=true` 时继续补读，不能将计划称为完整语义分析或实际调用轨迹。

`lesson` 接收完整 Concept 外加 `nodeIds`，原项目不变。重复 ID 默认拒绝，明确更新时加 `--replace`，节点关联按新草稿更新。结构通过不表示事实经过专家审校。契约与完整示例见 [Skill 创作参考](../skills/ahatrace/references/authoring.md)。

### 本地检索与同名消歧

名称或位置不明确时先检索，再把核对过的 nodeId 交给 context/plan：

```bash
npm run cli -- search .local/project.json --query loadSingleflight
# 名称相同，用已确认的来源路径增加条件
npm run cli -- search .local/project.json --query 'loadSingleflight cache.ts'
# 明确开启已保存正文的检索和命中窗口
npm run cli -- search .local/project.json --query 'inFlight.delete' --include-source --limit 20
# 以下 ID 以实际检索结果为准
npm run cli -- context .local/project.json --nodes symbol:cache.ts:loadSingleflight
npm run cli -- plan .local/project.json --nodes symbol:cache.ts:loadSingleflight
```

search 按空格拆分字面词，所有词都需匹配；不支持正则、语义向量或自动依赖扩展。查询最多 300 字符、12 个去重词。默认检索节点 ID/原始 ID、名称、来源路径、标签、职责摘要、层与语言说明，不检索或返回来源正文。精确名称、标识与路径优先于职责文本，返回 score 和逐词 signals；分数是排序依据，不是正确率。结果默认 12 条，`--limit 1–50` 调整；totalMatches/truncated 公开省略，ambiguities 保留所有匹配中的同名 ID，即使结果被裁剪也不会静默选取一个符号。

`--include-source` 同时检索已保存快照的正文，来源有精确 sourceRefs 时仅在该节点范围内匹配，避免把另一个函数的实现归给当前节点。返回的 sources[].snippets 含真实 line/endLine、UTF-16 column/endColumn（从 1 开始，结束列不包含）、hitColumn 和 text；长行窗口围绕命中裁剪，保留 CRLF 中的回车。同一来源在整次响应内最多返回 3000 字符，总计 24000 字符，每个结果的每份来源最多 3 个窗口、每窗口最多 600 字符；每词每来源范围取首个命中，不列出全部出现位置。sourceTextTruncated/snippetsOmitted 和正文缺失诊断提示补读，窗口不等于完整声明。正文搜索只读 JSON 快照，不读取当前本地文件；先用 verify-sources 核验新鲜度。无匹配、空查询或非法参数直接失败，保留已有输出；无匹配不代表项目没有该功能。

### 来源变化与复核范围

代码更新后，用原材料与原扫描根目录生成复核清单：

```bash
npm run cli -- impact .local/visual.json --repo-root /原扫描根目录
# 需要时补充静态调用入口/关系端点，并调整展示数量
npm run cli -- impact .local/visual.json --repo-root /原扫描根目录 \
  --include-callers --limit 100 -o .local/impact.json
# 显式附带新旧源码差异；报告可能含私有源码，保留在本地
npm run cli -- impact .local/visual.json --repo-root /原扫描根目录 \
  --include-diff -o .local/impact-diff.json
```

impact 先复用 verify-sources 核验所有来源，再由 core 追踪复核候选。它不改写原材料、hash、讲解或图解，不自动执行目标项目。发现待复核项仍属于成功生成报告，退出码为 0；参数/输入/根目录错误返回非零并保留旧输出。需要按过期来源阻断流程时使用 verify-sources 或 finalize。

| basis     | 表示什么                                                  |
| --------- | --------------------------------------------------------- |
| source    | 对象直接引用了 stale 或 unverified 来源                   |
| reference | 知识点关联、前置概念依赖、导览或图解/图内对象引用需要复核 |
| structure | 显式开启后沿静态调用/归属入口，或直接受影响关系的端点追踪 |

`triggerStatus` 属于触发来源，`triggerSourceIds` 保留合并后的原因，`via` 展示一条直接关联依据；这些字段不表示对象已经错误。current/stale/unverified 的含义与来源核验一致，缺 hash 的 unverified 不能解释为“已变化”。内容引用默认传播到知识点的后续依赖、导览与图解；静态入口仅沿 imports/calls/depends_on/contains 回溯，尊重双向/无向标记，不展开入口的无关依赖。直接受影响的关系在显式开启时会附带端点候选；歧义关系单独列出，不用图谱权重推断正确概率。

报告中的 `state` 区分 current-sources、needs-review 和 no-sources。`summary` 的来源状态、对象种类和依据计数基于完整传播；默认只展示 50 项，`--limit 1–200` 调整，`truncated/omittedItems` 公开省略。超过上限时按模块缩小材料范围，不能把展示清单称为全量。未被内容引用的异常来源也会保留在 unreferencedSourceIds。整文件 hash 变化会保守地要求复核其全部直接引用；片段只核验保存的真实范围。

默认报告不返回源码正文。`--include-diff` 在 `sources[].diff` 附带按行比较的增删块，沿用同一次核验读取；不会额外执行目标代码。需要使用保留完整快照正文的本地创作材料，例如 `visual.json`；默认成品 `project.json` 已去掉正文，来源漂移时只能提示基线不可用，不能恢复历史代码。

| diff.status | 含义                                                                           |
| ----------- | ------------------------------------------------------------------------------ |
| unchanged   | 当前来源 hash 一致，或可比较的窗口文本一致；仍须查看外层来源状态与原因         |
| compared    | 已计算文本差异；查看 precision、hunks 和省略信息                               |
| unavailable | 缺少可核对的正文/hash、基线不一致、路径未映射、读取失败或超限；reason 给出原因 |

每块的 `before/after` 包含新旧 `startLine`、`lineCount`、`text` 和正文 `truncated`；`lineCount: 0` 表示插入/删除锚点，不是实际存在的一行。片段使用原行号窗口，不自动寻找移动后的代码，窗口前插入行也会触发差异。当前文件短于整个窗口起点时明确不可比较；只缩短窗口末尾时可返回删除块。文本一致不消除行号引用等其他核验问题。

差异每侧输入最多 160000 个 UTF-16 字符；先剥离公共首尾，剩余行对齐最多 1000000 个单元，超出后公开 `precision: coarse`，仅把首尾之间作为整体替换，增删行数不代表最小修改量。每来源最多展示 20 块、3000 字符新旧正文，单次核验正文总量最多 24000 字符；`totalHunks/omittedHunks/truncated` 公开省略，省略正文时仍保留已展示块的位置和行数。对象的 `--limit` 与差异预算相互独立，差异不会缩小复核范围或证明未命中行的讲解仍然正确。

按报告补读实际源码、重新扫描所需范围并修改讲解/图解草稿，validate 后重新 finalize 到新目录。报告是复核辅助，不能据此宣称完成了增量重建、语义重新验证或生产影响分析。

### 图解创作与导出

完整项目至少有架构全景、核心流程、关键机制三类图，单知识点至少有一张相关图。先定主链路，再布置分支、存储、返回通道与真实边界；关系标签直接显示在连线附近。不要把段落塞进重复卡片，细节放正文。

Agent 按[图解契约](../skills/ahatrace/references/visual-authoring.md) 创作结构化草稿，用 diagram 合并；重复 ID 需显式 --replace。受控 SVG 支持自由构图、语义节点、边界分组、主链路和几何检查，不接受任意 SVG/HTML。旧材料没有 diagrams 仍可读取，但完整 guide 会要求补图。

finalize 依次检查契约、来源、几何、实际字形和配图引用，最后发布整个新目录。--repo-root 必须是原始扫描根目录：例如 scan ./src，核验时也指向 ./src。发现来源过期即停止并列出受影响对象；缺少 hash 的来源为 unverified。--png 额外保留 PNG 并用于指南配图。后台验收需要本机已有 Playwright Chromium，断网、禁用脚本，不打开阅读器或自动安装浏览器。guide 是无浏览器兼容路径，verification.json 中明确 browser=skipped。已有目录均不覆盖。

同一份材料可以直接交付局部指南，无需手工重写 JSON：

```bash
npm run cli -- finalize examples/cache-project.ahatrace.json --concept singleflight \
  --repo-root examples/cache-service -o .local/singleflight-guide
npm run cli -- guide examples/cache-project.ahatrace.json --nodes file:cache.ts \
  -o .local/cache-guide
```

guide/finalize 的 `--concept` 与 `--nodes` 按是否提供判定互斥，空值/空节点明确失败，不回退全量。显式范围默认 focused，至少保留一张相关图；不指定范围仍默认 project，要求三类图。显式 `--mode project` 可对局部包继续要求架构、流程、机制三类图。节点集合不保证组成有向路径。知识点附带前置讲解，图解保留完整对象、关系与步骤；必需 nodeIds/conceptIds 不全时省略该图，不截成半张图。整图未声明这些关联时，图内 projectNodeId 命中也可保留；范围外的可选项目链接会移除，来源证据仍保留。

局部包另含 `scope.json`，其中 kind/conceptId/requestedNodeIds 记录请求，nodes/edges/concepts/diagrams/sources 的 includedIds/omittedIds 列出实际保留和省略，mode 记录图型检查要求；清单没有源码正文，随其余产物纳入 verification.json 指纹，check 可发现改动或缺失。指南注明局部边界。先校验整个输入，再核验实际保留的来源（包括图解与前置依赖）；范围外来源不读取、不宣称未变化。选中来源或图解证据过期仍停止发布；无相关图时须补图或调整范围，不能退回纯文字成品。默认仍移除源码正文，`--include-source` 才附带所选正文。

check 核对收据与产物 SHA256，并检查图文引用与范围清单的一致性：每张图须有独立的 Markdown 图片引用，引用的 SVG/PNG 必须纳入收据；围栏代码块和 HTML 注释里的示例不算配图。删除 PNG 并移除其收据条目，仍会因指南断图失败。scope.json 的保留 ID 必须与交付 project.json 对应集合一致，不能重复或与省略 ID 相交，请求范围及 mode 也须有效；重算指纹不能掩盖这类矛盾。旧整项目包不要求 scope.json。

当保留知识点的 `experiment` 显式关联 singleflight、retry 或 ttl 时，guide/finalize 自动附带 `experiments.json`，并在指南“机制验证”部分展示单变量 A/B 对照的参数、指标、结论与全部模型假设。固定对照为：singleflight 只改变 enabled（12 并发、120 ms）；retry 只改变 idempotent（3 次尝试、200 ms 超时、450 ms 响应延迟）；ttl 只改变 jitter（0→10，200 个 Key，seed=42）。同模型的多个知识点共用一组结果，局部包仅计算保留概念关联的模型；没有适配实验时跳过，不补造结果。

报告保存每次运行的完整时间帧，可用指南列出的 simulate 命令独立复算。check 除文件指纹还使用当前安装模型重新计算，核对材料 ID/版本、概念绑定、参数、指标、帧、结论与假设，并检查指南中的受控结果区。版本不兼容或数字被改写时明确失败，不覆盖旧包；旧无实验报告的包保持可读取与复核。这些都是教学模型结果，未执行目标项目，不能当作项目测试、生产性能或分布式保证；CLI/浏览器回归与来源核验仍分别报告。需要其他参数时显式 simulate，不会把临时实验自动写入成品。

收据是本次机器检查记录，没有签名，不证明内容语义或来源可信；仅凭局部包不能验证省略 ID 的原始归属。仍需用 verify-sources 重新核验当前仓库。可选 --archify-root 使用完整本地 Archify 的四种专用编译器；图型与限制见[图解契约](../skills/ahatrace/references/visual-authoring.md)。HTML 阅读器继续使用内置渲染。

可选 steps 将讲解与图中对象、边和来源范围绑定；在 Markdown 中逐步展开，在 HTML 中双向定位。plan --audience newcomer 或 experienced --question "任务" 按入口和依赖提出不同阅读计划，当前是结构启发式，语义取舍仍由 Agent 核实。成品检查必须查看实际图片，确认字形边界、连线、标签与来源语义；JSON 通过不等于图清楚。

## 3. 导入格式

网页点击“导入项目”，选择 JSON 或展开粘贴框。文件最大 8 MiB。CLI `import` 和网页使用同一套适配与校验。

### 知因原生格式

含 `schemaVersion: 1` 的材料按原生契约校验。推荐从 `examples/payment-retry.ahatrace.json` 开始创作文档主题，或从 `examples/cache-project.ahatrace.json` 开始创作项目主题。

### UA 风格

示例：`examples/imports/understand-anything.json`。

| 字段                                                    | 用途               |
| ------------------------------------------------------- | ------------------ |
| `project.name/description/gitCommitHash`                | 项目信息与版本     |
| `nodes[].id/name/type/summary/filePath`                 | 节点与来源路径     |
| `layers[].name/nodeIds`                                 | 结构分层           |
| `edges[].source/target/type/confidence`                 | 有向关系与证据标签 |
| `tour[].order/title/description/nodeIds/languageLesson` | 排序导览与语言课   |
| `nodes[].tags/languageNotes`                            | 标签与语言知识     |

### Graphify node-link 风格

示例：`examples/imports/graphify.json`。读取顶层 `nodes`，以及 `edges` 或 `links`。节点接受 `name/label`、`summary/description`、`type/kind`、`filePath/file_path/source_file/file`；关系端点接受 ID 或 `{id}`。项目元数据读取 `graph.name/description/revision`，分组接受 `community/layer`。

优先使用成对 `_src/_tgt` 兼容 Graphify 旧方向，缺一项即拒绝；其他材料使用 source/target。EXTRACTED 为静态提取，AMBIGUOUS 明确标为歧义，其他标签保守视为推断并保留原值。保留 rationale、source_location（L42 或 L42-L50）、关系原 ID、weight 与 direction；双向/无向关系按其语义展示和查询。数值权重不是正确概率。

两个导入器都只转换列出的常见字段，不拉取远程仓库、不补全原文件、不把普通图节点自动解释为知识点。节点与关系的原始 ID 保留为 originalId，分享继续保留。UA 的 Tour.order、languageLesson、节点 tags/languageNotes 均保留；损坏边或导览悬空引用直接报错。未知字段逐类输出未映射诊断。外部来源绝对路径另存 originalPath，只作为外部索引，不自动读取；未附原始快照/hash 时核验为 unverified。

## 4. 创作一个知识点

### 直接复用文档样例

```bash
cp examples/payment-retry.ahatrace.json .local/my-topic.json
# 用编辑器修改标题、机制、题目和来源
npm run cli -- validate .local/my-topic.json
npm run cli -- export .local/my-topic.json --include-source -o .local/my-topic.html
```

修改实体 ID 后同步所有引用。正文以普通文本显示，不渲染任意 HTML/Markdown 脚本。

单个知识点的结构如下；它需要放入完整 Project 的 `concepts`，并与现有来源 ID 关联：

```json
{
  "id": "my-retry-topic",
  "title": "客户端超时以后，服务端处于什么状态？",
  "summary": "通过重试情景，区分响应确认和业务提交。",
  "goal": "能判断为什么响应超时后仍可能产生重复副作用。",
  "prerequisites": [],
  "misconception": "超时并不保证服务端没有执行。",
  "explanation": [
    { "title": "分开两个事件", "body": "先判断业务是否提交，再判断客户端是否及时收到结果。" }
  ],
  "experiment": "retry",
  "sourceIds": ["payment-note"],
  "questions": [
    {
      "id": "my-retry-transfer-1",
      "prompt": "每次重试都换新幂等键，可以可靠去重吗？",
      "options": ["可以", "不可以"],
      "answer": 1,
      "explanation": "相同业务需要稳定身份，服务端才能识别重复。"
    }
  ]
}
```

题目 ID 在全项目唯一，答案从 0 开始。前置概念必须存在且无循环。新增内容不适合已有实验时可以省略 `experiment`，保留讲解与题目。

关联到源码：把概念 ID 加入对应 `nodes[].conceptIds`，`concept.sourceIds` 指向相应来源。仅文档主题可以让 `nodes/edges` 为空，用 `tour[].conceptId` 直接引导到概念。来源 `content` 可为空；如果没有正文，界面明确显示来源未嵌入。

### 来源与审核

来源相对路径用于对照快照，不会作为本机链接自动打开。外部参考放在可选 `url` 字段，仅接受 HTTP(S)。修改来源正文时重新计算 hash；脚本生成的样例会自动计算，手工填写的 hash 不能被当作独立核验证明。

先检查结论是否受来源支持，再运行实验判断假设和题目是否一致。给至少一位熟悉主题的人审核机制，再让目标读者完成新情景任务。自动校验只检查约定条件。

## 5. 新增实验

实验数据不接受自定义 JavaScript。扩展顺序：

1. 说明适用问题、输入范围、模型假设、关键输出和至少一个可反证的不变量。
2. 在 `src/core/project.ts` 的 `experimentKinds` 添加种类。
3. 在 `src/core/experiments.ts` 添加纯函数，返回时间帧、汇总、结论和假设。
4. 在 `src/features/ExperimentLab.tsx` 增加控件及可视化，保留单步、重置和键盘操作。
5. 加入模型不变量与浏览器关键流程验证，再为至少两个主题编写材料。
6. 运行 `npm run schema:generate`、`npm run check`、`npm run test:e2e`，重新导出演示。

现有模板的参数面板是固定的；材料暂不能自定义默认值和参数范围。参数仅影响当前内存中的实验，不随 HTML 分享保存，接收者从默认参数开始。

## 6. 可选 AI 讲解

Skill 默认由当前 Agent 完成讲解，再调用 lesson 合并，不使用本节的独立模型接口。以下仅是保留的高级 CLI 适配器：读取兼容 `chat/completions` 的服务，没有内置服务地址、账户或默认密钥。

```bash
cp .env.example .env.local
# 编辑 .env.local，填入自己的接口、模型标识和密钥

node --env-file=.env.local --import tsx src/node/cli.ts explain \
  .local/project.json \
  --question "cache 模块怎样合并并发请求？" \
  --background "理解 Promise，但没有实现过 single-flight" \
  --ai -o .local/explained.json

# 只有明确需要源码分析时再附带片段
node --env-file=.env.local --import tsx src/node/cli.ts explain \
  .local/project.json --question "cache 的失败清理有什么边界？" \
  --ai --include-source -o .local/explained-with-source.json
```

`npm run cli` 不自动加载 `.env.local`。你也可以先在 shell 导出三个环境变量，再使用 `npm run cli -- explain ...`。

| 配置                | 说明                                                            |
| ------------------- | --------------------------------------------------------------- |
| `AHATRACE_BASE_URL` | 服务根路径，包含所需 `/v1/` 等前缀；程序追加 `chat/completions` |
| `AHATRACE_MODEL`    | 该服务支持的模型标识                                            |
| `AHATRACE_API_KEY`  | 仅在本地 Node 进程请求头使用                                    |

远程地址要求 HTTPS；localhost / 127.0.0.1 / ::1 可用 HTTP。程序发送 `response_format: json_object`，服务需支持此参数及 JSON 输出。请求超时 45 秒，无自动重试；服务不兼容会明确失败。

默认发送问题、背景、最多 12 个选中节点及关联来源路径；搜索无匹配时使用前 12 节点。`--include-source` 每个关联来源最多发送 3000 字符。节点摘要也可能包含私有信息，调用目标是你自己配置的服务。模型输出需要审核，材料内会附加“AI 待审核”标记。

本次只用本地 mock 服务验证协议、默认不带正文、密钥不落入材料和非法答案拒绝；尚未验收真实服务效果。

## 7. 导出与再编辑

默认保存图文指南和可编辑 JSON；需要参数滑块、图谱点击或离线分享时才构建 HTML。markdown 保留为兼容的文字快照，不代替默认图解交付。

```bash
npm run cli -- finalize .local/visual.json --repo-root /原扫描根目录 -o .local/project-guide
npm run cli -- check .local/project-guide
# 局部讲解先准备相应图解
npm run cli -- finalize .local/topic-visual.json --repo-root /原扫描根目录 --mode focused -o .local/topic-guide
npm run build
npm run cli -- export .local/learned.json -o .local/guide.html
```

开发安装的 Skill `build-html` 在运行时目录构建；轻量发行安装已含模板，直接确认可用，后续 export 的相对输出仍属于目标项目。没有 HTML 模板时 export 明确失败，已有输出保留；context、lesson、diagram、guide、simulate 和 markdown 继续可用。

网页“导出 / 分享”可选完整材料、当前概念及必要前置、已追踪路径。JSON 可再编辑和导入；HTML 是可操作阅读器。

默认删除来源正文；勾选“附带源文件正文”会加入选定范围关联的完整文件，不只是某行片段。来源路径、讲解、题目、hash、警告仍会导出。学习记录和 API 配置不导出。

概念分享会附带前置概念及其来源，但只保留直接关联所选概念的项目节点。路径分享保留选定节点之间的关系和节点关联概念。所有结果重新通过契约校验。

离线 HTML 可以再导入 JSON 并再次导出。再导出会重置阅读器 DOM，不携带当前页面里显示过的文件和便签。浏览器允许本地存储时会保存学习进度，禁止存储时继续以内存状态使用。

## 8. 构建与发布准备

```bash
npm run format                # 格式化可维护源文件
npm run demo:generate         # 重新读取样例源码和文档，更新 hash
npm run schema:generate
npm run check
npm run test:skill            # 跨目录安装、默认纯命令闭环、可选 HTML
npm run test:e2e
npm run test:e2e:production   # 使用刚构建的 dist，独立启动 4187 端口
npm run test:cli              # 实际 CLI 命令与产物验收
npm run demo:export
npm run test:delivery         # 分别验收最终 HTML，更新 hash 与离线收据
npm run format:check
```

`test:e2e` 验证开发服务；`test:e2e:production` 验证生产预览，运行前需先构建且保持 4187 端口空闲。`test:cli` 使用独立临时目录，验证结束后清理，收据保存在 `.local/verification/cli-smoke.json`。

`dist` 可由普通静态服务器托管，`dist-examples/*.html` 可以直接发文件。正式部署由使用者配置。不要把 `.env.local`、`.local`、私有项目材料或测试私有输入作为公共静态资源部署。

## 9. 常见问题

| 现象                       | 处理                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| 导出提示模板未生成         | 执行 `npm run build` 后重试；修改阅读器后也需要重建模板               |
| 修改代码后离线演示还是旧版 | `npm run demo:generate` → `npm run build` → `npm run demo:export`     |
| 导入后没有知识点           | 普通图谱只带结构；添加 concepts，或显式运行 explain 生成草稿          |
| 地图没有某个节点           | 清空搜索、切“全部节点”；超过 48 个匹配时用关键词缩小范围              |
| 来源正文为空               | 导入图谱本来未含正文，或分享者默认去掉了正文                          |
| 路径不可达                 | 检查有向关系和输入范围；静态扫描可能遗漏动态依赖                      |
| 扫描超限                   | 缩小到业务子目录；不要直接扫描整个单体仓库                            |
| 模型调用报错               | 检查服务根路径、模型、密钥、JSON 参数支持和网络；旧文件保留           |
| Skill 没有出现             | 确认安装目标，保留知因目录；在新的 Agent 会话中加载，再用自然语言调用 |
| Skill 提示运行时不存在     | 重新安装完整项目；复制的技能可通过 AHATRACE_ROOT 指定运行时目录       |
| 本地 HTML 不保存进度       | 浏览器可能禁止 file 协议存储，不影响核心操作；可改用静态服务器        |
| 浏览器测试提示无 Chromium  | 执行 `npx playwright install chromium`                                |
| 4173 端口占用              | 换端口启动；跑端到端前确保 4173 上是本项目服务                        |

## 10. 兼容旧版材料与配置

旧 `$wanxing` 调用改用 `$ahatrace`。新安装器只管理 `ahatrace` 目录；如需移除旧入口，先确认 `wanxing` 是本项目的托管符号链接，只移除该链接，保留其他来源的技能。

旧 `.wanxing/` 目录和 `*.wanxing.json` 材料无需转换，原生契约仍为 `schemaVersion: 1`，CLI 按 JSON 内容识别，不按文件名判断。可以继续使用旧路径，工具不会批量重命名其他项目的文件。

优先使用 `AHATRACE_ROOT`、`AHATRACE_BASE_URL`、`AHATRACE_MODEL`、`AHATRACE_API_KEY`；对应的 `WANXING_*` 保留为读取别名，每个新变量存在时优先使用新值。运行时变量必须指向当前完整 AhaTrace 项目。默认 Skill 无需独立模型配置。

同一浏览器来源、相同材料身份下，阅读器优先读取 `ahatrace:*` 记录，缺失时读取 `wanxing:*`，后续保存到新键。清除记录或修改主题后新值优先，旧键不删除。换端口、跨域或重命名本地 HTML 路径后的存储不保证迁移。

旧 schemaVersion: 1 材料允许缺少 diagrams，读取时视为空数组；导出新完整项目指南前需要由 Agent 补充图解。

旧导出的 HTML 自带运行时代码，可以继续打开。新导出使用 `ahatrace-data` 容器，请使用当前构建模板重新生成。

## 轻量发行安装

GitHub 发行使用 `npm run release:prepare`，在 `dist-release/github/` 生成安装包、SHA256、版本清单和说明，按[跨平台安装步骤](RELEASING.md#install-a-prepared-archive)先校验再安装。兼容命令 `npm run release:pack` 仍可单独生成 `dist-release/ahatrace-1.0.0.tgz`。两者只制作本地资产，不发布到 registry 或 GitHub。使用者将已校验的包放到本机后：

```bash
npm install --prefix ~/.local/share/ahatrace --omit=optional --ignore-scripts --no-audit --no-fund /绝对路径/ahatrace-1.0.0.tgz
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs install-skill
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs doctor
```

`doctor.runtime` 应为 `compiled`。保留安装目录和本地安装包；Skill 链接到其中的完整资源，不依赖开发 checkout。也可使用安装目录中的 `.bin/ahatrace`；以下命令示例中的 `npm run cli --` 可替换为该可执行路径。发行包包含已审查的 `examples/` 输入，执行样例时可先进入 `node_modules/ahatrace`，或将输入路径改为该目录下的绝对路径；产物输出到自己的工作目录。新目录可离线安装已获得的 tgz，核心命令没有需要下载的运行依赖。外部 Graphify 引擎和浏览器始终可选，不包含在核心包中。

正式 `finalize` 的实际字形检查和 `--png` 需要可选的 `@playwright/test` 与已准备好的 Chromium。可显式运行 `npm install --prefix ~/.local/share/ahatrace --no-save --ignore-scripts --no-audit --no-fund '@playwright/test@^1.58.2'`，再执行该安装目录内 Playwright CLI 的 `install chromium`；完整命令见跨平台安装步骤。工具不会代为安装或下载。缺少浏览器时使用 `guide`，收据明确 `browser=skipped`；不能称为正式字形验收。发行包已带离线模板，`export` 不需要先构建；`build-html` 仅确认模板可用。

## 多语言引擎、缓存与中文检索

默认保持轻量 JS/TS 内存绑定。需要 Python、Rust、C#、Go、Java AST 时，明确提供受信 Graphify 源目录及已安装解析依赖的 Python：

```bash
npm run cli -- scan /项目根目录 --source src --source core/src \
  --engine graphify --graphify-root /Graphify安装目录 \
  --python /Python虚拟环境/bin/python --cache .local/analysis-cache \
  -o .local/multilang.json
```

已验证 Graphify `0.9.105`（固定源码提交 `5eedffa87476a063a05bed96f17275ed63f05c1a`），其他版本需自行运行专项验收，不承诺私有库 API 恒定。解析器所需 Python 包由使用者准备；不自动安装 Graphify、目标依赖、模型或服务。适配只调用 Graphify 的 AST 提取库；选定完整源码复制到隔离目录后才传入解析器，不向它暴露目标项目路径、配置、隐藏项或未选依赖。JS/TS 继续使用内置绑定器；片段不解析。网络连接被禁用，子进程限 60 秒、8 MiB 输出，语法错误、缺语法包及上游失败明确报告。

语言域分别绑定，避免同名 Python/Rust 文件互相连接；跨语言 FFI、宏展开、反射和运行分派不自动推断。Graphify 未解析端点作为带来源的诊断，不写成悬空关系或虚构实体。源码中存在的同名符号不意味着它们共享绑定。

`--cache` 也适用于默认 JS/TS。每次仍读取当前选定来源，按内容与解析器版本判断复用：JS/TS 以保守的依赖组件缓存，相关组件变动后整体重绑；Graphify 按源码/语法版本缓存，并在选定内容或成员变化时保守重建该语言域，其他语言仍可复用。缓存目录可能含解析事实与源码线索，按本地材料保管。删除/重命名后从当前选择重组，旧缓存条目不会被枚举回图中；缓存不自动清理，可整体删除后冷扫。Graphify 固定隔离目录用独占创建防并发冲突，异常遗留时确认无进程后删除提示的工作目录。缓存损坏明确失败，不能偷偷将旧结果当新证据。

这属于扫描事实的增量复用/重建，**不自动更新旧指南的断言、来源 hash 或图解**。已有材料仍用 `impact` 找复核范围，由 Agent 补读、修改草稿并重新 `finalize`。解析重建和语义复核分别报告。

中文问题可以显式提供词表，例如 `vocabulary.json`：

```json
{ "合并请求": ["loadSingleflight"], "缓存": ["cache"] }
```

```bash
npm run cli -- search examples/learning-project.ahatrace.json \
  --query "合并请求" --vocabulary vocabulary.json
```

每个展开词必须出现在当前图的名称、路径、标签或职责等词汇中，每项最多六个词。输出 `expansion` 公开原词、备选词及 `explicit-vocabulary` 依据；每个原查询词之间仍为 AND，同一词的备选为 OR。不接 embedding，不从中文问题猜一个最高分符号；无匹配仍失败，同名候选及省略信息照常返回。核对实际节点后再交给 `context/plan --nodes`。

## 语义导览与受众版本

结构阅读计划只提供候选入口。Agent 根据真实任务编写 `tour` 草稿，每步有职责说明、精确来源和 `learning`：

```json
{
  "steps": [
    {
      "id": "expert-cache",
      "title": "共享 Promise 的异常边界",
      "description": "沿 finally 检查失败后的释放，分析多进程隔离。",
      "nodeIds": ["file:cache.ts"],
      "conceptId": "singleflight",
      "sourceRefs": [{ "sourceId": "s:1", "line": 9, "endLine": 18 }],
      "learning": {
        "view": "mechanism",
        "audience": "experienced",
        "question": "失败后能重新回源吗？其他进程会共享这个 Map 吗？",
        "diagramIds": ["shared-promise-sequence"],
        "prerequisites": [],
        "example": "首次读取拒绝，再让四个 worker 同时请求。",
        "checkpoint": "区分 finally 清理、底层取消和跨进程协调。"
      }
    }
  ]
}
```

ID 和行号仅适用随仓库提供的学习样例，其他项目必须核对实际材料。`view` 为 `structure/business/mechanism`，`audience` 为 `all/newcomer/experienced`，`prerequisites` 引用知识点 ID。业务步骤不能由目录名生成。草稿合并、按受众计划和交付：

```bash
npm run cli -- tour .local/visual.json --draft tour.json -o .local/narrated.json
# 已存在同 ID 时需明确 --replace
npm run cli -- plan examples/learning-project.ahatrace.json --audience newcomer
npm run cli -- plan examples/learning-project.ahatrace.json --audience experienced
npm run cli -- finalize examples/learning-project.ahatrace.json \
  --audience experienced --repo-root examples/cache-service -o .local/expert-guide
```

入门计划先结构、业务、机制；深入计划先机制和约束。样例中前者解释 key 如何传递、命中/等待/回源分支；后者选共享 Promise 时序图，解释失败清理与进程边界。受众真实改变导览路径、例子和完成判断，图解仍与同一材料契约一致。`guide/finalize --audience` 将选定路径保存进交付的 project.json，指纹覆盖该版本。计划报告未安排的节点与步骤；它不表示语义已经完整。HTML 的背景便签仍仅为本地便签，不会自行生成这些语义版本。

## 机制断言与真实任务评估

`examples/learning-project.ahatrace.json` 是可复核的完整样例，由 `npm run demo:generate` 生成。知识点的可选 `mechanism` 保存问题、逐条断言（`basis=source/inference/observation`、sourceRefs、边界）、条件反例、显式迁移题 ID、验证方法/结果/限制。断言来源进入 context、来源新鲜度索引、impact 与分享包，不能因只藏在机制字段而丢失。教学模型验证必须绑定实际支持的 experiment，其他主题可以使用 source-review/project-test 记录，但工具不会替作者判定记录语义为真。

题目可选 `kind=recall/transfer`，旧未标记题目按理解题处理。开放任务使用概念的可选 `tasks`，包含全局唯一 id、`kind=understanding/transfer`、prompt、expectedOutcome 和有唯一 ID 的 rubric 评分项。它们用于提交真实链路分析、反例时间线或改动设计产物，不能只靠选择题声称能完成工作任务。

```bash
npm run cli -- assess examples/learning-project.ahatrace.json --phase pre -o .local/pre-tasks.json
npm run cli -- assess examples/learning-project.ahatrace.json --phase post -o .local/post-tasks.json
npm run cli -- assess examples/learning-project.ahatrace.json --phase transfer -o .local/transfer-tasks.json
```

发题包不包含答案、解析或 expectedOutcome。按 responseTemplate 填写真实记录：唯一 id、匿名 participant、actor（`human/agent/fixture`）、materialFingerprint、阶段、startedAt/finishedAt，answers 中的 choice 从 0 开始。开放任务 taskResponses 附实际回答、reviewer、每项判断与理由，以及本地产物相对路径和 SHA256。模板中的 null 必须填写，不能将模板当观测数据。证据可以是分析文档、测试收据或代码文件，工具只读并核验指纹，**不会执行其中的脚本或测试命令**。

```bash
npm run cli -- score examples/learning-project.ahatrace.json \
  --draft .local/actual-pre.json --evidence-root /评估产物根目录 -o .local/pre-score.json
# actual-attempts.json 为各阶段原始作答记录的数组，不能用已计算的分数替代
npm run cli -- evaluate examples/learning-project.ahatrace.json \
  --draft .local/actual-attempts.json --evidence-root /评估产物根目录 -o .local/evaluation.json
```

必须逐题、逐任务和逐评分项覆盖；错误指纹、重复/遗漏、无效选项、倒置时间、同一参与者同阶段多份记录均拒绝。开放任务只有所有评分项通过才算该任务正确，选择题每题一项，accuracy 的分母为当前阶段全部题目与任务数。证据缺失、越界或字节变化时 CLI 不接受记录。审核理由属于记录者判断；文件 hash 一致不能证明答案正确，也不防作弊。

报告逐人配对前测/后测正确率与耗时差，迁移题/任务另列正确率和耗时；缺阶段明确列出，不自动挑较高分。真人、Agent、夹具分开，空记录返回零参与者与未验证状态，不制造样本。前后测使用同组题，有重复作答效应，且未设计随机对照，因此 learningEffect 保持 unverified。当前机器回归证明评估链路可用，不能替代实际参与者研究、因果学习收益或生产改动验收。

## 材料语义、完整 HTML 与正式复核

Project v1 的可选 materialType 为 code/document/knowledge。显式值优先；旧非 authored 材料保留代码语义，旧 authored 按代码语言/符号线索识别代码，有其他来源时视为文档，无来源时视为知识主题。lesson 保留合并前材料类型。文档与知识材料以“材料摘录／教学归纳／实证观测”展示原有 evidence，含义与证据强度不升级；外部网页只在正文提供链接时仍未核验新鲜度。理解题 kind=recall（旧缺省相同）与 kind=transfer 分别标注。

HTML 阅读器展示语义导览的问题、例子、前置、检查点和配图跳转，可按已保存的入门／深入导览切换；机制的逐条断言、独立来源、反例、验证结果和实际任务同样保留。开放任务的复核参考折叠显示，网页不执行产物；实际评估继续使用 assess/score/evaluate。阅读深度便签与受众路径是独立设置。

实际复核后生成新包：

```bash
npm run cli -- review-template .local/guide -o .local/review.json
# 填写真实复核者、时间、局限和每张图的四项判断
npm run cli -- review .local/guide --draft .local/review.json -o .local/reviewed
npm run cli -- check .local/reviewed
```

review.json 的 reviewer={id,actor} 中 actor 仅支持 human/agent，Agent 自查填 agent；reviewedAt 是 ISO UTC 时间，limitation 说明范围。diagrams[].checks 包含 mainPath/exceptions/sources/readability，每项 {result,evidence}；result 为 passed/not-applicable/failed，evidence 写具体来源/图中对象与理由。主链路和可读性不能免检。模板中的 materialHash 与 artifacts 绑定 project.json、guide.md 和配图等全部原始成品；缺图、错误指纹、失败判断或未填项均拒绝。

复核版保留原有来源验收信息，新增 review.json、review 阶段与 visualReview=passed，check 返回实际 reviewer；原包不变，目标目录不能覆盖。未请求仍为 not-requested，旧收据兼容。复核不会读取当前目标来源、重跑其代码或证明真人身份；源码变化应重新 finalize，未签名记录也不构成防伪或学习收益证明。

## 分能力环境诊断

已安装 Skill 的 doctor 分别报告 core、html、browser、graphify，每项给出 available/missing/partial/not-checked 和必要修复建议。core 实际启动本工具 CLI --help，开发安装另检查 tsx/typescript/zod；退出码 0 和 ready=true 仅表示核心启动通过。HTML 只检查模板存在，browser 只检查 Playwright 与 Chromium 可执行文件存在，不启动浏览器或宣称字形验收通过。

```bash
node skills/ahatrace/scripts/ahatrace.mjs doctor
node skills/ahatrace/scripts/ahatrace.mjs doctor --graphify-root /受信目录 --python /已有环境/bin/python
```

Graphify 检查目录、Python 和语言模块的可发现性，不导入目标代码、不自动下载任何组件；真正引擎兼容性需专项扫描验证。依赖缺失时在源码运行时目录执行 npm ci；需要正式 finalize 时显式准备 Chromium。发行包核心保持无运行依赖。
