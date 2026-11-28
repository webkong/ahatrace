# AhaTrace · 知因

**读懂项目，知其所以然。**

[English](README.md) · [使用与创作指南](docs/USAGE.md) · [架构](docs/ARCHITECTURE.md)

AhaTrace 是一个理解本地项目与技术知识点的 Agent Skill。在你正在使用的 AI 编程工具里提问，它帮助 Agent 追踪有来源的结构关系、阅读相关代码、生成讲解与迁移题，并运行可重复实验。完整项目默认交付图文一体的理解指南：先看架构，再看核心流程和关键机制，每张图都有结论、讲解和源码依据。需要交互或分享页面时再导出 HTML。

![图文指南的实际架构配图](docs/screenshots/diagram-guide.png)

按需 HTML 同步保留语义导览、机制与实际任务；材料标签区分代码、文档和知识主题。完成实际逐图检查后可用 `review-template` / `review` 生成绑定成品指纹的复核版，Agent 自查与真人复核分别标识。`doctor` 分项诊断核心、HTML、浏览器及可选引擎，详见[使用指南](docs/USAGE.md)。

## 快速开始

需要 **Node.js 22.12+** 和 npm。下载或克隆本仓库到一个长期保留的目录，在该目录执行：

```bash
npm ci
npm run skill:install
```

已有轻量发行资产时，核心流程不需要源码、tsx、Vite 或完整开发依赖。将安装包、`SHA256SUMS`、`release-manifest.json` 和 `RELEASE_NOTES.md` 放在当前目录，在 macOS 或 Linux 校验：

```bash
shasum -a 256 -c SHA256SUMS
```

确认每个文件均显示 `OK` 后安装：

```bash
npm install --prefix ~/.local/share/ahatrace --omit=optional --ignore-scripts --no-audit --no-fund "$PWD/ahatrace-1.0.0.tgz"
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs install-skill
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs doctor
```

