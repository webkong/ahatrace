# AhaTrace · 知因

**读懂项目，知其所以然。**

**在当前 Agent 中读懂项目、讲清知识点、用实验验证机制。Skill 主入口，HTML 按需导出。**

在你正在使用的 AI 编程工具里提出问题，知因帮助 Agent 扫描本地项目、追踪有来源的结构关系、按需阅读源码，生成讲解与迁移题，并运行可重复实验。日常使用直接在对话中完成，需要保存时输出 Markdown/JSON，需要交互或分享时再导出单文件 HTML。

## 安装 Skill

需要 Node.js 22.12+ 和 npm。将完整项目放到一个保留的本地目录，在该目录执行：

```bash
npm ci
npm run skill:install
```

默认安装到当前用户的 Codex 技能目录（尊重 `CODEX_HOME`），通过链接复用本项目运行时，不复制源码或依赖。保留项目目录；在新的 Agent 会话中调用：

```text
使用 $ahatrace 分析当前项目，找到请求入口和核心调用链，
解释其中值得学习的知识点，并用实验验证机制。
```

首次使用**不需要 `npm run build`、启动网页或配置额外模型密钥**。讲解使用当前 Agent 的模型能力；工具不另外调用模型接口。

也可以安装到其他 Agent 的技能目录：

```bash
npm run skill:install -- --agent claude-code
npm run skill:install -- --agent agents
# 自定义技能父目录
npm run skill:install -- --target /你的技能目录
# 仅移除本项目安装链接
npm run skill:install -- --uninstall
```

安装器不会覆盖已有其他来源的同名 Skill。需要迁移知因运行时目录时，在新的目录重新运行安装器；若目标仍链接旧目录，应先用旧目录安装器卸载或手动移除已确认的旧链接。

从旧版“万星”升级时，改用 `$ahatrace`；旧 JSON 可直接导入，环境变量和同来源浏览器记录保持读取兼容。安装迁移与品牌约定见 [品牌与迁移](docs/BRAND.md)。

## 直接这样用

```text
使用知因解释这个项目的登录流程，给出源码位置和不确定的推断。

使用知因解释 singleflight。假设有 60 个并发请求，
分别计算开启和关闭合并的结果，再考我一道跨进程的迁移题。

把刚才的讲解保存为 Markdown 和可继续编辑的 JSON。

把这份材料导出成可以断网操作的 HTML，发给同事阅读。
```

Skill 会根据任务选择范围：局部问题直接阅读相关代码，完整项目分析先扫描小目录，讲解需要保存时再合并知识点。扫描不会自动证明运行时行为；解释、来源、实验假设与自测题分别呈现。

## 不依赖网页的命令入口

在知因项目目录可用 `npm run cli -- ...`：

```bash
npm run cli -- scan /你的项目/src -o .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":true}'
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":false}'
npm run cli -- markdown .local/project.json -o .local/guide.md
```

安装后的 Skill 使用自己的 `scripts/ahatrace.mjs` 作为入口，可以从任意目标项目目录运行；输入/输出相对路径始终属于目标项目。`doctor` 检查运行时，`--help` 列出全部命令。需要保存新讲解时，由当前 Agent 写草稿，再用 `lesson` 合并并校验，不需要单独的模型 API。

## 按需 HTML

需要点击地图、拖动滑块、播放实验或分享独立文件时，在知因项目目录构建一次，然后导出：

```bash
npm run build
npm run cli -- export .local/project.json -o .local/project.html
```

Skill 也能在对话中完成这一步，使用 `build-html` 构建运行时，再将 HTML 写到目标项目目录。无需常驻网页服务。开发阅读器时才运行 `npm run dev -- --port 4173`。

可以直接打开现成的[完整离线案例](examples/ahatrace-demo.html)体验展示层：

| 材料                                              | 可以验证什么                         |
| ------------------------------------------------- | ------------------------------------ |
| [一条请求的缓存之旅](examples/ahatrace-demo.html) | 项目地图、阅读路径、三个知识点与来源 |
| [并发与共享任务](examples/singleflight.html)      | 12 次和 1 次回源的区别               |
| [超时与幂等](examples/retry.html)                 | 响应超时、重试和重复副作用           |
| [TTL 到期峰值](examples/ttl.html)                 | 改变抖动窗口，观察峰值与总量         |
| [纯文档：支付重试](examples/payment-retry.html)   | 无源码的主题也能复用实验             |

![可选的项目地图阅读器](docs/screenshots/project-map.png)

## 能力与边界

- 本地扫描、UA/Graphify JSON 导入、带证据标签的有向路径和范围上下文。
- 当前 Agent 编写讲解、误区和迁移题，通过 `lesson` 合并到统一材料契约。
- 三个确定性实验：singleflight、retry、TTL；JSON 返回参数、指标、时间帧与假设，支持对话里比较。
- Markdown 学习文档和可编辑 JSON；按需导出完整项目、概念及前置、节点子图的交互 HTML。
- 可选阅读器提供主题、导航、便签、答题与本地学习记录。

工具不主动上传代码或记录；Skill 读取的材料会进入当前 Agent 上下文，遵循所用平台的模型与隐私配置。独立的 `explain --ai` 保留为高级兼容入口，需显式配置和调用，不是默认流程。

分享默认删除来源正文和上游原始节点 ID，保留讲解、路径和 hash；原始扫描 JSON 仍可能含源码。学习记录不进入导出文件。

当前面向小型项目和教学材料：最多扫描 150 个候选文件，地图一次绘制前 48 个匹配节点；JS/TS 仅有限 AST 和相对导入，其余支持语言先建立文件节点。静态关系、教学模拟、专家审校和真实学习效果是不同的证据。

## 验证

```bash
npm run typecheck
npm test
npm run test:skill             # 独立目标目录，无构建/网页/模型密钥的默认闭环
npm run check                  # 含普通和 portable 双构建
npm run test:cli
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
npm run format:check
```

首次运行浏览器测试前执行 `npx playwright install chromium`。`test:skill` 的默认闭环在没有 HTML 模板的隔离运行时中完成，最后才加入阅读器源码，通过实际 `build-html` 入口构建并验证可选导出。

| 文档                                   | 内容                             |
| -------------------------------------- | -------------------------------- |
| [Skill 定义](skills/ahatrace/SKILL.md) | Agent 工作流程与运行入口         |
| [使用指南](docs/USAGE.md)              | 安装、命令、创作、HTML 与排错    |
| [产品方案](docs/PRODUCT.md)            | Skill 主入口的定位与范围         |
| [架构](docs/ARCHITECTURE.md)           | 核心、Node、Skill 与阅读器边界   |
| [品牌与迁移](docs/BRAND.md)            | 命名、旧材料、配置与学习记录兼容 |
| [验收记录](docs/VERIFICATION.md)       | 自动化证据与未验证范围           |
| [贡献指南](CONTRIBUTING.md)            | 知识点、实验和问题报告           |

唯一项目 Agent 规则文件为 [AGENTS.md](AGENTS.md)。
