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

Skill 的脚本位于 `skills/ahatrace/scripts/ahatrace.mjs`。使用其绝对路径，从待分析项目目录运行；即使目标路径含中文、空格，也不会把输入解析到知因仓库。`doctor` 显示运行时位置；复制安装 Skill 时可用 `AHATRACE_ROOT` 显式指向完整项目。技能文件本身不是独立运行时，不支持只复制一个 SKILL.md 使用。

仅想体验展示效果，先执行 `npm run build` 和 `npm run demo:export`，再打开生成的 `dist-examples/ahatrace-demo.html`。修改阅读器时，在项目根目录执行 `npm run build`、`npm run dev -- --port 4173`，再打开 `http://127.0.0.1:4173/`。构建仅为阅读器和 HTML 导出准备资源。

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

支持扩展名：JS/TS 系列、Markdown、Python、Go、C#、Rust、Java、Vue、Svelte。JS/TS 有有限 AST 解析，其余只建立文件或文档节点并显示限制。

不运行项目、不安装目标依赖；不读取 dotfile 和软链接，不按 `.gitignore` 动态配置忽略；固定跳过 node_modules、dist、build、vendor 等目录。单文件超过 80000 字节或含二进制 NUL 时跳过并记录，全部被跳过则失败；总量超过 6 MiB 或候选文件超过 150 时停止。JS/TS 的函数重载与 interface 声明合并不会生成重复节点。请优先扫描需要讲解的子目录。生成 JSON 包含成功读取的源码快照，即使导出 HTML 默认会去掉这些正文，原 JSON 仍需按其内容保管。

### 不依赖 HTML 的 Agent 命令

以下示例在知因仓库运行。Skill 内部通过绝对 runner 路径提供同一组命令，无需改变目标项目工作目录。

```bash
npm run cli -- context .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- context .local/project.json --from file:main.ts --to file:database.ts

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

context、simulate、markdown 默认写 stdout，可用 `-o` 写入文件。context 的 query、nodes、from/to 三种范围互斥；默认前 12 节点，可用 `--limit 1–50` 调整。无匹配不会回退到无关节点。有向路径不可达或超过上限时明确失败。

context 默认只含来源元数据；`--include-source` 每来源至多 3000 字符、总计 24000 字符，截断会标记。若要核对完整代码，由 Agent 读取来源文件或原始快照。simulate 只接受对应模型的范围内整数和 JSON boolean，未知参数拒绝，返回实际参数、指标、帧、结论和假设。

`lesson` 接收完整 Concept 外加 `nodeIds`，原项目不变。重复 ID 默认拒绝，明确更新时加 `--replace`，节点关联按新草稿更新。结构通过不表示事实经过专家审校。契约与完整示例见 [Skill 创作参考](../skills/ahatrace/references/authoring.md)。

### 图解创作与导出

完整项目至少有架构全景、核心流程、关键机制三类图，单知识点至少有一张相关图。先定主链路，再布置分支、存储、返回通道与真实边界；关系标签直接显示在连线附近。不要把段落塞进重复卡片，细节放正文。

Agent 按[图解契约](../skills/ahatrace/references/visual-authoring.md) 创作结构化草稿，用 diagram 合并；重复 ID 需显式 --replace。受控 SVG 支持自由构图、语义节点、边界分组、主链路和几何检查，不接受任意 SVG/HTML。旧材料没有 diagrams 仍可读取，但完整 guide 会要求补图。

finalize 依次检查契约、来源、几何、实际字形和配图引用，最后发布整个新目录。--repo-root 必须是原始扫描根目录：例如 scan ./src，核验时也指向 ./src。发现来源过期即停止并列出受影响对象；缺少 hash 的来源为 unverified。--png 额外保留 PNG 并用于指南配图。后台验收需要本机已有 Playwright Chromium，断网、禁用脚本，不打开阅读器或自动安装浏览器。guide 是无浏览器兼容路径，verification.json 中明确 browser=skipped。已有目录均不覆盖。

check 核对收据与产物 SHA256，发现缺失或改动会失败。收据是本次机器检查记录，没有签名，也不证明内容语义或来源可信。仍需用 verify-sources 重新核验当前仓库。可选 --archify-root 使用完整本地 Archify 的四种专用编译器；图型与限制见[图解契约](../skills/ahatrace/references/visual-authoring.md)。HTML 阅读器继续使用内置渲染。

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

Skill 的 `build-html` 命令在运行时目录构建，后续 export 的相对输出仍属于目标项目。没有 HTML 模板时 export 明确失败，已有输出保留；context、lesson、diagram、guide、simulate 和 markdown 继续可用。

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
