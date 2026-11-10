# AhaTrace · 知因

**读懂项目，知其所以然。**

[English](README.md) · [使用与创作指南](docs/USAGE.md) · [架构](docs/ARCHITECTURE.md)

AhaTrace 是一个理解本地项目与技术知识点的 Agent Skill。在你正在使用的 AI 编程工具里提问，它帮助 Agent 追踪有来源的结构关系、阅读相关代码、生成讲解与迁移题，并运行可重复实验。日常在对话中完成，需要保存时输出 Markdown/JSON，需要交互或分享时再导出 HTML。

## 快速开始

需要 **Node.js 22.12+** 和 npm。下载或克隆本仓库到一个长期保留的目录，在该目录执行：

```bash
npm ci
npm run skill:install
```

在待分析项目中开启新的 Agent 会话，输入：

```text
使用 $ahatrace 分析当前项目，找到请求入口和核心调用链，
解释值得学习的知识点，用合适的实验验证机制，并保存 Markdown 学习文档。
```

默认流程使用当前 Agent，**无需构建 HTML、启动网页或额外模型密钥**。安装器链接完整 Skill 目录，运行时仍在本仓库，因此应保留本项目及依赖。

默认安装到 Codex 技能目录并尊重 `CODEX_HOME`，也支持：

```bash
npm run skill:install -- --agent claude-code
npm run skill:install -- --agent agents
npm run skill:install -- --target /你的技能目录
npm run skill:install -- --uninstall
```

安装器保留其他来源的技能。自定义位置卸载时需使用相同参数；不同宿主的自动发现与生成质量见[使用指南](docs/USAGE.md)。

## 可以这样用

```text
使用 $ahatrace 解释这个项目的登录流程，给出源码位置和不确定的推断。

比较 60 个并发缓存未命中在开启、关闭 singleflight 时的结果，
再考我一道四个独立进程的迁移题。

把讲解保存为 Markdown 和可编辑 JSON。

导出为可以断网阅读、改参数和答题的 HTML。
```

已实现本地扫描、Understand-Anything / Graphify JSON 导入、有向路径与范围上下文、讲解合并校验，以及 singleflight、重试/幂等、TTL 抖动三个确定性实验。阅读器提供地图、导览、知识点、便签和本地学习记录。

## 命令行

在 AhaTrace 仓库执行：

```bash
npm run cli -- scan /你的项目/src -o .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":true}'
npm run cli -- markdown .local/project.json -o .local/guide.md
```

从其他项目执行时，使用 `skills/ahatrace/scripts/ahatrace.mjs` 的绝对路径。输入输出相对路径始终属于当前目标项目；`doctor` 检查运行时，`--help` 列出完整命令。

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

扫描只读取本地文本，不执行目标代码。JS/TS 仅提供有限 AST 分析，其他支持语言先建立文件节点。当前上限为 150 个候选文件和 6 MiB 来源正文，建议扫描需要理解的子目录。静态关系、教学模拟和真实生产行为分别对待。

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
