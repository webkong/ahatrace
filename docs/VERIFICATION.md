# 测试与 CI

本页维护可复现的检查方法和覆盖范围。单次运行的原始日志、绝对路径与输入摘要不进入源码仓库；旧阶段报告可从 Git 历史查看。GitHub CI 的结果以实际工作流运行记录为准。

## 本地运行

需要 Node.js 22.12+ 和 npm。首次安装浏览器测试环境：

```bash
npm ci
npx playwright install chromium
# Linux CI 同时安装系统库：npx playwright install --with-deps chromium
```

从仓库根目录执行：

```bash
npm run check
npm run test:skill
npm run test:cli
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
npm run format:check
```

`check` 包含 strict 类型检查、核心/Node/学习材料测试，以及普通和单文件双构建。Skill 验收覆盖跨目录默认图文闭环和按需 HTML；CLI 与浏览器分别验证实际命令和阅读流程。数量随功能调整，结果以当前命令退出码和收据为准。

开发服务测试使用 4173，可复用同端口的本项目 Vite 服务；生产测试使用 4187 并独立启动预览，不复用开发服务。先构建，再执行生产、CLI 导出和交付检查。端口必须可用。

## GitHub Actions

[CI 工作流](../.github/workflows/ci.yml) 在 main 推送、Pull Request 和手动触发时运行：

- Node.js 22、24：公共 npm 锁文件安装、格式、类型/核心测试、双构建、Skill 和 CLI 验收，以及 Schema 再生成一致性检查。
- Node.js 24 + Chromium：开发/生产用户流程，生成五份 HTML，再逐份进行离线交付测试。
- 浏览器任务上传生成演示和测试结果供检查，保留 7 天。

工作流不需要模型密钥，不执行发布或部署。第三方 Action 固定到提交 SHA；依赖更新由 Dependabot 提出 PR。新增工作流仍需在真实 GitHub runner 上确认结果，本地运行通过不等于 GitHub CI 已通过。

## 产物位置

| 产物                      | 目录                                        |
| ------------------------- | ------------------------------------------- |
| 普通站点与单文件模板      | `dist/`、`dist-portable/`                   |
| 五份离线示例              | `dist-examples/`                            |
| CLI、Skill、交付收据      | `.local/verification/`                      |
| 开发/生产截图与失败 trace | `test-results/`、`test-results-production/` |
| 精选展示截图              | `docs/screenshots/`，只在界面需要时手动更新 |

除精选截图外，上述输出均由 `.gitignore` 排除。测试不应改动精选截图。示例输入 JSON 与 Schema 留在仓库：前者是运行时与测试夹具，后者辅助材料编辑。

## 覆盖重点

核心与 Node 覆盖实验不变量、固定参数可复现、数据引用与答案校验、有向路径、导入适配、分享范围与源码选项、安全 JSON 内嵌、扫描预算/重载声明/跳过文件、原子输出、范围上下文、草稿合并和 Markdown 边界。可选模型接口只通过本地回环 mock 检查协议和配置选择，不需要真实服务。

Skill 验收在独立的中文/空格路径中安装最小运行时，清除模型变量并阻断 TCP/fetch。默认闭环没有构建目录或 HTML 模板；完成后才加入阅读器并显式构建导出。另验旧运行时变量、新值优先、冲突安装与安全卸载。

图解测试验证真实 SVG 文字边界、节点碰撞、关系避障、连线标签、图文引用、源码默认去除和已有包保护。浏览器检查实际字形 BBox，操作切图、下载和来源定位；新增真实项目样张还需目视核对语义与构图。

浏览器覆盖完整学习链路、外部图谱与文档导入、错误反馈、范围导出、来源选项、本地记录/旧品牌迁移、存储禁用、375/768/1440 视口、键盘和 reduced-motion。

五份 HTML 分别在全新浏览器上下文中通过 file 协议冷启动：断网、禁止 service worker、CDP 禁用缓存、阻断外部 HTTP(S)/WebSocket，并完成参数操作。收据保存文件 SHA256、页面异常与外部请求。二次导出另验证已查看源码和个人便签不进入分享文件。

## 验证边界

本地自动化使用 macOS、Node.js 24 和桌面 Chromium；没有据此证明所有宿主 Agent 的自动发现、任意问题的生成质量、Windows 权限行为、Safari/Firefox 或移动真机兼容。GitHub runner 的支持范围以实际 CI 为准。

测试不代表独立专家内容审核、真实学习增益、大仓库性能、完整调用图、动态依赖或真实支付/分布式缓存行为已验证。真实模型协议与费用也不在本地 mock 的证明范围内。

## 统一交付与外部编译器回归

`npm run check` 的核心/Node 测试不要求浏览器。新增覆盖旧 Graphify 方向、歧义/原因/来源范围、UA 排序与语言课、未知字段诊断、精确来源跨范围保留、入口阅读计划、文件/片段新鲜度、软链接越界，以及交付收据篡改与过期材料拒绝发布。

浏览器套件另用真实 Chromium 执行 finalize 和 PNG，检查变换后的文字边界、配图与收据，并验证步骤和图内对象双向联动、键盘选择和窄屏。跨目录 Skill 回归检测本机 Chromium：存在时运行严格 finalize/check 与来源变更拒绝；缺少时只运行兼容 guide 并在收据记录跳过。`npm run test:skill -- --require-browser` 要求严格验收，缺浏览器直接失败；CI 浏览器任务使用此模式。

可选原生 Archify 回归需要安装者明确提供完整本地目录，不会下载运行时：

```bash
npm run test:archify -- --engine-root /本地安装/archify
# 可用 -o 指定不存在的结果目录
```

此命令以同一份真实缓存源码教学材料生成 architecture/flow/sequence/state 的内置与原生两版图文包，执行来源、实际字形和收据检查，保留 PNG、SVG、原生输入与 check.json 于 `.local/verification/`。状态图输入为 `examples/cache-task-state.json`。适配参考固定提交记录在结果中，安装目录的实际版本由使用者管理；需要目视核对正文、主链路、分支和原生自调用注释，不把机器检查等同于审美或语义审查。

Graphify 多语言引擎、评分/多义检索、增量重建和 UA 完整语义分析尚未实现，不计入上述验收。