发行包自带编译 CLI、完整 Skill 和离线 HTML 模板。实际字形检查与 PNG 输出需显式安装可选的 `@playwright/test` 和 Chromium；Windows 步骤、Linux 校验替代命令及浏览器组件安装见[跨平台安装说明](docs/RELEASING.md#install-a-prepared-archive)。维护者可用 `npm run release:prepare` 生成资产，此命令不会发布到 npm 或 GitHub。

在待分析项目中开启新的 Agent 会话，输入：

```text
使用 $ahatrace 分析当前项目，找到请求入口和核心调用链，
解释值得学习的知识点，用合适的实验验证机制，
交付包含架构图、流程图和机制图的图文指南。
```

默认流程使用当前 Agent，**无需构建 HTML、启动网页或额外模型密钥**。安装器链接完整 Skill 目录，应保留所使用的源码仓库及依赖，或发行包的安装目录。

默认安装到 Codex 技能目录并尊重 `CODEX_HOME`，也支持：

```bash
npm run skill:install -- --agent claude-code
npm run skill:install -- --agent agents
npm run skill:install -- --target /你的技能目录
npm run skill:install -- --uninstall
```

安装器保留其他来源的技能。自定义位置卸载时需使用相同参数；不同宿主的自动发现与生成质量见[使用指南](docs/USAGE.md)。
通过发行包安装时，也可在安装目录的 `ahatrace.mjs install-skill` 后直接传入相同的 `--agent`、`--target` 或 `--uninstall` 选项。

## 可以这样用

```text
使用 $ahatrace 解释这个项目的登录流程，给出源码位置和不确定的推断。

比较 60 个并发缓存未命中在开启、关闭 singleflight 时的结果，
再考我一道四个独立进程的迁移题。

把讲解保存为含实际配图的 guide.md，并保留 SVG 和可编辑 JSON。

导出为可以断网阅读、改参数和答题的 HTML。
```

扫描支持版本化增量缓存；中文问题可通过显式词表映射到实际符号。语义导览按结构、业务和机制分层，为入门/深入读者选择不同问题、例子与检查点。机制关联来源断言、反例、实验与迁移任务；评估支持实际产物、评分理由、文件指纹和配对耗时，不虚构真人学习收益。

Skill 以统一的范围、证据、主链路、反例与交付复核协议约束分析覆盖，帮助不同 Agent 形成接近的产物标准；跨 Agent 效果尚需实际对比。

已实现本地扫描、Understand-Anything / Graphify JSON 导入、有向路径与范围上下文、讲解合并校验，以及 singleflight、重试/幂等、TTL 抖动三个确定性实验。阅读器提供地图、导览、知识点、便签和本地学习记录。

## 命令行

在 AhaTrace 仓库执行：

```bash
npm run cli -- scan /你的项目/src -o .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":true}'
# Agent 阅读源码、写好讲解与图解草稿后
npm run cli -- lesson .local/project.json --draft .local/lesson.json -o .local/learned.json
npm run cli -- diagram .local/learned.json --draft .local/diagrams.json -o .local/visual.json
npm run cli -- finalize .local/visual.json --repo-root /path/to/project/src -o .local/project-guide
npm run cli -- check .local/project-guide
```

从其他项目执行时，使用 `skills/ahatrace/scripts/ahatrace.mjs` 的绝对路径。输入输出相对路径始终属于当前目标项目；`doctor` 检查运行时，`--help` 列出完整命令。

默认图文包包含 `guide.md`、`diagrams/*.svg` 、`project.json` 和 `verification.json`。图解按主链路构图，使用语义类型、分组边界和贴近箭头的关系标签；扫描结果需要 Agent 阅读来源后组织成图，不能把文件节点表当架构图。创作格式见[图解契约](skills/ahatrace/references/visual-authoring.md)。

`finalize` 统一核验来源、几何、实际字形与配图引用，附产物指纹收据，来源过期即停止。使用后台断网 Chromium 验收，不需要打开页面。`check` 复核产物有无改动。使用新目录，默认不附源码正文。单知识点可用 `--mode focused`；宿主不显示 SVG 时加 `--png`，需本机已有 Playwright Chromium。`guide` 保留无浏览器兼容路径，收据明确跳过的检查。两种方式均无需 HTML 构建。显式 `--archify-root` 可使用 Archify 四种原生编译器，HTML 阅读器继续使用内置渲染。原 `markdown` 命令继续提供兼容文字快照。

已有材料可在 guide/finalize 中加 `--concept <id>` 或 `--nodes <id,id>`，直接生成局部图文包，默认 focused，附纳入指纹的 `scope.json` 保留/省略清单。只核验保留的来源，范围外仍未核验；缺少相关图解就停止。单独使用 `--mode focused` 只改变图型要求，不裁剪内容。完整参数见[使用文档](docs/USAGE.md#图解创作与导出)。

## 按需导出 HTML

```bash
npm run build
npm run demo:export
# 本地打开 dist-examples/ahatrace-demo.html

# 或导出自己的材料
npm run cli -- export .local/project.json -o .local/project.html
```

生成的五份演示覆盖缓存请求、singleflight、重试、TTL 和纯文档支付案例。HTML 属于构建产物，不提交 Git。开发阅读器时先构建，再运行 `npm run dev`。

![可选的项目地图阅读器](docs/screenshots/project-map.png)

## 能力边界与数据

扫描只读取本地文本，不执行目标代码。默认 JS/TS 提供有限 AST 分析；显式选择本地 Graphify 可增加 Python/Rust/C#/Go/Java AST 解析，其余语言保留文件级节点。可重复使用 `--source`，在统一根目录内选择相对文件、目录或 `file.ts:20-60` 行段；片段保留真实行号与 hash，只建立文件节点。默认预算为 150 个候选文件和 6 MiB 来源正文，可通过 `--max-files`、`--max-bytes` 调整，0 取消对应预算；仍受单份材料 500 来源、2000 节点、8000 关系及 8 MiB JSON 契约上限约束。大仓库按模块分析和分别交付。静态关系、教学模拟和真实生产行为分别对待。

`search --query` 支持名称/路径排序、匹配理由与同名候选，显式 `--include-source` 才检索快照正文并返回真实行列窗口；核对后将明确 nodeId 交给 context/plan。分数是词面相关性，不是正确率。

JS/TS 已支持顶层箭头/函数表达式、默认函数入口及显式重导出别名。仅在已选快照内作内存符号绑定，排除局部遮蔽的误连，并报告未解析模块和导出冲突；不加载目标 tsconfig 或依赖。可用 `examples/function-entry` 验证入口链，详见[扫描覆盖范围](docs/USAGE.md#扫描覆盖范围)。

来源变化后，用 `impact --repo-root` 定位节点、知识点、导览与图解的复核候选；可选 `--include-callers` 追踪静态入口，`--include-diff` 用保留的本地快照返回带真实行号的新旧源码片段并公开省略。报告区分证据、内容引用与结构关联，保留原材料供补读和重新创作。

工具没有遥测；Skill 读取的内容进入当前 Agent 上下文，遵循宿主的数据配置。原始扫描 JSON 可能含源码，分享导出默认去掉来源正文。独立模型适配仅在显式运行 `explain --ai` 并提供配置时发起请求。分享前请阅读[安全与数据说明](SECURITY.md)。

## 开发与贡献

```bash
npm ci
npm run check
npm run test:skill
npm run test:cli
npx playwright install chromium
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
npm run format:check
```

详细说明见[使用指南](docs/USAGE.md)、[测试与 CI](docs/VERIFICATION.md)、[贡献指南](CONTRIBUTING.md)和[变更记录](CHANGELOG.md)。唯一 Agent 规则文件为 [AGENTS.md](AGENTS.md)。旧版材料、配置和学习记录的兼容方式集中在使用指南中。

## 许可证

[MIT](LICENSE)。
